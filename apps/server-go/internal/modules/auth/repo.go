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

type User struct {
	ID           string `json:"id"`
	Username     string `json:"username"`
	Role         string `json:"role"`
	PasswordHash string `json:"-"`
}

type Users interface {
	ListUsers(context.Context) ([]User, error)
	FindUser(context.Context, string, bool) (User, error)
	CreateUser(context.Context, User) error
	DeleteUser(context.Context, string) error
}
