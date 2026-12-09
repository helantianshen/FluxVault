// 存储模型：区分实例配置与远端对象定位

package storage

import (
	"context"
	"time"
)

// Instance 保存实例能力和 Secret 名称引用，不持有真实凭据
type Instance struct {
	ID               string
	Name             string
	Provider         string
	PrivateSupported bool
	SecretRef        string
	CredentialsEnc   string
	Enabled          bool
	CreatedAt        time.Time
}

// Locator 保存适配器使用的内部定位符，不向 HTTP 客户端公开
type Locator struct{ ObjectKey string }

// UploadInfo 携带上传文件的展示元信息，供通知类适配器（如 Telegram）生成附言
type UploadInfo struct {
	Name      string
	ShareURL  string
	CreatedAt time.Time
}

type uploadInfoKey struct{}

// WithUploadInfo 将文件展示元信息写入上下文
func WithUploadInfo(ctx context.Context, info UploadInfo) context.Context {
	return context.WithValue(ctx, uploadInfoKey{}, info)
}

// UploadInfoFromContext 从上下文读取文件展示元信息
func UploadInfoFromContext(ctx context.Context) (UploadInfo, bool) {
	info, ok := ctx.Value(uploadInfoKey{}).(UploadInfo)
	return info, ok
}
