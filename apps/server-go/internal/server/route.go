// HTTP 路由：集中注册独立的 Public 与 Admin 入口

// Package server 构造传输服务和完整路由，不组装业务依赖
package server

import (
	"encoding/base64"
	"net/http"

	"fluxvault/server-go/internal/fault"
	"fluxvault/server-go/internal/httpx"
	"fluxvault/server-go/internal/middleware"
	"fluxvault/server-go/internal/modules/auth"
	"fluxvault/server-go/internal/modules/file"
	"fluxvault/server-go/internal/modules/identity"
	"fluxvault/server-go/internal/modules/storage"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// Handlers 汇集各模块已完成注入的协议处理对象
type Handlers struct {
	Auth      *auth.Handler
	Files     *file.Handler
	Instances *storage.Handler
	Keys      *identity.Handler
	Mode      string
}

// Routes 保存独立的管理员和公开 API，避免两种认证链交叉注册
type Routes struct{ Public, Admin http.Handler }

// NewRoutes 一次构造两套监听入口，认证顺序在路由组处明确
func NewRoutes(h Handlers, authentication *middleware.Auth, allowedOrigin string) Routes {
	public := router(allowedOrigin)
	public.GET("/healthz", health(h.Mode))
	public.GET("/s/:code", shortLink("/content"))
	public.GET("/p/:code", shortLink("/preview/detail"))
	api := public.Group("/api/v1")
	api.GET("/files/:id/content", authentication.OptionalKey, h.Files.Download)
	api.GET("/files/:id/preview", authentication.OptionalKey, h.Files.Preview)
	api.GET("/files/:id/preview/:variant", authentication.OptionalKey, h.Files.Preview)
	api.Use(authentication.Key)
	api.GET("/files", h.Files.List)
	api.POST("/files", h.Files.Upload)
	api.GET("/files/:id", h.Files.Get)
	api.DELETE("/files/:id", h.Files.Delete)

	admin := router(allowedOrigin)
	admin.GET("/healthz", health(h.Mode))
	admin.POST("/admin/v1/auth/login", h.Auth.Login)
	management := admin.Group("/admin/v1", authentication.Console)
	management.GET("/system", system(h.Mode))
	management.GET("/auth/me", h.Auth.Me)
	fileRoutes(management, h.Files)
	management.GET("/instances", h.Instances.List)
	privileged := management.Group("", middleware.RequireAdmin)
	privileged.POST("/instances", h.Instances.Create)
	privileged.PATCH("/instances/:id", h.Instances.Update)
	privileged.DELETE("/instances/:id", h.Instances.Delete)
	privileged.GET("/keys", h.Keys.List)
	privileged.POST("/keys", h.Keys.Create)
	privileged.PATCH("/keys/:id", h.Keys.Update)
	privileged.POST("/keys/:id/rotate", h.Keys.Rotate)
	privileged.GET("/users", h.Auth.ListUsers)
	privileged.POST("/users", h.Auth.CreateUser)
	privileged.DELETE("/users/:id", h.Auth.DeleteUser)
	return Routes{Public: public, Admin: admin}
}

func shortLink(suffix string) gin.HandlerFunc {
	return func(c *gin.Context) {
		code := c.Param("code")
		raw, err := base64.RawURLEncoding.Strict().DecodeString(code)
		id, parseErr := uuid.FromBytes(raw)
		if len(code) != 22 || err != nil || parseErr != nil {
			httpx.Error(c, fault.NotFound())
			return
		}
		c.Redirect(http.StatusTemporaryRedirect, "/api/v1/files/"+id.String()+suffix)
	}
}

func fileRoutes(group *gin.RouterGroup, handler *file.Handler) {
	group.GET("/files", handler.List)
	group.POST("/files", handler.Upload)
	group.GET("/files/:id", handler.Get)
	group.GET("/files/:id/content", handler.Download)
	group.GET("/files/:id/preview", handler.Preview)
	group.GET("/files/:id/preview/:variant", handler.Preview)
	group.DELETE("/files/:id", handler.Delete)
}
