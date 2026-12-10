// 管理员登录接口：请求校验及 JWT 响应

package auth

import (
	"encoding/json"
	"time"

	"fluxvault/server-go/internal/httpx"

	"github.com/gin-gonic/gin"
)

// Handler 将管理员登录请求适配为认证服务调用
type Handler struct{ service *Service }

// NewHandler 注入管理员认证服务
func NewHandler(service *Service) *Handler { return &Handler{service: service} }

type loginRequest struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

type loginResponse struct {
	AccessToken string    `json:"access_token"`
	TokenType   string    `json:"token_type"`
	ExpiresAt   time.Time `json:"expires_at"`
}

// Login 验证管理员凭据并返回 JWT 及到期时间
// POST /admin/v1/auth/login
func (h *Handler) Login(c *gin.Context) {
	var input loginRequest
	if !httpx.Decode(c, &input) {
		return
	}
	if len(input.Username) < 1 || len(input.Username) > 120 || len(input.Password) < 1 || len(input.Password) > 72 {
		httpx.Error(c, ErrLoginInput)
		return
	}
	token, expiry, err := h.service.Login(c.Request.Context(), input.Username, input.Password)
	if err != nil {
		httpx.Error(c, err)
		return
	}
	c.JSON(200, loginResponse{AccessToken: token, TokenType: "Bearer", ExpiresAt: expiry})
}

// PairStatus 校验节点 API Key 并返回是否已创建管理员账号
// POST /admin/v1/auth/pair/status
func (h *Handler) PairStatus(c *gin.Context) {
	var input struct {
		APIKey string `json:"api_key"`
	}
	if !httpx.Decode(c, &input) {
		return
	}
	if len(input.APIKey) < 1 || len(input.APIKey) > 256 {
		httpx.Error(c, ErrNodeKeyInvalid)
		return
	}
	initialized, username, err := h.service.PairStatus(c.Request.Context(), input.APIKey)
	if err != nil {
		httpx.Error(c, err)
		return
	}
	if initialized {
		c.JSON(200, gin.H{"initialized": true, "username": username})
		return
	}
	c.JSON(200, gin.H{"initialized": false})
}

// PairSync 使用节点 API Key 创建或重置管理员账号并签发登录令牌
// POST /admin/v1/auth/pair/sync
func (h *Handler) PairSync(c *gin.Context) {
	var input struct {
		APIKey   string `json:"api_key"`
		Username string `json:"username"`
		Password string `json:"password"`
		Reset    bool   `json:"reset"`
	}
	if !httpx.Decode(c, &input) {
		return
	}
	if len(input.APIKey) < 1 || len(input.APIKey) > 256 {
		httpx.Error(c, ErrNodeKeyInvalid)
		return
	}
	token, expiry, err := h.service.PairSync(c.Request.Context(), input.APIKey, input.Username, input.Password, input.Reset)
	if err != nil {
		httpx.Error(c, err)
		return
	}
	c.JSON(200, loginResponse{AccessToken: token, TokenType: "Bearer", ExpiresAt: expiry})
}

func (h *Handler) Me(c *gin.Context) {
	c.JSON(200, c.MustGet("console_user"))
}

func (h *Handler) ListUsers(c *gin.Context) {
	users, err := h.service.ListUsers(c.Request.Context())
	if err != nil {
		httpx.Error(c, err)
		return
	}
	c.JSON(200, gin.H{"items": users})
}

func (h *Handler) CreateUser(c *gin.Context) {
	var input struct {
		Username         string              `json:"username"`
		Password         string              `json:"password"`
		Role             string              `json:"role"`
		Scopes           []string            `json:"scopes"`
		AllowedInstances *[]string           `json:"allowed_instances"`
		InstanceScopes   map[string][]string `json:"instance_scopes"`
		Disabled         bool                `json:"disabled"`
	}
	if !httpx.Decode(c, &input) {
		return
	}
	user, err := h.service.CreateUser(c.Request.Context(), input.Username, input.Password, input.Role, input.Scopes, input.AllowedInstances, input.InstanceScopes, input.Disabled)
	if err != nil {
		httpx.Error(c, err)
		return
	}
	c.JSON(201, user)
}

func (h *Handler) UpdateUser(c *gin.Context) {
	var raw map[string]json.RawMessage
	if !httpx.Decode(c, &raw) {
		return
	}
	if len(raw) == 0 {
		httpx.Error(c, errUserInput)
		return
	}
	var (
		password          *string
		role              *string
		scopes            *[]string
		setAllowed        bool
		allowed           *[]string
		setInstanceScopes bool
		instanceScopes    map[string][]string
		disabled          *bool
	)
	for k, v := range raw {
		switch k {
		case "password":
			var s string
			if json.Unmarshal(v, &s) != nil {
				httpx.Error(c, errUserInput)
				return
			}
			password = &s
		case "role":
			var s string
			if json.Unmarshal(v, &s) != nil {
				httpx.Error(c, errUserInput)
				return
			}
			role = &s
		case "scopes":
			var sc []string
			if json.Unmarshal(v, &sc) != nil {
				httpx.Error(c, errUserInput)
				return
			}
			scopes = &sc
		case "allowed_instances":
			setAllowed = true
			if string(v) != "null" {
				var list []string
				if json.Unmarshal(v, &list) != nil {
					httpx.Error(c, errUserInput)
					return
				}
				allowed = &list
			}
		case "instance_scopes":
			setInstanceScopes = true
			if string(v) != "null" {
				var m map[string][]string
				if json.Unmarshal(v, &m) != nil {
					httpx.Error(c, errUserInput)
					return
				}
				instanceScopes = m
			}
		case "disabled":
			var b bool
			if json.Unmarshal(v, &b) != nil {
				httpx.Error(c, errUserInput)
				return
			}
			disabled = &b
		default:
			httpx.Error(c, errUserInput)
			return
		}
	}
	caller := c.MustGet("console_user").(User)
	user, err := h.service.UpdateUser(c.Request.Context(), caller.ID, c.Param("id"), password, role, scopes, setAllowed, allowed, setInstanceScopes, instanceScopes, disabled)
	if err != nil {
		httpx.Error(c, err)
		return
	}
	c.JSON(200, user)
}

func (h *Handler) ChangePassword(c *gin.Context) {
	var input struct {
		CurrentPassword string `json:"current_password"`
		NewPassword     string `json:"new_password"`
	}
	if !httpx.Decode(c, &input) {
		return
	}
	caller := c.MustGet("console_user").(User)
	if err := h.service.ChangePassword(c.Request.Context(), caller.ID, input.CurrentPassword, input.NewPassword); err != nil {
		httpx.Error(c, err)
		return
	}
	c.Status(204)
}

func (h *Handler) DeleteUser(c *gin.Context) {
	caller := c.MustGet("console_user").(User)
	if err := h.service.DeleteUser(c.Request.Context(), caller.ID, c.Param("id")); err != nil {
		httpx.Error(c, err)
		return
	}
	c.Status(204)
}
