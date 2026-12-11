// 文件模型：保存元数据、内部定位及分页查询结果

package file

import (
	"time"

	"fluxvault/server-go/internal/modules/storage"
	"fluxvault/server-go/pkg/pagination"
)

// File 保存文件元数据和内部对象定位，HTTP 输出必须使用安全视图
type File struct {
	ID          string
	Name        string
	ContentType string
	Size        int64
	InstanceID  string
	OwnerID     string
	Visibility  string
	State       string
	Locator     storage.Locator
	LastError   string
	FolderID    *string
	CreatedAt   time.Time
	UpdatedAt   time.Time
}

// Folder 保存控制台文件目录结构
type Folder struct {
	ID        string
	Name      string
	ParentID  *string
	OwnerID   string
	CreatedAt time.Time
	UpdatedAt time.Time
}

// Filter 限定文件筛选条件和分页范围，OwnerID 由业务服务收紧
type Filter struct {
	Query      string
	State      string
	Visibility string
	InstanceID string
	FolderID   string
	OwnerID    string
	Sort       string
	pagination.Params
}

// FileSorts 列出允许的文件排序方式
var FileSorts = []string{"", "created_desc", "created_asc", "name_asc", "name_desc", "size_desc", "size_asc"}

// Page 携带文件列表与分页元数据
type Page = pagination.Page[File]

// Share 记录可控的公开分享链接及有效期状态
type Share struct {
	ID             string
	Code           string
	Title          string
	FileIDs        []string
	OwnerID        string
	AllowVideoPlay bool
	ExpiresAt      *time.Time
	RevokedAt      *time.Time
	CreatedAt      time.Time
	UpdatedAt      time.Time
}

// Status 计算分享记录当前是否有效、已过期或已停止
func (s Share) Status(now time.Time) string {
	if s.RevokedAt != nil {
		return "revoked"
	}
	if s.ExpiresAt != nil && !now.Before(*s.ExpiresAt) {
		return "expired"
	}
	return "active"
}
