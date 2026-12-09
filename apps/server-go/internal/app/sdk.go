// SDK 组装入口：真实对象适配器的显式构造，默认运行仍使用 mock

package app

import (
	"os"

	"fluxvault/server-go/internal/config"
	"fluxvault/server-go/internal/infra/providers"
	"fluxvault/server-go/internal/modules/file"
	"fluxvault/server-go/internal/modules/storage"
)

// SDKObjects 构造从环境变量或加密内联凭据解析 Secret 的对象适配器，构造时不发送网络请求
func SDKObjects(c config.Config) file.ObjectStore {
	return providers.NewWithDecrypt(
		os.LookupEnv,
		func(enc string) ([]byte, error) { return storage.DecryptCredentials(c.JWTSecret, enc) },
		c.UploadBytes(),
		c.TransferTimeout(),
	)
}
