// HTTP 路由：集中注册独立的 Public 与 Admin 入口

// Package server 构造传输服务和完整路由，不组装业务依赖
package server

import (
	"net/http"

	"fluxvault/server-go/internal/fault"
	"fluxvault/server-go/internal/httpx"
	"fluxvault/server-go/internal/middleware"
	"fluxvault/server-go/internal/modules/auth"
	"fluxvault/server-go/internal/modules/file"
	"fluxvault/server-go/internal/modules/identity"
	"fluxvault/server-go/internal/modules/storage"

	"github.com/gin-gonic/gin"
)

// Handlers 汇集各模块已完成注入的协议处理对象
type Handlers struct {
	Auth        *auth.Handler
	Files       *file.Handler
	Instances   *storage.Handler
	Keys        *identity.Handler
	Mode        string
	UploadBytes int64
}

// Routes 保存独立的管理员和公开 API，避免两种认证链交叉注册
type Routes struct{ Public, Admin http.Handler }

// NewRoutes 一次构造两套监听入口，认证顺序在路由组处明确
func NewRoutes(h Handlers, authentication *middleware.Auth, allowedOrigin string) Routes {
	public := router(allowedOrigin)
	public.GET("/healthz", health(h.Mode, h.UploadBytes))
	public.GET("/s/:code", shortLink("/content"))
	public.GET("/p/:code", shortLink("/preview/detail"))
	public.GET("/i/:code", h.Files.ShareImage)
	public.GET("/g/:codes", h.Files.ShareGallery)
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
	admin.GET("/healthz", health(h.Mode, h.UploadBytes))
	admin.POST("/admin/v1/auth/login", h.Auth.Login)
	admin.POST("/admin/v1/auth/pair/status", h.Auth.PairStatus)
	admin.POST("/admin/v1/auth/pair/sync", h.Auth.PairSync)
	management := admin.Group("/admin/v1", authentication.Console)
	management.GET("/system", system(h.Mode, h.UploadBytes))
	management.GET("/auth/me", h.Auth.Me)
	management.POST("/auth/password", h.Auth.ChangePassword)
	fileRoutes(management, h.Files)
	management.POST("/uploads/init", h.Files.InitChunkUpload)
	management.PUT("/uploads/:id/chunks/:index", h.Files.UploadChunk)
	management.POST("/uploads/:id/complete", h.Files.CompleteChunkUpload)
	management.DELETE("/uploads/:id", h.Files.AbortChunkUpload)
	management.POST("/uploads/url", h.Files.UploadFromURL)
	management.PATCH("/files/:id", h.Files.UpdateFile)
	management.GET("/folders", h.Files.ListFolders)
	management.POST("/folders", h.Files.CreateFolder)
	management.PATCH("/folders/:id", h.Files.UpdateFolder)
	management.DELETE("/folders/:id", h.Files.DeleteFolder)
	management.GET("/shares", h.Files.ListShares)
	management.POST("/shares", h.Files.CreateShare)
	management.PATCH("/shares/:id", h.Files.UpdateShare)
	management.DELETE("/shares/:id", h.Files.DeleteShare)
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
	privileged.PATCH("/users/:id", h.Auth.UpdateUser)
	privileged.DELETE("/users/:id", h.Auth.DeleteUser)
	return Routes{Public: public, Admin: admin}
}

func shortLink(suffix string) gin.HandlerFunc {
	return func(c *gin.Context) {
		id := file.DecodeShortCode(c.Param("code"))
		if id == "" {
			httpx.Error(c, fault.NotFound())
			return
		}
		c.Redirect(http.StatusTemporaryRedirect, "/api/v1/files/"+id+suffix)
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
