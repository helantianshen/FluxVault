// HTTP 中间件：固定安全响应头与受限跨域策略

package middleware

import (
	"net"
	"net/http"
	"net/url"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// Headers 设置请求标识、安全头与允许来源，并直接结束预检请求
func Headers(allowedOrigin string) gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("X-Request-ID", uuid.NewString())
		c.Header("X-Content-Type-Options", "nosniff")
		c.Header("Cache-Control", "no-store")
		if origin := c.GetHeader("Origin"); origin != "" && permitsOrigin(c.Request, origin, allowedOrigin) {
			c.Header("Access-Control-Allow-Origin", origin)
			c.Header("Vary", "Origin")
			c.Header("Access-Control-Allow-Headers", "Authorization, Content-Type")
			c.Header("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS")
			c.Header("Access-Control-Expose-Headers", "X-Request-ID")
		}
		if c.Request.Method == http.MethodOptions {
			c.AbortWithStatus(http.StatusNoContent)
			return
		}
		c.Next()
	}
}

func permitsOrigin(r *http.Request, origin, allowed string) bool {
	port, sameHost := strings.CutPrefix(allowed, "same-host:")
	if !sameHost {
		return origin == allowed
	}
	u, err := url.Parse(origin)
	host, _, splitErr := net.SplitHostPort(r.Host)
	if splitErr != nil {
		host = r.Host
	}
	return err == nil && (u.Scheme == "http" || u.Scheme == "https") &&
		u.User == nil && u.Path == "" && u.RawQuery == "" && u.Fragment == "" &&
		u.Port() == port && strings.EqualFold(u.Hostname(), host)
}
