// 文件服务：协调上传、查询、下载与可重试删除

package file

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"strings"
	"time"

	"fluxvault/server-go/internal/fault"
	"fluxvault/server-go/internal/modules/identity"
	"fluxvault/server-go/internal/modules/storage"

	"github.com/google/uuid"
)

// Service 管理文件状态、访问权限和正文存储流程
type Service struct {
	fileRepo    Repository
	instances   InstanceService
	objectStore ObjectStore
}

// NewService 注入文件仓储、存储实例业务能力和对象存储
func NewService(repo Repository, instances InstanceService, objects ObjectStore) *Service {
	return &Service{fileRepo: repo, instances: instances, objectStore: objects}
}

// InstanceService 只暴露文件流程需要的实例读取和上传许可判断
// 实例的启用状态与私有能力由 storage.Service 判定
type InstanceService interface {
	Get(context.Context, string) (storage.Instance, error)
	ForUpload(context.Context, string, string) (storage.Instance, error)
}

// ObjectStore 定义正文写入、读取和删除能力，返回流由调用方关闭
type ObjectStore interface {
	Upload(context.Context, storage.Instance, string, io.Reader) (storage.Locator, int64, error)
	Download(context.Context, storage.Instance, storage.Locator) (io.ReadCloser, error)
	Delete(context.Context, storage.Instance, storage.Locator) error
}

// ChunkObjectStore 为支持分片上传的对象存储提供可选扩展能力
type ChunkObjectStore interface {
	UploadPart(context.Context, storage.Instance, string, io.Reader) (string, int64, error)
	BuildMultiPartLocator(storage.Instance, []string, []int64) (storage.Locator, error)
	DeleteRawKeys(context.Context, storage.Instance, []string)
}

func (s *Service) ChunkStore() (ChunkObjectStore, InstanceService, bool) {
	cs, ok := s.objectStore.(ChunkObjectStore)
	return cs, s.instances, ok
}

// UploadInput 承载一次文件上传的元数据和原始正文流
type UploadInput struct {
	Name, InstanceID, Visibility, ContentType, BaseURL string
	FolderID                                           *string
	Body                                               io.Reader
}

// Upload 检查上传权限和实例能力，先保存 pending 再写正文，只有元数据确认成功才返回 ready
func (s *Service) Upload(ctx context.Context, p identity.Principal, cmd UploadInput) (File, error) {
	if !p.Has("upload") {
		return File{}, ErrUploadScope
	}
	if err := ValidateName(cmd.Name); err != nil {
		return File{}, err
	}
	if cmd.Visibility == "" {
		cmd.Visibility = "private"
	}
	if cmd.Visibility != "private" && cmd.Visibility != "public" {
		return File{}, ErrVisibility
	}
	if !p.HasInstanceScope(cmd.InstanceID, "upload") {
		return File{}, fault.New("forbidden", "无权向该存储实例上传文件")
	}
	instance, err := s.instances.ForUpload(ctx, cmd.InstanceID, cmd.Visibility)
	if err != nil {
		return File{}, err
	}
	if cmd.FolderID != nil {
		if _, err := s.GetFolder(ctx, p, *cmd.FolderID); err != nil {
			return File{}, err
		}
	}
	// 先建立 pending 记录，远端失败时仍能返回可排查的文件 ID
	now := time.Now().UTC()
	f := File{
		ID:          uuid.NewString(),
		Name:        cmd.Name,
		InstanceID:  instance.ID,
		OwnerID:     p.Owner(),
		Visibility:  cmd.Visibility,
		State:       "pending",
		ContentType: cmd.ContentType,
		FolderID:    cmd.FolderID,
		CreatedAt:   now,
		UpdatedAt:   now,
	}
	if err = s.fileRepo.CreateFile(ctx, f); err != nil {
		return File{}, err
	}
	sharePath := "/api/v1/files/" + f.ID + "/content"
	switch f.ContentType {
	case "image/jpeg", "image/png", "image/gif", "image/webp", "image/bmp", "image/avif":
		if parsed, parseErr := uuid.Parse(f.ID); parseErr == nil {
			sharePath = "/i/" + base64.RawURLEncoding.EncodeToString(parsed[:])
		}
	}
	uploadCtx := storage.WithUploadInfo(ctx, storage.UploadInfo{
		Name:      f.Name,
		ShareURL:  strings.TrimRight(cmd.BaseURL, "/") + sharePath,
		CreatedAt: f.CreatedAt,
	})
	locator, size, err := s.objectStore.Upload(uploadCtx, instance, f.ID, cmd.Body)
	if err != nil {
		code := "storage_failure"
		message := "上传未完成，文件记录已保留供排查"
		var e *fault.Error
		if errors.As(err, &e) {
			code = e.Code
			if code == "payload_too_large" {
				message = e.Message
			}
		}
		_ = s.fileRepo.RecordFailure(context.WithoutCancel(ctx), f.ID, code)
		return File{}, &fault.Error{Code: code, Message: message, FileID: f.ID}
	}
	// 远端成功不等于业务完成，只有条件更新成功才返回 ready
	fileID := f.ID
	f, err = s.fileRepo.CompleteFile(ctx, fileID, locator, size)
	if err != nil {
		_ = s.fileRepo.RecordFailure(context.WithoutCancel(ctx), fileID, "metadata_failure")
		return File{}, &fault.Error{Code: "metadata_failure", Message: "远端内容已写入，但元数据确认失败，请排查待完成记录", FileID: fileID}
	}
	return f, nil
}

// RegisterReadyFile 在分片全部落盘后原子登记 ready 文件记录
func (s *Service) RegisterReadyFile(ctx context.Context, p identity.Principal, id, name, contentType, instanceID, visibility, folderID string, locator storage.Locator, size int64) (File, error) {
	if !p.Has("upload") {
		return File{}, ErrUploadScope
	}
	if err := ValidateName(name); err != nil {
		return File{}, err
	}
	if !p.HasInstanceScope(instanceID, "upload") {
		return File{}, fault.New("forbidden", "无权向该存储实例上传文件")
	}
	instance, err := s.instances.ForUpload(ctx, instanceID, visibility)
	if err != nil {
		return File{}, err
	}
	var folderPtr *string
	if folderID != "" && folderID != "root" {
		if _, err := s.GetFolder(ctx, p, folderID); err != nil {
			return File{}, err
		}
		folderPtr = &folderID
	}
	now := time.Now().UTC()
	f := File{
		ID:          id,
		Name:        name,
		ContentType: contentType,
		Size:        0,
		InstanceID:  instance.ID,
		OwnerID:     p.Owner(),
		Visibility:  visibility,
		State:       "pending",
		FolderID:    folderPtr,
		CreatedAt:   now,
		UpdatedAt:   now,
	}
	if err := s.fileRepo.CreateFile(ctx, f); err != nil {
		return File{}, err
	}
	return s.fileRepo.CompleteFile(ctx, f.ID, locator, size)
}

// List 校验读取 scope 并收紧非管理员的归属筛选，再执行仓储分页查询
func (s *Service) List(ctx context.Context, p identity.Principal, filter Filter) (Page, error) {
	if !p.Has("read") {
		return Page{}, ErrReadScope
	}
	if !p.Admin {
		filter.OwnerID = p.Owner()
	}
	if !p.Admin && p.AllowedInstances != nil {
		if filter.InstanceID != "" && !p.CanAccessInstance(filter.InstanceID) {
			return Page{Items: []File{}, Total: 0, Limit: filter.Limit, Offset: filter.Offset}, nil
		}
	}
	page, err := s.fileRepo.ListFiles(ctx, filter)
	if err != nil {
		return page, err
	}
	if !p.Admin && (p.AllowedInstances != nil || p.InstanceScopes != nil) {
		filtered := make([]File, 0, len(page.Items))
		for _, item := range page.Items {
			if p.HasInstanceScope(item.InstanceID, "read") {
				filtered = append(filtered, item)
			}
		}
		page.Items = filtered
		page.Total = len(filtered)
	}
	return page, nil
}

// Get 仅返回管理员或有读取权限的所有者可见的文件元数据
func (s *Service) Get(ctx context.Context, p identity.Principal, id string) (File, error) {
	f, err := s.fileRepo.FindFile(ctx, id)
	if err != nil {
		return f, err
	}
	if !p.Admin && (!p.HasInstanceScope(f.InstanceID, "read") || f.OwnerID != p.Owner()) {
		return File{}, fault.NotFound()
	}
	return f, nil
}

// Download 验证文件状态和权限，正文按需读取以允许协议层复用缓存；读取后的流由调用方关闭
func (s *Service) Download(ctx context.Context, p identity.Principal, id, mode string) (File, func() (io.ReadCloser, error), error) {
	f, err := s.fileRepo.FindFile(ctx, id)
	if err != nil {
		return f, nil, err
	}
	if !p.CanAccessInstance(f.InstanceID) || (!p.Admin && p.UserID != "" && !p.HasInstanceScope(f.InstanceID, "read")) {
		return f, nil, fault.NotFound()
	}
	if err = f.Downloadable(p); err != nil {
		return f, nil, err
	}
	if mode == "direct" {
		return f, nil, ErrDirectUnavailable
	}
	if f.Locator.ObjectKey == "" {
		return f, nil, fault.New("storage_failure", "远端内容不可用")
	}
	return f, func() (io.ReadCloser, error) {
		instance, err := s.instances.Get(ctx, f.InstanceID)
		if err != nil {
			return nil, err
		}
		return s.objectStore.Download(ctx, instance, f.Locator)
	}, nil
}

// Delete 先保存 deleting，再按 Provider 语义清理远端和元数据，失败保留可重试记录
func (s *Service) Delete(ctx context.Context, p identity.Principal, id string) error {
	f, err := s.fileRepo.FindFile(ctx, id)
	if err != nil {
		return err
	}
	if !f.CanDelete(p) || !p.HasInstanceScope(f.InstanceID, "delete") {
		return fault.NotFound()
	}
	instance, err := s.instances.Get(ctx, f.InstanceID)
	if err != nil {
		return err
	}
	// 先持久化 deleting，远端或元数据删除失败都保留重试入口
	f, err = s.fileRepo.BeginDelete(ctx, id)
	if err != nil {
		return err
	}
	// Telegram 或尚未落盘的 pending 记录保留远端文档；其他存储必须先成功删除正文
	if !instance.MetadataOnlyDelete() && f.Locator.ObjectKey != "" {
		if err = s.objectStore.Delete(ctx, instance, f.Locator); err != nil {
			_ = s.fileRepo.RecordFailure(context.WithoutCancel(ctx), id, "storage_failure")
			return &fault.Error{Code: "storage_failure", Message: "远端删除失败，已保留删除中记录，可重试", FileID: id}
		}
	}
	if err = s.fileRepo.RemoveFile(ctx, id); err != nil {
		_ = s.fileRepo.RecordFailure(context.WithoutCancel(ctx), id, "metadata_failure")
		return &fault.Error{Code: "metadata_failure", Message: "清理文件记录失败，可重试删除", FileID: id}
	}
	return nil
}

// GetFolder 校验当前身份是否有权访问指定文件夹
func (s *Service) GetFolder(ctx context.Context, p identity.Principal, id string) (Folder, error) {
	folder, err := s.fileRepo.FindFolder(ctx, id)
	if err != nil {
		return Folder{}, err
	}
	if !p.Admin && folder.OwnerID != p.Owner() {
		return Folder{}, fault.NotFound()
	}
	return folder, nil
}

// ListFolders 按目录与权限范围列出文件夹
func (s *Service) ListFolders(ctx context.Context, p identity.Principal, parentFilter string) ([]Folder, error) {
	owner := ""
	if !p.Admin {
		owner = p.Owner()
	}
	return s.fileRepo.ListFolders(ctx, parentFilter, owner)
}

// CreateFolder 校验名称与父目录后创建文件夹
func (s *Service) CreateFolder(ctx context.Context, p identity.Principal, name string, parentID *string) (Folder, error) {
	if !p.Has("upload") {
		return Folder{}, ErrUploadScope
	}
	if err := ValidateFolderName(name); err != nil {
		return Folder{}, err
	}
	if parentID != nil {
		if _, err := s.GetFolder(ctx, p, *parentID); err != nil {
			return Folder{}, err
		}
	}
	now := time.Now().UTC()
	folder := Folder{
		ID:        uuid.NewString(),
		Name:      name,
		ParentID:  parentID,
		OwnerID:   p.Owner(),
		CreatedAt: now,
		UpdatedAt: now,
	}
	if err := s.fileRepo.CreateFolder(ctx, folder); err != nil {
		return Folder{}, err
	}
	return folder, nil
}

// UpdateFolder 重命名或移动文件夹，并检查循环引用
func (s *Service) UpdateFolder(ctx context.Context, p identity.Principal, id string, name *string, setParent bool, parentID *string) (Folder, error) {
	if _, err := s.GetFolder(ctx, p, id); err != nil {
		return Folder{}, err
	}
	if name != nil {
		if err := ValidateFolderName(*name); err != nil {
			return Folder{}, err
		}
	}
	if setParent && parentID != nil {
		if *parentID == id {
			return Folder{}, ErrFolderCycle
		}
		if _, err := s.GetFolder(ctx, p, *parentID); err != nil {
			return Folder{}, err
		}
		// 沿父链向上检查，防止把文件夹移动到自己的子目录内
		cur := parentID
		for cur != nil {
			if *cur == id {
				return Folder{}, ErrFolderCycle
			}
			ancestor, err := s.fileRepo.FindFolder(ctx, *cur)
			if err != nil {
				return Folder{}, err
			}
			cur = ancestor.ParentID
		}
	}
	return s.fileRepo.UpdateFolder(ctx, id, name, setParent, parentID)
}

// DeleteFolder 删除空文件夹
func (s *Service) DeleteFolder(ctx context.Context, p identity.Principal, id string) error {
	if _, err := s.GetFolder(ctx, p, id); err != nil {
		return err
	}
	return s.fileRepo.DeleteFolder(ctx, id)
}

// UpdateFile 更新文件名称、所属文件夹或可见性
func (s *Service) UpdateFile(ctx context.Context, p identity.Principal, id string, name *string, setFolder bool, folderID *string, visibility *string) (File, error) {
	f, err := s.fileRepo.FindFile(ctx, id)
	if err != nil {
		return File{}, err
	}
	if (!f.CanRead(p) && !f.CanDelete(p)) || !p.CanAccessInstance(f.InstanceID) {
		return File{}, fault.NotFound()
	}
	if !p.HasInstanceScope(f.InstanceID, "delete") {
		return File{}, fault.New("forbidden", "无权修改该存储实例中的文件")
	}
	if name != nil {
		trimmed := strings.TrimSpace(*name)
		if err := ValidateName(trimmed); err != nil {
			return File{}, err
		}
		name = &trimmed
	}
	if visibility != nil {
		if *visibility != "private" && *visibility != "public" {
			return File{}, ErrVisibility
		}
		instance, err := s.instances.Get(ctx, f.InstanceID)
		if err != nil {
			return File{}, err
		}
		if err := instance.Accept(*visibility); err != nil {
			return File{}, err
		}
	}
	if setFolder && folderID != nil {
		if _, err := s.GetFolder(ctx, p, *folderID); err != nil {
			return File{}, err
		}
	}
	return s.fileRepo.UpdateFile(ctx, id, name, setFolder, folderID, visibility)
}

func newShareCode() (string, error) {
	var raw [7]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(raw[:]), nil
}

// ListShares 列出当前身份可见的分享记录
func (s *Service) ListShares(ctx context.Context, p identity.Principal) ([]Share, error) {
	if !p.Has("read") && !p.Has("share") {
		return nil, fault.New("forbidden", "需要查看或分享权限")
	}
	owner := ""
	if !p.Admin {
		owner = p.Owner()
	}
	return s.fileRepo.ListShares(ctx, owner)
}

// CreateShare 校验目标文件并生成带可选有效期的分享记录
func (s *Service) CreateShare(ctx context.Context, p identity.Principal, title string, fileIDs []string, expiresAt *time.Time, allowVideoPlay bool) (Share, error) {
	if !p.Has("share") {
		return Share{}, fault.New("forbidden", "需要 share 权限")
	}
	if len(fileIDs) == 0 || len(fileIDs) > 50 {
		return Share{}, fault.New("invalid_request", "请选择 1 至 50 个文件进行分享")
	}
	seen := make(map[string]struct{}, len(fileIDs))
	unique := make([]string, 0, len(fileIDs))
	firstName := ""
	for _, id := range fileIDs {
		if _, dup := seen[id]; dup {
			continue
		}
		f, err := s.fileRepo.FindFile(ctx, id)
		if err != nil {
			return Share{}, err
		}
		if !f.CanRead(p) && !f.CanDelete(p) {
			return Share{}, fault.NotFound()
		}
		if !p.HasInstanceScope(f.InstanceID, "share") {
			return Share{}, fault.New("forbidden", "无权分享该存储实例中的文件")
		}
		if f.State != "ready" || f.Visibility != "public" {
			return Share{}, fault.New("invalid_request", "仅已就绪的公开文件可创建分享链接")
		}
		if firstName == "" {
			firstName = f.Name
		}
		seen[id] = struct{}{}
		unique = append(unique, id)
	}
	cleanTitle := strings.TrimSpace(title)
	if cleanTitle == "" {
		if len(unique) == 1 {
			cleanTitle = firstName
		} else {
			cleanTitle = fmt.Sprintf("%s 等 %d 个文件", firstName, len(unique))
		}
	}
	if len(cleanTitle) > 200 {
		cleanTitle = cleanTitle[:200]
	}
	code, err := newShareCode()
	if err != nil {
		return Share{}, err
	}
	now := time.Now().UTC()
	var exp *time.Time
	if expiresAt != nil {
		t := expiresAt.UTC()
		exp = &t
	}
	share := Share{
		ID:             uuid.NewString(),
		Code:           code,
		Title:          cleanTitle,
		FileIDs:        unique,
		OwnerID:        p.Owner(),
		AllowVideoPlay: allowVideoPlay,
		ExpiresAt:      exp,
		CreatedAt:      now,
		UpdatedAt:      now,
	}
	if err := s.fileRepo.CreateShare(ctx, share); err != nil {
		return Share{}, err
	}
	return share, nil
}

// GetPublicShareByCode 按短码读取分享记录（供公开分享页校验状态）
func (s *Service) GetPublicShareByCode(ctx context.Context, code string) (Share, error) {
	return s.fileRepo.FindShareByCode(ctx, code)
}

// UpdateShare 修改分享标题、有效期、视频播放权限或停止/恢复状态
func (s *Service) UpdateShare(ctx context.Context, p identity.Principal, id string, title *string, setExpires bool, expiresAt *time.Time, revoked *bool, allowVideoPlay *bool) (Share, error) {
	existing, err := s.fileRepo.FindShare(ctx, id)
	if err != nil {
		return Share{}, err
	}
	if !p.Admin && existing.OwnerID != p.Owner() {
		return Share{}, fault.NotFound()
	}
	var cleanTitle *string
	if title != nil {
		t := strings.TrimSpace(*title)
		if t == "" || len(t) > 200 {
			return Share{}, fault.New("invalid_request", "分享名称长度必须为 1 至 200 字符")
		}
		cleanTitle = &t
	}
	var exp *time.Time
	if setExpires && expiresAt != nil {
		t := expiresAt.UTC()
		exp = &t
	}
	return s.fileRepo.UpdateShare(ctx, id, cleanTitle, setExpires, exp, revoked, allowVideoPlay)
}

// DeleteShare 删除分享记录
func (s *Service) DeleteShare(ctx context.Context, p identity.Principal, id string) error {
	existing, err := s.fileRepo.FindShare(ctx, id)
	if err != nil {
		return err
	}
	if !p.Admin && existing.OwnerID != p.Owner() {
		return fault.NotFound()
	}
	return s.fileRepo.DeleteShare(ctx, id)
}
