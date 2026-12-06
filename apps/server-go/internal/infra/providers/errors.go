// 模块错误定义：集中保存稳定错误类别和安全说明

package providers

import (
	"fmt"

	"fluxvault/server-go/internal/fault"
)

// ErrStorageFailure 表示远端存储请求失败或实例配置无效
var ErrStorageFailure = fault.New("storage_failure", "远端存储请求失败或实例配置无效")

func uploadTooLarge(maxBytes int64) error {
	return fault.New("payload_too_large", fmt.Sprintf("此存储实例单文件上限为 %d MiB", maxBytes>>20))
}
