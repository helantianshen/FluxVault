// 文件仓储：在锁内完成状态转换、筛选及分页

package memory

import (
	"context"
	"sort"
	"strings"
	"time"

	"fluxvault/server-go/internal/fault"
	"fluxvault/server-go/internal/modules/file"
	"fluxvault/server-go/internal/modules/storage"
)

type fileRepository struct{ *store }

// CreateFile 在写锁内复核实例上传能力和文件唯一性后保存元数据
func (s *fileRepository) CreateFile(_ context.Context, f file.File) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	i, ok := s.instances[f.InstanceID]
	if !ok {
		return fault.NotFound()
	}
	if err := i.Accept(f.Visibility); err != nil {
		return err
	}
	if _, ok := s.files[f.ID]; ok {
		return file.ErrFileExists
	}
	s.files[f.ID] = f
	return nil
}

// FindFile 在读锁内查找文件，不存在时返回统一领域错误
func (s *fileRepository) FindFile(_ context.Context, id string) (file.File, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	f, ok := s.files[id]
	if !ok {
		return f, fault.NotFound()
	}
	return f, nil
}

// ListFiles 按归属和筛选条件选取文件，稳定排序后返回分页结果
func (s *fileRepository) ListFiles(_ context.Context, filter file.Filter) (file.Page, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	items := []file.File{}
	for _, f := range s.files {
		ownerMismatch := filter.OwnerID != "" && f.OwnerID != filter.OwnerID
		stateMismatch := filter.State != "" && f.State != filter.State
		visibilityMismatch := filter.Visibility != "" && f.Visibility != filter.Visibility
		instanceMismatch := filter.InstanceID != "" && f.InstanceID != filter.InstanceID
		folderMismatch := false
		if filter.FolderID == "root" {
			folderMismatch = f.FolderID != nil
		} else if filter.FolderID != "" {
			folderMismatch = f.FolderID == nil || *f.FolderID != filter.FolderID
		}
		nameMismatch := !strings.Contains(strings.ToLower(f.Name), strings.ToLower(filter.Query))
		if ownerMismatch || stateMismatch || visibilityMismatch || instanceMismatch || folderMismatch || nameMismatch {
			continue
		}
		items = append(items, f)
	}
	sort.Slice(items, func(i, j int) bool {
		a, b := items[i], items[j]
		switch filter.Sort {
		case "created_asc":
			if a.CreatedAt.Equal(b.CreatedAt) {
				return a.ID < b.ID
			}
			return a.CreatedAt.Before(b.CreatedAt)
		case "name_asc", "name_desc":
			an, bn := strings.ToLower(a.Name), strings.ToLower(b.Name)
			if an == bn {
				return a.ID < b.ID
			}
			if filter.Sort == "name_asc" {
				return an < bn
			}
			return an > bn
		case "size_desc", "size_asc":
			if a.Size == b.Size {
				return a.ID < b.ID
			}
			if filter.Sort == "size_asc" {
				return a.Size < b.Size
			}
			return a.Size > b.Size
		}
		if a.CreatedAt.Equal(b.CreatedAt) {
			return a.ID > b.ID
		}
		return a.CreatedAt.After(b.CreatedAt)
	})
	total := len(items)
	start, end := filter.Params.Bounds(total)
	return file.Page{Items: items[start:end], Total: total, Limit: filter.Limit, Offset: filter.Offset}, nil
}

// CompleteFile 仅允许 pending 在写锁内转为 ready，同时确认定位符和字节数
func (s *fileRepository) CompleteFile(_ context.Context, id string, locator storage.Locator, size int64) (file.File, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	f, ok := s.files[id]
	if !ok {
		return f, fault.NotFound()
	}
	if f.State != "pending" {
		return f, file.ErrNotPending
	}
	f.Locator = locator
	f.Size = size
	f.State = "ready"
	f.LastError = ""
	f.UpdatedAt = time.Now().UTC()
	s.files[id] = f
	return f, nil
}

// RecordFailure 在写锁内保留安全错误代码和更新时间，不改变文件状态
func (s *fileRepository) RecordFailure(_ context.Context, id, code string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	f, ok := s.files[id]
	if !ok {
		return fault.NotFound()
	}
	f.LastError = code
	f.UpdatedAt = time.Now().UTC()
	s.files[id] = f
	return nil
}

// BeginDelete 在写锁内设置可重试的 deleting 状态
func (s *fileRepository) BeginDelete(_ context.Context, id string) (file.File, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	f, ok := s.files[id]
	if !ok {
		return f, fault.NotFound()
	}
	f.State = "deleting"
	f.UpdatedAt = time.Now().UTC()
	s.files[id] = f
	return f, nil
}

// RemoveFile 仅移除 deleting 元数据，记录已不存在时按幂等成功处理
func (s *fileRepository) RemoveFile(_ context.Context, id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	f, ok := s.files[id]
	if !ok {
		return nil
	}
	if f.State != "deleting" {
		return file.ErrNotDeleting
	}
	delete(s.files, id)
	return nil
}

// UpdateFile 在写锁内更新文件名称、所属文件夹或可见性
func (s *fileRepository) UpdateFile(_ context.Context, id string, name *string, setFolder bool, folderID *string, visibility *string) (file.File, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	f, ok := s.files[id]
	if !ok {
		return f, fault.NotFound()
	}
	if name != nil {
		f.Name = *name
	}
	if setFolder {
		if folderID != nil {
			if _, ok := s.folders[*folderID]; !ok {
				return f, fault.NotFound()
			}
		}
		f.FolderID = folderID
	}
	if visibility != nil {
		f.Visibility = *visibility
	}
	f.UpdatedAt = time.Now().UTC()
	s.files[id] = f
	return f, nil
}

// ListFolders 按目录与权限范围列出文件夹
func (s *fileRepository) ListFolders(_ context.Context, parentFilter, ownerID string) ([]file.Folder, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	items := []file.Folder{}
	for _, folder := range s.folders {
		if ownerID != "" && folder.OwnerID != ownerID {
			continue
		}
		if parentFilter == "root" && folder.ParentID != nil {
			continue
		} else if parentFilter != "" && parentFilter != "root" && (folder.ParentID == nil || *folder.ParentID != parentFilter) {
			continue
		}
		items = append(items, folder)
	}
	sort.Slice(items, func(i, j int) bool {
		return strings.ToLower(items[i].Name) < strings.ToLower(items[j].Name)
	})
	return items, nil
}

// FindFolder 按标识查找文件夹
func (s *fileRepository) FindFolder(_ context.Context, id string) (file.Folder, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	folder, ok := s.folders[id]
	if !ok {
		return folder, fault.NotFound()
	}
	return folder, nil
}

// CreateFolder 检查同级重名并创建文件夹
func (s *fileRepository) CreateFolder(_ context.Context, folder file.Folder) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, existing := range s.folders {
		sameParent := (existing.ParentID == nil && folder.ParentID == nil) || (existing.ParentID != nil && folder.ParentID != nil && *existing.ParentID == *folder.ParentID)
		if sameParent && existing.Name == folder.Name {
			return file.ErrFolderExists
		}
	}
	s.folders[folder.ID] = folder
	return nil
}

// UpdateFolder 重命名或移动文件夹
func (s *fileRepository) UpdateFolder(_ context.Context, id string, name *string, setParent bool, parentID *string) (file.Folder, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	folder, ok := s.folders[id]
	if !ok {
		return folder, fault.NotFound()
	}
	nextName := folder.Name
	if name != nil {
		nextName = *name
	}
	nextParent := folder.ParentID
	if setParent {
		nextParent = parentID
	}
	for _, existing := range s.folders {
		if existing.ID == id {
			continue
		}
		sameParent := (existing.ParentID == nil && nextParent == nil) || (existing.ParentID != nil && nextParent != nil && *existing.ParentID == *nextParent)
		if sameParent && existing.Name == nextName {
			return folder, file.ErrFolderExists
		}
	}
	folder.Name = nextName
	folder.ParentID = nextParent
	folder.UpdatedAt = time.Now().UTC()
	s.folders[id] = folder
	return folder, nil
}

// DeleteFolder 删除空文件夹
func (s *fileRepository) DeleteFolder(_ context.Context, id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, ok := s.folders[id]; !ok {
		return fault.NotFound()
	}
	for _, child := range s.folders {
		if child.ParentID != nil && *child.ParentID == id {
			return file.ErrFolderNotEmpty
		}
	}
	for _, f := range s.files {
		if f.FolderID != nil && *f.FolderID == id {
			return file.ErrFolderNotEmpty
		}
	}
	delete(s.folders, id)
	return nil
}

// ListShares 按权限范围列出分享记录
func (s *fileRepository) ListShares(_ context.Context, ownerID string) ([]file.Share, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	items := make([]file.Share, 0, len(s.shares))
	for _, item := range s.shares {
		if ownerID != "" && item.OwnerID != ownerID {
			continue
		}
		cloned := item
		cloned.FileIDs = append([]string(nil), item.FileIDs...)
		items = append(items, cloned)
	}
	sort.Slice(items, func(i, j int) bool {
		if !items[i].CreatedAt.Equal(items[j].CreatedAt) {
			return items[i].CreatedAt.After(items[j].CreatedAt)
		}
		return items[i].ID > items[j].ID
	})
	return items, nil
}

// FindShare 按 ID 查找分享记录
func (s *fileRepository) FindShare(_ context.Context, id string) (file.Share, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	item, ok := s.shares[id]
	if !ok {
		return file.Share{}, fault.NotFound()
	}
	item.FileIDs = append([]string(nil), item.FileIDs...)
	return item, nil
}

// FindShareByCode 按短码查找分享记录
func (s *fileRepository) FindShareByCode(_ context.Context, code string) (file.Share, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	id, ok := s.shareCodes[code]
	if !ok {
		return file.Share{}, fault.NotFound()
	}
	item, ok := s.shares[id]
	if !ok {
		return file.Share{}, fault.NotFound()
	}
	item.FileIDs = append([]string(nil), item.FileIDs...)
	return item, nil
}

// CreateShare 写入新的分享记录
func (s *fileRepository) CreateShare(_ context.Context, share file.Share) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, exists := s.shareCodes[share.Code]; exists {
		return fault.New("conflict", "分享短码冲突，请重试")
	}
	cloned := share
	cloned.FileIDs = append([]string(nil), share.FileIDs...)
	s.shares[share.ID] = cloned
	s.shareCodes[share.Code] = share.ID
	return nil
}

// UpdateShare 更新分享标题、有效期、视频播放权限或停止状态
func (s *fileRepository) UpdateShare(_ context.Context, id string, title *string, setExpires bool, expiresAt *time.Time, revoked *bool, allowVideoPlay *bool) (file.Share, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	item, ok := s.shares[id]
	if !ok {
		return file.Share{}, fault.NotFound()
	}
	if title != nil {
		item.Title = *title
	}
	if setExpires {
		item.ExpiresAt = expiresAt
	}
	if allowVideoPlay != nil {
		item.AllowVideoPlay = *allowVideoPlay
	}
	if revoked != nil {
		if *revoked {
			now := time.Now().UTC()
			item.RevokedAt = &now
		} else {
			item.RevokedAt = nil
		}
	}
	item.UpdatedAt = time.Now().UTC()
	s.shares[id] = item
	item.FileIDs = append([]string(nil), item.FileIDs...)
	return item, nil
}

// DeleteShare 删除分享记录
func (s *fileRepository) DeleteShare(_ context.Context, id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	item, ok := s.shares[id]
	if !ok {
		return fault.NotFound()
	}
	delete(s.shareCodes, item.Code)
	delete(s.shares, id)
	return nil
}
