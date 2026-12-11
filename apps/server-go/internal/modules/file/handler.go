// HTTP 协议层：文件接口的请求解析与流式响应

package file

import (
	"bytes"
	"encoding/json"
	"io"
	"mime"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"fluxvault/server-go/internal/fault"
	"fluxvault/server-go/internal/httpx"
	"fluxvault/server-go/internal/middleware"
	"fluxvault/server-go/pkg/pagination"

	"github.com/gin-gonic/gin"
)

// Handler 将本模块 HTTP 请求适配为 Service 操作
type Handler struct {
	service *Service
	cache   *bodyCache
	images  *bodyCache
	resize  chan struct{}
	mu      sync.Mutex
	uploads map[string]*chunkSession
}

// NewHandler 注入文件服务，publicCache 仅在持久化组装中启用公开正文缓存
func NewHandler(service *Service, publicCache bool) *Handler {
	h := &Handler{
		service: service,
		images:  newBodyCache(),
		resize:  make(chan struct{}, 2),
		uploads: make(map[string]*chunkSession),
	}
	if publicCache {
		h.cache = newBodyCache()
	}
	return h
}

// FileDTO 是本模块列表、详情及写入响应共用的安全视图
type FileDTO struct {
	ID          string    `json:"id"`
	Name        string    `json:"name"`
	ContentType string    `json:"content_type"`
	Size        int64     `json:"size"`
	InstanceID  string    `json:"instance_id"`
	OwnerID     string    `json:"owner_id"`
	Visibility  string    `json:"visibility"`
	State       string    `json:"state"`
	LastError   string    `json:"last_error"`
	FolderID    *string   `json:"folder_id"`
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
}

// fileDTO 映射文件安全视图，排除内部远端定位符
func fileDTO(f File) FileDTO {
	return FileDTO{
		ID:          f.ID,
		Name:        f.Name,
		ContentType: f.ContentType,
		Size:        f.Size,
		InstanceID:  f.InstanceID,
		OwnerID:     f.OwnerID,
		Visibility:  f.Visibility,
		State:       f.State,
		LastError:   f.LastError,
		FolderID:    f.FolderID,
		CreatedAt:   f.CreatedAt,
		UpdatedAt:   f.UpdatedAt,
	}
}

// FolderDTO 是文件夹输出视图
type FolderDTO struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	ParentID  *string   `json:"parent_id"`
	OwnerID   string    `json:"owner_id"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

func folderDTO(f Folder) FolderDTO {
	return FolderDTO{
		ID:        f.ID,
		Name:      f.Name,
		ParentID:  f.ParentID,
		OwnerID:   f.OwnerID,
		CreatedAt: f.CreatedAt,
		UpdatedAt: f.UpdatedAt,
	}
}

type fileListResponse struct {
	Items  []FileDTO `json:"items"`
	Total  int       `json:"total"`
	Limit  int       `json:"limit"`
	Offset int       `json:"offset"`
}

// List 校验筛选条件并返回当前身份可见的文件分页
// GET /admin/v1/files
// GET /api/v1/files
func (h *Handler) List(c *gin.Context) {
	f, ok := filter(c)
	if !ok {
		return
	}
	result, err := h.service.List(c.Request.Context(), middleware.Principal(c), f)
	if err != nil {
		httpx.Error(c, err)
		return
	}
	items := make([]FileDTO, 0, len(result.Items))
	for _, f := range result.Items {
		items = append(items, fileDTO(f))
	}
	c.JSON(200, fileListResponse{Items: items, Total: result.Total, Limit: result.Limit, Offset: result.Offset})
}

// filter 读取文件筛选条件并校验十进制分页范围，返回协议层错误而非截断输入
func filter(c *gin.Context) (Filter, bool) {
	f := Filter{Query: c.Query("q"), State: c.Query("state"), Visibility: c.Query("visibility"), InstanceID: c.Query("instance_id"), FolderID: c.Query("folder_id"), Sort: c.Query("sort"), Params: pagination.Default()}
	if !httpx.ValidQuery(c, "q", "state", "visibility", "instance_id", "folder_id", "sort", "limit", "offset") {
		return f, false
	}
	if len(f.Query) > 50 || !slices.Contains([]string{"", "pending", "ready", "deleting"}, f.State) || !slices.Contains([]string{"", "private", "public"}, f.Visibility) || !slices.Contains(FileSorts, f.Sort) {
		httpx.Error(c, ErrFilter)
		return f, false
	}
	for key, target := range map[string]*int{"limit": &f.Limit, "offset": &f.Offset} {
		if value, ok := c.GetQuery(key); ok {
			n, err := strconv.Atoi(value)
			if err != nil {
				httpx.Error(c, ErrPagination)
				return f, false
			}
			*target = n
		}
	}
	if err := f.Params.Validate(); err != nil {
		httpx.Error(c, ErrPagination)
		return f, false
	}
	return f, true
}

// Get 返回当前身份有权查看的文件详情
// GET /admin/v1/files/:id
// GET /api/v1/files/:id
func (h *Handler) Get(c *gin.Context) {
	f, err := h.service.Get(c.Request.Context(), middleware.Principal(c), c.Param("id"))
	if err != nil {
		httpx.Error(c, err)
		return
	}
	c.JSON(200, fileDTO(f))
}

// Upload 将原始请求正文和上传元数据交给文件服务
// POST /admin/v1/files
// POST /api/v1/files
func (h *Handler) Upload(c *gin.Context) {
	if !httpx.ValidQuery(c, "name", "instance_id", "visibility", "folder_id") {
		return
	}
	contentType, _, err := mime.ParseMediaType(c.GetHeader("Content-Type"))
	if err != nil {
		httpx.Error(c, ErrContentType)
		return
	}
	var folderID *string
	if v := strings.TrimSpace(c.Query("folder_id")); v != "" && v != "root" {
		folderID = &v
	}
	scheme := "http"
	if proto := strings.TrimSpace(c.GetHeader("X-Forwarded-Proto")); proto != "" {
		scheme = strings.Split(proto, ",")[0]
	} else if c.Request.TLS != nil {
		scheme = "https"
	}
	baseURL := ""
	if host := strings.TrimSpace(c.Request.Host); host != "" {
		baseURL = scheme + "://" + host
	}
	f, err := h.service.Upload(c.Request.Context(), middleware.Principal(c), UploadInput{
		Name:        c.Query("name"),
		InstanceID:  c.Query("instance_id"),
		Visibility:  c.Query("visibility"),
		ContentType: contentType,
		BaseURL:     baseURL,
		FolderID:    folderID,
		Body:        c.Request.Body,
	})
	if err != nil {
		httpx.Error(c, err)
		return
	}
	c.JSON(201, fileDTO(f))
}

// Download 设置下载响应头并流式转发正文，结束后关闭上游流
// GET /admin/v1/files/:id/content
// GET /api/v1/files/:id/content
func (h *Handler) Download(c *gin.Context) {
	if !httpx.ValidQuery(c, "mode") {
		return
	}
	mode := c.DefaultQuery("mode", "auto")
	if !slices.Contains([]string{"auto", "direct", "proxy"}, mode) {
		httpx.Error(c, ErrDownloadMode)
		return
	}
	f, readBody, err := h.service.Download(c.Request.Context(), middleware.Principal(c), c.Param("id"), mode)
	if err != nil {
		httpx.Error(c, err)
		return
	}
	key := h.cacheKey(c, f)
	entry, cached := h.cache.get(key)
	var body io.ReadCloser
	if cached {
		body = io.NopCloser(bytes.NewReader(entry.bytes))
	} else {
		body, err = readBody()
		if err != nil {
			httpx.Error(c, err)
			return
		}
	}
	defer body.Close()
	c.Header("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": f.Name}))
	c.Header("Content-Security-Policy", "sandbox")
	c.Header("Content-Type", f.ContentType)
	c.Status(200)
	var stored bytes.Buffer
	var source io.Reader = body
	if key != "" && !cached && f.Size <= maxCachedBody {
		// 仅保留最多 8 MiB 的正文副本，原下载仍流式转发
		source = io.TeeReader(body, &boundedCapture{buffer: &stored})
	}
	written, err := io.CopyBuffer(c.Writer, source, make([]byte, 32<<10))
	if err != nil || written != f.Size {
		// 响应可能已经发送，必须中断传输，不能追加 JSON 或正常结束残缺正文
		panic(http.ErrAbortHandler)
	}
	if !cached && int64(stored.Len()) == f.Size {
		h.cache.put(key, stored.Bytes(), f.ContentType)
	}
}

// Preview 按实际签名返回可内嵌图片，缓存命中前仍检查权限和就绪状态
// GET /admin/v1/files/:id/preview
// GET /api/v1/files/:id/preview
func (h *Handler) Preview(c *gin.Context) {
	var edge int
	switch c.Param("variant") {
	case "":
	case "thumbnail":
		edge = 160
	case "detail":
		edge = 960
	default:
		httpx.Error(c, httpx.ErrQuery)
		return
	}
	f, readBody, err := h.service.Download(c.Request.Context(), middleware.Principal(c), c.Param("id"), "proxy")
	if err != nil {
		httpx.Error(c, err)
		return
	}
	variant := c.Param("variant")
	if variant == "" {
		variant = "original"
	}
	etag := `"` + f.ID + `-` + f.UpdatedAt.UTC().Format(time.RFC3339Nano) + `-` + variant + `"`
	cacheControl := "private, max-age=3600, must-revalidate"
	if f.Visibility == "public" && strings.HasPrefix(c.FullPath(), "/api/v1/") {
		cacheControl = "public, max-age=3600, must-revalidate"
	}
	if match := strings.TrimSpace(c.GetHeader("If-None-Match")); match != "" && (match == etag || match == "W/"+etag) {
		c.Header("ETag", etag)
		c.Header("Cache-Control", cacheControl)
		c.Status(http.StatusNotModified)
		return
	}
	key := h.cacheKey(c, f)
	cache := h.cache
	if edge != 0 {
		cache = h.images
		key = f.ID + ":" + f.UpdatedAt.Format(time.RFC3339Nano) + ":" + c.Param("variant")
	}
	entry, cached := cache.get(key)
	if !cached {
		if edge != 0 {
			select {
			case h.resize <- struct{}{}:
				defer func() { <-h.resize }()
			case <-c.Request.Context().Done():
				return
			}
			entry, cached = cache.get(key)
		}
	}
	if !cached {
		body, err := readBody()
		if err != nil {
			httpx.Error(c, err)
			return
		}
		defer body.Close()
		entry.bytes, entry.contentType, err = h.service.Preview(body)
		if err == nil && edge != 0 {
			entry.bytes, entry.contentType, err = resizePreview(entry.bytes, entry.contentType, edge)
		}
		if err != nil {
			httpx.Error(c, err)
			return
		}
		cache.put(key, entry.bytes, entry.contentType)
	}
	c.Header("ETag", etag)
	c.Header("Cache-Control", cacheControl)
	c.Header("Content-Disposition", "inline")
	c.Header("Content-Security-Policy", "default-src 'none'; sandbox")
	c.Header("Cross-Origin-Resource-Policy", "cross-origin")
	c.Data(http.StatusOK, entry.contentType, entry.bytes)
}

// cacheKey 仅为 Public 入口的公开正文生成版本键，不使用转发头拼接外部 URL
func (h *Handler) cacheKey(c *gin.Context, f File) string {
	if h.cache == nil || f.Visibility != "public" || !strings.HasPrefix(c.FullPath(), "/api/v1/") {
		return ""
	}
	return c.Request.Host + c.Request.URL.Path + ":" + f.UpdatedAt.Format(time.RFC3339Nano)
}

// Delete 按当前身份删除文件，失败由业务服务保留恢复状态
// DELETE /admin/v1/files/:id
// DELETE /api/v1/files/:id
func (h *Handler) Delete(c *gin.Context) {
	if err := h.service.Delete(c.Request.Context(), middleware.Principal(c), c.Param("id")); err != nil {
		httpx.Error(c, err)
		return
	}
	c.Status(204)
}

// UpdateFile 更新文件名称、所属文件夹或可见性
// PATCH /admin/v1/files/:id
func (h *Handler) UpdateFile(c *gin.Context) {
	var raw map[string]json.RawMessage
	if !httpx.Decode(c, &raw) {
		return
	}
	var name *string
	if v, ok := raw["name"]; ok {
		var s string
		if err := json.Unmarshal(v, &s); err != nil {
			httpx.Error(c, fault.New("invalid_request", "请求 JSON 格式或字段无效"))
			return
		}
		name = &s
	}
	var folderID *string
	setFolder := false
	if v, ok := raw["folder_id"]; ok {
		setFolder = true
		if string(bytes.TrimSpace(v)) != "null" {
			var s string
			if err := json.Unmarshal(v, &s); err != nil {
				httpx.Error(c, fault.New("invalid_request", "请求 JSON 格式或字段无效"))
				return
			}
			folderID = &s
		}
	}
	var visibility *string
	if v, ok := raw["visibility"]; ok {
		var s string
		if err := json.Unmarshal(v, &s); err != nil {
			httpx.Error(c, fault.New("invalid_request", "请求 JSON 格式或字段无效"))
			return
		}
		visibility = &s
	}
	f, err := h.service.UpdateFile(c.Request.Context(), middleware.Principal(c), c.Param("id"), name, setFolder, folderID, visibility)
	if err != nil {
		httpx.Error(c, err)
		return
	}
	c.JSON(200, fileDTO(f))
}

// ListFolders 列出当前身份可见的文件夹
// GET /admin/v1/folders
func (h *Handler) ListFolders(c *gin.Context) {
	if !httpx.ValidQuery(c, "parent_id") {
		return
	}
	items, err := h.service.ListFolders(c.Request.Context(), middleware.Principal(c), c.Query("parent_id"))
	if err != nil {
		httpx.Error(c, err)
		return
	}
	out := make([]FolderDTO, 0, len(items))
	for _, item := range items {
		out = append(out, folderDTO(item))
	}
	c.JSON(200, gin.H{"items": out})
}

// CreateFolder 创建文件夹
// POST /admin/v1/folders
func (h *Handler) CreateFolder(c *gin.Context) {
	var body struct {
		Name     string  `json:"name"`
		ParentID *string `json:"parent_id"`
	}
	if !httpx.Decode(c, &body) {
		return
	}
	folder, err := h.service.CreateFolder(c.Request.Context(), middleware.Principal(c), body.Name, body.ParentID)
	if err != nil {
		httpx.Error(c, err)
		return
	}
	c.JSON(201, folderDTO(folder))
}

// UpdateFolder 重命名或移动文件夹
// PATCH /admin/v1/folders/:id
func (h *Handler) UpdateFolder(c *gin.Context) {
	var raw map[string]json.RawMessage
	if !httpx.Decode(c, &raw) {
		return
	}
	var name *string
	if v, ok := raw["name"]; ok {
		var s string
		if err := json.Unmarshal(v, &s); err != nil {
			httpx.Error(c, fault.New("invalid_request", "请求 JSON 格式或字段无效"))
			return
		}
		name = &s
	}
	var parentID *string
	setParent := false
	if v, ok := raw["parent_id"]; ok {
		setParent = true
		if string(bytes.TrimSpace(v)) != "null" {
			var s string
			if err := json.Unmarshal(v, &s); err != nil {
				httpx.Error(c, fault.New("invalid_request", "请求 JSON 格式或字段无效"))
				return
			}
			parentID = &s
		}
	}
	folder, err := h.service.UpdateFolder(c.Request.Context(), middleware.Principal(c), c.Param("id"), name, setParent, parentID)
	if err != nil {
		httpx.Error(c, err)
		return
	}
	c.JSON(200, folderDTO(folder))
}

// DeleteFolder 删除空文件夹
// DELETE /admin/v1/folders/:id
func (h *Handler) DeleteFolder(c *gin.Context) {
	if err := h.service.DeleteFolder(c.Request.Context(), middleware.Principal(c), c.Param("id")); err != nil {
		httpx.Error(c, err)
		return
	}
	c.Status(204)
}

// ShareDTO 是分享记录的输出视图
type ShareDTO struct {
	ID             string     `json:"id"`
	Code           string     `json:"code"`
	Title          string     `json:"title"`
	FileIDs        []string   `json:"file_ids"`
	FileCount      int        `json:"file_count"`
	OwnerID        string     `json:"owner_id"`
	Status         string     `json:"status"`
	AllowVideoPlay bool       `json:"allow_video_play"`
	ExpiresAt      *time.Time `json:"expires_at"`
	RevokedAt      *time.Time `json:"revoked_at"`
	CreatedAt      time.Time  `json:"created_at"`
	UpdatedAt      time.Time  `json:"updated_at"`
}

func shareDTO(s Share) ShareDTO {
	ids := s.FileIDs
	if ids == nil {
		ids = []string{}
	}
	return ShareDTO{
		ID:             s.ID,
		Code:           s.Code,
		Title:          s.Title,
		FileIDs:        ids,
		FileCount:      len(ids),
		OwnerID:        s.OwnerID,
		Status:         s.Status(time.Now().UTC()),
		AllowVideoPlay: s.AllowVideoPlay,
		ExpiresAt:      s.ExpiresAt,
		RevokedAt:      s.RevokedAt,
		CreatedAt:      s.CreatedAt,
		UpdatedAt:      s.UpdatedAt,
	}
}

// ListShares 列出当前身份可见的分享链接
// GET /admin/v1/shares
func (h *Handler) ListShares(c *gin.Context) {
	items, err := h.service.ListShares(c.Request.Context(), middleware.Principal(c))
	if err != nil {
		httpx.Error(c, err)
		return
	}
	out := make([]ShareDTO, 0, len(items))
	for _, item := range items {
		out = append(out, shareDTO(item))
	}
	c.JSON(200, gin.H{"items": out})
}

// CreateShare 创建分享链接
// POST /admin/v1/shares
func (h *Handler) CreateShare(c *gin.Context) {
	var body struct {
		Title          string     `json:"title"`
		FileIDs        []string   `json:"file_ids"`
		ExpiresAt      *time.Time `json:"expires_at"`
		AllowVideoPlay *bool      `json:"allow_video_play"`
	}
	if !httpx.Decode(c, &body) {
		return
	}
	allowVideo := true
	if body.AllowVideoPlay != nil {
		allowVideo = *body.AllowVideoPlay
	}
	share, err := h.service.CreateShare(c.Request.Context(), middleware.Principal(c), body.Title, body.FileIDs, body.ExpiresAt, allowVideo)
	if err != nil {
		httpx.Error(c, err)
		return
	}
	c.JSON(201, shareDTO(share))
}

// UpdateShare 修改分享有效期或停止/恢复分享
// PATCH /admin/v1/shares/:id
func (h *Handler) UpdateShare(c *gin.Context) {
	var raw map[string]json.RawMessage
	if !httpx.Decode(c, &raw) {
		return
	}
	var title *string
	if v, ok := raw["title"]; ok {
		var s string
		if err := json.Unmarshal(v, &s); err != nil {
			httpx.Error(c, fault.New("invalid_request", "请求 JSON 格式或字段无效"))
			return
		}
		title = &s
	}
	var expiresAt *time.Time
	setExpires := false
	if v, ok := raw["expires_at"]; ok {
		setExpires = true
		if string(bytes.TrimSpace(v)) != "null" {
			var t time.Time
			if err := json.Unmarshal(v, &t); err != nil {
				httpx.Error(c, fault.New("invalid_request", "有效期时间格式无效"))
				return
			}
			expiresAt = &t
		}
	}
	var revoked *bool
	if v, ok := raw["revoked"]; ok {
		var b bool
		if err := json.Unmarshal(v, &b); err != nil {
			httpx.Error(c, fault.New("invalid_request", "请求 JSON 格式或字段无效"))
			return
		}
		revoked = &b
	}
	var allowVideoPlay *bool
	if v, ok := raw["allow_video_play"]; ok {
		var b bool
		if err := json.Unmarshal(v, &b); err != nil {
			httpx.Error(c, fault.New("invalid_request", "请求 JSON 格式或字段无效"))
			return
		}
		allowVideoPlay = &b
	}
	share, err := h.service.UpdateShare(c.Request.Context(), middleware.Principal(c), c.Param("id"), title, setExpires, expiresAt, revoked, allowVideoPlay)
	if err != nil {
		httpx.Error(c, err)
		return
	}
	c.JSON(200, shareDTO(share))
}

// DeleteShare 删除分享记录
// DELETE /admin/v1/shares/:id
func (h *Handler) DeleteShare(c *gin.Context) {
	if err := h.service.DeleteShare(c.Request.Context(), middleware.Principal(c), c.Param("id")); err != nil {
		httpx.Error(c, err)
		return
	}
	c.Status(204)
}
