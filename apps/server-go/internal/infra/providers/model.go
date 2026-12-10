// 存储适配基础设施：声明内部适配端口与版本化定位数据

package providers

import (
	"context"
	"io"
	"os"
)

// The cloud Bot API can only retrieve documents up to 20 MiB.
const telegramCloudMaxBytes int64 = 20 << 20

// SecretResolver 按名称读取运行配置，找不到时返回 false
type SecretResolver func(string) (string, bool)

type PartRef struct {
	Key  string `json:"key"`
	Size int64  `json:"size"`
}

type remoteLocator struct {
	Version  int       `json:"v"`
	Provider string    `json:"provider"`
	Instance string    `json:"instance"`
	Target   string    `json:"target"`
	Key      string    `json:"key,omitempty"`
	Parts    []PartRef `json:"parts,omitempty"`
}

type adapter interface {
	upload(context.Context, string, *os.File, int64) (string, error)
	download(context.Context, string) (io.ReadCloser, error)
	delete(context.Context, string) error
}

type binding struct {
	adapter  adapter
	target   string
	maxBytes int64
}
