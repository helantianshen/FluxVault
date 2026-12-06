// 服务运行信息：按实际组装模式返回数据库与对象存储能力

package server

import (
	"strconv"

	"fluxvault/server-go/internal/infra/memory"

	"github.com/gin-gonic/gin"
)

func system(mode string, uploadBytes int64) gin.HandlerFunc {
	real := mode == "d1" || mode == "sqlite"
	database := mode
	var total any
	if !real {
		mode, database = "mock", "memory"
		uploadBytes, total = memory.MaxFileBytes, memory.MaxTotalBytes
	}
	return func(c *gin.Context) {
		c.JSON(200, gin.H{"mode": mode, "backend": "go", "version": "0.1.0", "max_file_bytes": uploadBytes, "max_total_bytes": total, "database": database, "real_providers": real})
	}
}
func health(mode string, uploadBytes int64) gin.HandlerFunc {
	if mode == "" {
		mode = "mock"
	}
	return func(c *gin.Context) {
		if uploadBytes > 0 {
			c.Header("X-FluxVault-Max-Upload-Bytes", strconv.FormatInt(uploadBytes, 10))
		}
		c.JSON(200, gin.H{"status": "ok", "mode": mode, "backend": "go"})
	}
}
