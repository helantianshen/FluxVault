// 管理员持久化接口：单管理员初始化及已保存摘要读取

package auth

import "context"

// Administrator 保存唯一管理员的登录名和 bcrypt 摘要
type Administrator struct {
	Username     string `json:"username"`
	PasswordHash string `json:"password_hash"`
}

// Repository 定义持久化管理员读取与只初始化一次的写入
type Repository interface {
	FindAdministrator(context.Context) (Administrator, error)
	InitializeAdministrator(context.Context, Administrator) (Administrator, error)
	ResetAdministrator(context.Context, Administrator) (Administrator, error)
	UpdateAdministratorPassword(context.Context, string) error
	Users
}

var AllUserScopes = []string{"read", "upload", "delete", "share"}

type User struct {
	ID               string              `json:"id"`
	Username         string              `json:"username"`
	Role             string              `json:"role"`
	Scopes           []string            `json:"scopes,omitempty"`
	AllowedInstances *[]string           `json:"allowed_instances"`
	InstanceScopes   map[string][]string `json:"instance_scopes"`
	Disabled         bool                `json:"disabled"`
	PasswordHash     string              `json:"-"`
}

type UserPatch struct {
	PasswordHash        *string
	Role                *string
	Scopes              *[]string
	SetAllowedInstances bool
	AllowedInstances    *[]string
	SetInstanceScopes   bool
	InstanceScopes      map[string][]string
	Disabled            *bool
}

type Users interface {
	ListUsers(context.Context) ([]User, error)
	FindUser(context.Context, string, bool) (User, error)
	CreateUser(context.Context, User) error
	UpdateUser(context.Context, string, UserPatch) (User, error)
	DeleteUser(context.Context, string) error
}
