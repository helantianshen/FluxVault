// 管理员仓储：校验必要迁移，仅允许首次初始化写入摘要

package d1

import (
	"context"

	"fluxvault/server-go/internal/fault"
	"fluxvault/server-go/internal/modules/auth"
)

type adminRepository struct{ executor }

// FindAdministrator 检查文件搜索列已迁移后读取唯一管理员
func (r *adminRepository) FindAdministrator(ctx context.Context) (auth.Administrator, error) {
	unfilled, err := query[struct{ ID string }](ctx, r.executor, "SELECT id FROM files WHERE name_search = '' LIMIT 1")
	if err != nil {
		return auth.Administrator{}, err
	}
	if len(unfilled) > 0 {
		return auth.Administrator{}, failure()
	}
	if _, err := query[struct{ ID string }](ctx, r.executor, "SELECT id FROM console_users LIMIT 0"); err != nil {
		return auth.Administrator{}, err
	}
	data, err := query[auth.Administrator](ctx, r.executor, "SELECT username,password_hash FROM administrators WHERE id=1")
	if err != nil {
		return auth.Administrator{}, err
	}
	if len(data) == 0 {
		return auth.Administrator{}, fault.NotFound()
	}
	return data[0], nil
}

// InitializeAdministrator 在竞争初始化中保留先成功的管理员，绝不覆盖已有密码
func (r *adminRepository) InitializeAdministrator(ctx context.Context, a auth.Administrator) (auth.Administrator, error) {
	_, err := query[auth.Administrator](ctx, r.executor, "INSERT INTO administrators(id,username,password_hash,created_at) VALUES(1,?,?,?) ON CONFLICT(id) DO NOTHING RETURNING username,password_hash", a.Username, a.PasswordHash, now())
	if err != nil {
		return auth.Administrator{}, err
	}
	return r.FindAdministrator(ctx)
}

// ResetAdministrator 在配对重置时覆盖唯一管理员的用户名和 bcrypt 摘要
func (r *adminRepository) ResetAdministrator(ctx context.Context, a auth.Administrator) (auth.Administrator, error) {
	rows, err := query[auth.Administrator](ctx, r.executor, "UPDATE administrators SET username=?,password_hash=? WHERE id=1 RETURNING username,password_hash", a.Username, a.PasswordHash)
	if err != nil {
		return auth.Administrator{}, err
	}
	if len(rows) > 0 {
		return rows[0], nil
	}
	return r.InitializeAdministrator(ctx, a)
}

func (r *adminRepository) ListUsers(ctx context.Context) ([]auth.User, error) {
	return query[auth.User](ctx, r.executor, "SELECT id,username,role FROM console_users WHERE deleted_at IS NULL ORDER BY username,id")
}

func (r *adminRepository) UpdateAdministratorPassword(ctx context.Context, hash string) error {
	rows, err := query[auth.Administrator](ctx, r.executor, "UPDATE administrators SET password_hash=? WHERE id=1 RETURNING username", hash)
	if err == nil && len(rows) == 0 {
		return fault.NotFound()
	}
	return err
}

func (r *adminRepository) FindUser(ctx context.Context, value string, byName bool) (auth.User, error) {
	column := "id"
	if byName {
		column = "username"
	}
	type row struct {
		auth.User
		Hash string `json:"password_hash"`
	}
	rows, err := query[row](ctx, r.executor, "SELECT id,username,role,password_hash FROM console_users WHERE "+column+"=? AND deleted_at IS NULL", value)
	if err != nil {
		return auth.User{}, err
	}
	if len(rows) == 0 {
		return auth.User{}, fault.NotFound()
	}
	user := rows[0].User
	user.PasswordHash = rows[0].Hash
	return user, nil
}

func (r *adminRepository) CreateUser(ctx context.Context, user auth.User) error {
	rows, err := query[auth.User](ctx, r.executor, "INSERT INTO console_users(id,username,role,password_hash) SELECT ?,?,?,? WHERE (SELECT count(*) FROM console_users WHERE deleted_at IS NULL) < 100 ON CONFLICT DO NOTHING RETURNING id", user.ID, user.Username, user.Role, user.PasswordHash)
	if err != nil {
		return err
	}
	if len(rows) == 0 {
		return fault.New("conflict", "用户名已存在或账号数量已达上限")
	}
	return nil
}

func (r *adminRepository) DeleteUser(ctx context.Context, id string) error {
	rows, err := query[auth.User](ctx, r.executor, "UPDATE console_users SET deleted_at=?,password_hash='' WHERE id=? AND deleted_at IS NULL RETURNING id", now(), id)
	if err != nil {
		return err
	}
	if len(rows) == 0 {
		return fault.NotFound()
	}
	return nil
}
