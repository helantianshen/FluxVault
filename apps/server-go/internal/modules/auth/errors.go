// 模块错误定义：集中保存稳定错误类别和安全说明

package auth

import "fluxvault/server-go/internal/fault"

var (
	// ErrLoginRateLimit 表示登录尝试过多，请一分钟后重试
	ErrLoginRateLimit = fault.New("rate_limited", "登录尝试过多，请一分钟后重试")
	// ErrCredentials 表示用户名或密码错误
	ErrCredentials = fault.New("unauthorized", "用户名或密码错误")
	// ErrAdminSession 表示管理员登录已失效
	ErrAdminSession = fault.New("unauthorized", "管理员登录已失效")
)

// ErrLoginInput 表示登录字段长度不符合协议要求
var ErrLoginInput = fault.New("invalid_request", "用户名或密码长度无效")

// ErrNodeKeyDisabled 表示节点未配置 API 连接密钥
var ErrNodeKeyDisabled = fault.New("forbidden", "该节点未配置 API Key（node_key / FLUXVAULT_NODE_KEY），无法通过密钥配对")

// ErrNodeKeyInvalid 表示节点 API Key 不匹配
var ErrNodeKeyInvalid = fault.New("unauthorized", "节点 API Key 无效")

// ErrNotInitialized 表示节点尚未创建管理员账号
var ErrNotInitialized = fault.New("conflict", "该节点尚未初始化管理员账号，请先连接 API Key 并创建账号密码")

// ErrAlreadyInitialized 表示节点已创建管理员账号，需要明确确认重置才能覆盖
var ErrAlreadyInitialized = fault.New("already_initialized", "该 API 节点已创建管理员账号，是否重置为当前面板的用户名和密码？")
