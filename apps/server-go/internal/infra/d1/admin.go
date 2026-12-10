// 管理员仓储：校验必要迁移，仅允许首次初始化写入摘要

package d1

import (
	"context"
	"encoding/json"
	"strings"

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

type userRow struct {
	ID                   string  `json:"id"`
	Username             string  `json:"username"`
	Role                 string  `json:"role"`
	ScopesJSON           string  `json:"scopes_json"`
	AllowedInstancesJSON *string `json:"allowed_instances_json"`
	InstanceScopesJSON   *string `json:"instance_scopes_json"`
	Disabled             int     `json:"disabled"`
	PasswordHash         string  `json:"password_hash"`
}

func decodeUserRow(r userRow) auth.User {
	scopes := append([]string(nil), auth.AllUserScopes...)
	if r.ScopesJSON != "" {
		var parsed []string
		if json.Unmarshal([]byte(r.ScopesJSON), &parsed) == nil {
			scopes = parsed
		}
	}
	var allowed *[]string
	if r.AllowedInstancesJSON != nil && *r.AllowedInstancesJSON != "" {
		var parsed []string
		if json.Unmarshal([]byte(*r.AllowedInstancesJSON), &parsed) == nil {
			allowed = &parsed
		}
	}
	var instanceScopes map[string][]string
	if r.InstanceScopesJSON != nil && *r.InstanceScopesJSON != "" {
		var parsed map[string][]string
		if json.Unmarshal([]byte(*r.InstanceScopesJSON), &parsed) == nil {
			instanceScopes = parsed
		}
	}
	return auth.User{
		ID:               r.ID,
		Username:         r.Username,
		Role:             r.Role,
		Scopes:           scopes,
		AllowedInstances: allowed,
		InstanceScopes:   instanceScopes,
		Disabled:         r.Disabled != 0,
		PasswordHash:     r.PasswordHash,
	}
}

func (r *adminRepository) ListUsers(ctx context.Context) ([]auth.User, error) {
	rows, err := query[userRow](ctx, r.executor, "SELECT id,username,role,scopes_json,allowed_instances_json,instance_scopes_json,disabled FROM console_users WHERE deleted_at IS NULL ORDER BY username,id")
	if err != nil {
		return nil, err
	}
	users := make([]auth.User, 0, len(rows))
	for _, row := range rows {
		users = append(users, decodeUserRow(row))
	}
	return users, nil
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
	rows, err := query[userRow](ctx, r.executor, "SELECT id,username,role,password_hash,scopes_json,allowed_instances_json,instance_scopes_json,disabled FROM console_users WHERE "+column+"=? AND deleted_at IS NULL", value)
	if err != nil {
		return auth.User{}, err
	}
	if len(rows) == 0 {
		return auth.User{}, fault.NotFound()
	}
	return decodeUserRow(rows[0]), nil
}

func (r *adminRepository) CreateUser(ctx context.Context, user auth.User) error {
	scopesRaw, _ := json.Marshal(user.Scopes)
	var allowedRaw any = nil
	if user.AllowedInstances != nil {
		b, _ := json.Marshal(*user.AllowedInstances)
		allowedRaw = string(b)
	}
	var instScopesRaw any = nil
	if user.InstanceScopes != nil {
		b, _ := json.Marshal(user.InstanceScopes)
		instScopesRaw = string(b)
	}
	disabledVal := 0
	if user.Disabled {
		disabledVal = 1
	}
	rows, err := query[auth.User](ctx, r.executor, "INSERT INTO console_users(id,username,role,password_hash,scopes_json,allowed_instances_json,instance_scopes_json,disabled) SELECT ?,?,?,?,?,?,?,? WHERE (SELECT count(*) FROM console_users WHERE deleted_at IS NULL) < 100 ON CONFLICT DO NOTHING RETURNING id", user.ID, user.Username, user.Role, user.PasswordHash, string(scopesRaw), allowedRaw, instScopesRaw, disabledVal)
	if err != nil {
		return err
	}
	if len(rows) == 0 {
		return fault.New("conflict", "用户名已存在或账号数量已达上限")
	}
	return nil
}

func (r *adminRepository) UpdateUser(ctx context.Context, id string, patch auth.UserPatch) (auth.User, error) {
	sets := []string{}
	args := []any{}
	if patch.PasswordHash != nil {
		sets = append(sets, "password_hash=?")
		args = append(args, *patch.PasswordHash)
	}
	if patch.Role != nil {
		sets = append(sets, "role=?")
		args = append(args, *patch.Role)
	}
	if patch.Scopes != nil {
		b, _ := json.Marshal(*patch.Scopes)
		sets = append(sets, "scopes_json=?")
		args = append(args, string(b))
	}
	if patch.SetAllowedInstances {
		sets = append(sets, "allowed_instances_json=?")
		if patch.AllowedInstances == nil {
			args = append(args, nil)
		} else {
			b, _ := json.Marshal(*patch.AllowedInstances)
			args = append(args, string(b))
		}
	}
	if patch.SetInstanceScopes {
		sets = append(sets, "instance_scopes_json=?")
		if patch.InstanceScopes == nil {
			args = append(args, nil)
		} else {
			b, _ := json.Marshal(patch.InstanceScopes)
			args = append(args, string(b))
		}
	}
	if patch.Disabled != nil {
		sets = append(sets, "disabled=?")
		if *patch.Disabled {
			args = append(args, 1)
		} else {
			args = append(args, 0)
		}
	}
	if len(sets) == 0 {
		return auth.User{}, fault.New("invalid_request", "缺少更新字段")
	}
	args = append(args, id)
	rows, err := query[userRow](ctx, r.executor, "UPDATE console_users SET "+strings.Join(sets, ",")+" WHERE id=? AND deleted_at IS NULL RETURNING id,username,role,scopes_json,allowed_instances_json,instance_scopes_json,disabled", args...)
	if err != nil {
		return auth.User{}, err
	}
	if len(rows) == 0 {
		return auth.User{}, fault.NotFound()
	}
	return decodeUserRow(rows[0]), nil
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
