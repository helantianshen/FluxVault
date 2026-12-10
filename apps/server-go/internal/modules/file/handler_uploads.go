package file

import (
	"fmt"
	"mime"
	"net/http"
	"net/url"
	"path"
	"strconv"
	"strings"
	"time"

	"fluxvault/server-go/internal/fault"
	"fluxvault/server-go/internal/httpx"
	"fluxvault/server-go/internal/middleware"
	"fluxvault/server-go/internal/modules/storage"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

const defaultChunkBytes int64 = 5 << 20

type chunkPart struct {
	key  string
	size int64
}

type chunkSession struct {
	id          string
	instanceID  string
	fileName    string
	contentType string
	visibility  string
	folderID    string
	ownerID     string
	totalChunks int
	chunks      map[int]chunkPart
	createdAt   time.Time
}

type initChunkRequest struct {
	InstanceID  string  `json:"instance_id"`
	FileName    string  `json:"file_name"`
	ContentType string  `json:"content_type"`
	TotalSize   int64   `json:"total_size"`
	TotalChunks int     `json:"total_chunks"`
	ChunkSize   int64   `json:"chunk_size"`
	Visibility  string  `json:"visibility"`
	FolderID    *string `json:"folder_id"`
}

type urlUploadRequest struct {
	URL        string  `json:"url"`
	InstanceID string  `json:"instance_id"`
	FileName   string  `json:"file_name"`
	Visibility string  `json:"visibility"`
	FolderID   *string `json:"folder_id"`
}

func invalidReq(msg string) error {
	return &fault.Error{Code: "invalid_request", Message: msg}
}

// InitChunkUpload 初始化分片上传会话
func (h *Handler) InitChunkUpload(c *gin.Context) {
	_, instSvc, ok := h.service.ChunkStore()
	if !ok {
		httpx.Error(c, &fault.Error{Code: "storage_failure", Message: "当前运行模式不支持分片上传"})
		return
	}
	p := middleware.Principal(c)
	if !p.Has("upload") {
		httpx.Error(c, ErrUploadScope)
		return
	}
	var req initChunkRequest
	if !httpx.Decode(c, &req) {
		return
	}
	if _, err := uuid.Parse(req.InstanceID); err != nil {
		httpx.Error(c, invalidReq("无效的存储实例 ID"))
		return
	}
	if err := ValidateName(req.FileName); err != nil {
		httpx.Error(c, err)
		return
	}
	if req.TotalChunks < 1 || req.TotalChunks > 10000 || req.TotalSize < 0 {
		httpx.Error(c, invalidReq("分片参数无效"))
		return
	}
	vis := req.Visibility
	if vis == "" {
		vis = "private"
	}
	if vis != "public" && vis != "private" {
		httpx.Error(c, invalidReq("无效的可见性"))
		return
	}
	if _, err := instSvc.ForUpload(c.Request.Context(), req.InstanceID, vis); err != nil {
		httpx.Error(c, err)
		return
	}
	folderID := ""
	if req.FolderID != nil && *req.FolderID != "" && *req.FolderID != "root" {
		folderID = *req.FolderID
		if _, err := h.service.GetFolder(c.Request.Context(), p, folderID); err != nil {
			httpx.Error(c, err)
			return
		}
	}
	ct := strings.TrimSpace(req.ContentType)
	if ct == "" {
		ct = "application/octet-stream"
	}
	chunkSize := req.ChunkSize
	if chunkSize <= 0 {
		chunkSize = defaultChunkBytes
	}
	id := uuid.NewString()
	sess := &chunkSession{
		id:          id,
		instanceID:  req.InstanceID,
		fileName:    req.FileName,
		contentType: ct,
		visibility:  vis,
		folderID:    folderID,
		ownerID:     p.Owner(),
		totalChunks: req.TotalChunks,
		chunks:      make(map[int]chunkPart),
		createdAt:   time.Now().UTC(),
	}
	h.mu.Lock()
	h.uploads[id] = sess
	h.mu.Unlock()
	c.JSON(http.StatusCreated, gin.H{"upload_id": id, "chunk_size": chunkSize})
}

// UploadChunk 上传单个分片至目标存储实例
func (h *Handler) UploadChunk(c *gin.Context) {
	cs, instSvc, ok := h.service.ChunkStore()
	if !ok {
		httpx.Error(c, &fault.Error{Code: "storage_failure", Message: "当前运行模式不支持分片上传"})
		return
	}
	p := middleware.Principal(c)
	if !p.Has("upload") {
		httpx.Error(c, ErrUploadScope)
		return
	}
	id := c.Param("id")
	index, err := strconv.Atoi(c.Param("index"))
	if err != nil || index < 0 {
		httpx.Error(c, invalidReq("无效的分片索引"))
		return
	}
	h.mu.Lock()
	sess := h.uploads[id]
	h.mu.Unlock()
	if sess == nil || (!p.Admin && sess.ownerID != p.Owner()) {
		httpx.Error(c, fault.NotFound())
		return
	}
	if index >= sess.totalChunks {
		httpx.Error(c, invalidReq("分片索引超出范围"))
		return
	}
	inst, err := instSvc.ForUpload(c.Request.Context(), sess.instanceID, sess.visibility)
	if err != nil {
		httpx.Error(c, err)
		return
	}
	partID := fmt.Sprintf("%s-p%d", sess.id, index)
	ctx := storage.WithUploadInfo(c.Request.Context(), storage.UploadInfo{
		Name:      fmt.Sprintf("%s.part%d", sess.fileName, index+1),
		ShareURL:  "/api/v1/files/" + sess.id + "/content",
		CreatedAt: sess.createdAt,
	})
	key, size, err := cs.UploadPart(ctx, inst, partID, c.Request.Body)
	if err != nil {
		httpx.Error(c, err)
		return
	}
	h.mu.Lock()
	sess.chunks[index] = chunkPart{key: key, size: size}
	h.mu.Unlock()
	c.JSON(http.StatusOK, gin.H{"index": index, "size": size})
}

// CompleteChunkUpload 汇总所有分片定位信息并原子写入 ready 文件记录
func (h *Handler) CompleteChunkUpload(c *gin.Context) {
	cs, instSvc, ok := h.service.ChunkStore()
	if !ok {
		httpx.Error(c, &fault.Error{Code: "storage_failure", Message: "当前运行模式不支持分片上传"})
		return
	}
	p := middleware.Principal(c)
	if !p.Has("upload") {
		httpx.Error(c, ErrUploadScope)
		return
	}
	id := c.Param("id")
	h.mu.Lock()
	sess := h.uploads[id]
	if sess == nil || (!p.Admin && sess.ownerID != p.Owner()) {
		h.mu.Unlock()
		httpx.Error(c, fault.NotFound())
		return
	}
	keys := make([]string, sess.totalChunks)
	sizes := make([]int64, sess.totalChunks)
	var totalSize int64
	for i := 0; i < sess.totalChunks; i++ {
		part, exists := sess.chunks[i]
		if !exists {
			h.mu.Unlock()
			httpx.Error(c, invalidReq(fmt.Sprintf("缺少第 %d 个分片", i+1)))
			return
		}
		keys[i] = part.key
		sizes[i] = part.size
		totalSize += part.size
	}
	h.mu.Unlock()

	inst, err := instSvc.ForUpload(c.Request.Context(), sess.instanceID, sess.visibility)
	if err != nil {
		httpx.Error(c, err)
		return
	}
	locator, err := cs.BuildMultiPartLocator(inst, keys, sizes)
	if err != nil {
		httpx.Error(c, err)
		return
	}
	f, err := h.service.RegisterReadyFile(
		c.Request.Context(),
		p,
		sess.id,
		sess.fileName,
		sess.contentType,
		sess.instanceID,
		sess.visibility,
		sess.folderID,
		locator,
		totalSize,
	)
	if err != nil {
		httpx.Error(c, err)
		return
	}
	h.mu.Lock()
	delete(h.uploads, id)
	h.mu.Unlock()
	c.JSON(http.StatusCreated, fileDTO(f))
}

// AbortChunkUpload 取消分片上传并尝试清理已上传远端分片
func (h *Handler) AbortChunkUpload(c *gin.Context) {
	cs, instSvc, ok := h.service.ChunkStore()
	p := middleware.Principal(c)
	id := c.Param("id")
	h.mu.Lock()
	sess := h.uploads[id]
	if sess != nil && !p.Admin && sess.ownerID != p.Owner() {
		h.mu.Unlock()
		httpx.Error(c, fault.NotFound())
		return
	}
	var keys []string
	if sess != nil {
		for _, part := range sess.chunks {
			keys = append(keys, part.key)
		}
		delete(h.uploads, id)
	}
	h.mu.Unlock()

	if ok && sess != nil && len(keys) > 0 {
		if inst, err := instSvc.Get(c.Request.Context(), sess.instanceID); err == nil {
			cs.DeleteRawKeys(c.Request.Context(), inst, keys)
		}
	}
	c.Status(http.StatusNoContent)
}

// UploadFromURL 通过远程 HTTP(S) URL 拉取文件并上传到目标存储实例
func (h *Handler) UploadFromURL(c *gin.Context) {
	p := middleware.Principal(c)
	if !p.Has("upload") {
		httpx.Error(c, ErrUploadScope)
		return
	}
	var req urlUploadRequest
	if !httpx.Decode(c, &req) {
		return
	}
	u, err := url.Parse(strings.TrimSpace(req.URL))
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		httpx.Error(c, invalidReq("请填写有效的 HTTP/HTTPS 文件地址"))
		return
	}
	if _, err := uuid.Parse(req.InstanceID); err != nil {
		httpx.Error(c, invalidReq("无效的存储实例 ID"))
		return
	}
	vis := req.Visibility
	if vis == "" {
		vis = "private"
	}
	folderID := ""
	if req.FolderID != nil && *req.FolderID != "" && *req.FolderID != "root" {
		folderID = *req.FolderID
	}

	httpReq, err := http.NewRequestWithContext(c.Request.Context(), http.MethodGet, u.String(), nil)
	if err != nil {
		httpx.Error(c, invalidReq("无法构造远程拉取请求"))
		return
	}
	client := &http.Client{Timeout: 2 * time.Minute}
	resp, err := client.Do(httpReq)
	if err != nil {
		httpx.Error(c, &fault.Error{Code: "storage_failure", Message: "远程文件拉取失败"})
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		httpx.Error(c, &fault.Error{Code: "storage_failure", Message: fmt.Sprintf("远程服务器返回 HTTP %d", resp.StatusCode)})
		return
	}

	name := strings.TrimSpace(req.FileName)
	if name == "" {
		if cd := resp.Header.Get("Content-Disposition"); cd != "" {
			if _, params, err := mime.ParseMediaType(cd); err == nil && params["filename"] != "" {
				name = params["filename"]
			}
		}
	}
	if name == "" {
		base := path.Base(u.Path)
		if base != "" && base != "/" && base != "." {
			if decoded, err := url.PathUnescape(base); err == nil && decoded != "" {
				name = decoded
			} else {
				name = base
			}
		}
	}
	if name == "" {
		name = "remote-file"
	}
	ct := strings.TrimSpace(strings.Split(resp.Header.Get("Content-Type"), ";")[0])
	if ct == "" {
		ct = "application/octet-stream"
	}
	var folderPtr *string
	if folderID != "" {
		folderPtr = &folderID
	}
	f, err := h.service.Upload(c.Request.Context(), p, UploadInput{
		Name:        name,
		ContentType: ct,
		InstanceID:  req.InstanceID,
		Visibility:  vis,
		FolderID:    folderPtr,
		Body:        resp.Body,
	})
	if err != nil {
		httpx.Error(c, err)
		return
	}
	c.JSON(http.StatusCreated, fileDTO(f))
}
