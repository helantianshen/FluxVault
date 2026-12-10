package auth

import (
	"context"
	"sort"
	"strings"
	"sync"
	"unicode"

	"fluxvault/server-go/internal/fault"

	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"
)

var (
	errUserExists    = fault.New("conflict", "该用户名已存在")
	errUserLimit     = fault.New("conflict", "账号数量已达上限")
	errUserInput     = fault.New("invalid_request", "请输入有效用户名、角色和 8 至 72 字节的密码")
	errProtectedUser = fault.New("conflict", "不能删除受保护账号或当前登录的账号")
)

func normalizeUserScopes(scopes []string) ([]string, bool) {
	if len(scopes) == 0 {
		return nil, true
	}
	seen := map[string]bool{}
	out := make([]string, 0, len(scopes))
	for _, sc := range scopes {
		switch sc {
		case "read", "upload", "delete", "share":
			if !seen[sc] {
				seen[sc] = true
				out = append(out, sc)
			}
		default:
			return nil, false
		}
	}
	return out, true
}

func (s *Service) ListUsers(ctx context.Context) ([]User, error) {
	s.mu.Lock()
	rootName := s.username
	initialized := s.initialized
	s.mu.Unlock()
	users, err := s.users.ListUsers(ctx)
	if err != nil {
		return nil, err
	}
	if !initialized {
		return users, nil
	}
	return append([]User{{ID: "root", Username: rootName, Role: "admin", Scopes: append([]string(nil), AllUserScopes...)}}, users...), nil
}

func normalizeInstanceScopes(raw map[string][]string) (map[string][]string, bool) {
	if raw == nil {
		return nil, true
	}
	out := make(map[string][]string, len(raw))
	for instID, sc := range raw {
		if strings.TrimSpace(instID) == "" {
			return nil, false
		}
		norm, ok := normalizeUserScopes(sc)
		if !ok {
			return nil, false
		}
		if norm == nil {
			norm = []string{}
		}
		out[instID] = norm
	}
	return out, true
}

func (s *Service) CreateUser(ctx context.Context, username, password, role string, scopes []string, allowedInstances *[]string, instanceScopes map[string][]string, disabled bool) (User, error) {
	username = strings.TrimSpace(username)
	if username == "" || len(username) > 120 || strings.ContainsFunc(username, unicode.IsControl) ||
		len(password) < 8 || len(password) > 72 || (role != "admin" && role != "member") {
		return User{}, errUserInput
	}
	normScopes, ok := normalizeUserScopes(scopes)
	if !ok {
		return User{}, errUserInput
	}
	if scopes == nil {
		normScopes = append([]string(nil), AllUserScopes...)
	}
	normInstScopes, ok := normalizeInstanceScopes(instanceScopes)
	if !ok {
		return User{}, errUserInput
	}
	s.mu.Lock()
	rootName := s.username
	s.mu.Unlock()
	if username == rootName {
		return User{}, errUserExists
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(password), 12)
	if err != nil {
		return User{}, err
	}
	user := User{
		ID:               uuid.NewString(),
		Username:         username,
		Role:             role,
		Scopes:           normScopes,
		AllowedInstances: allowedInstances,
		InstanceScopes:   normInstScopes,
		Disabled:         disabled,
		PasswordHash:     string(hash),
	}
	return user, s.users.CreateUser(ctx, user)
}

func (s *Service) UpdateUser(ctx context.Context, caller, id string, password *string, role *string, scopes *[]string, setAllowed bool, allowed *[]string, setInstanceScopes bool, instanceScopes map[string][]string, disabled *bool) (User, error) {
	if id == "root" {
		if role != nil || scopes != nil || setAllowed || setInstanceScopes || disabled != nil {
			return User{}, fault.New("conflict", "初始管理员账号仅支持修改密码")
		}
		if password == nil || len(*password) < 8 || len(*password) > 72 {
			return User{}, errUserInput
		}
		hash, err := bcrypt.GenerateFromPassword([]byte(*password), 12)
		if err != nil {
			return User{}, err
		}
		s.mu.Lock()
		rootName := s.username
		repo := s.repo
		s.mu.Unlock()
		if repo != nil {
			if err := repo.UpdateAdministratorPassword(ctx, string(hash)); err != nil {
				return User{}, err
			}
		}
		s.mu.Lock()
		s.hash = hash
		s.mu.Unlock()
		return User{ID: "root", Username: rootName, Role: "admin", Scopes: append([]string(nil), AllUserScopes...)}, nil
	}
	if caller == id && ((disabled != nil && *disabled) || (role != nil && *role == "member")) {
		return User{}, fault.New("conflict", "不能禁用或降级当前登录的账号")
	}
	var patch UserPatch
	if password != nil {
		if len(*password) < 8 || len(*password) > 72 {
			return User{}, errUserInput
		}
		hash, err := bcrypt.GenerateFromPassword([]byte(*password), 12)
		if err != nil {
			return User{}, err
		}
		h := string(hash)
		patch.PasswordHash = &h
	}
	if role != nil {
		if *role != "admin" && *role != "member" {
			return User{}, errUserInput
		}
		patch.Role = role
	}
	if scopes != nil {
		norm, ok := normalizeUserScopes(*scopes)
		if !ok {
			return User{}, errUserInput
		}
		patch.Scopes = &norm
	}
	if setAllowed {
		patch.SetAllowedInstances = true
		patch.AllowedInstances = allowed
	}
	if setInstanceScopes {
		normInstScopes, ok := normalizeInstanceScopes(instanceScopes)
		if !ok {
			return User{}, errUserInput
		}
		patch.SetInstanceScopes = true
		patch.InstanceScopes = normInstScopes
	}
	if disabled != nil {
		patch.Disabled = disabled
	}
	return s.users.UpdateUser(ctx, id, patch)
}

func (s *Service) ChangePassword(ctx context.Context, caller, currentPassword, newPassword string) error {
	if len(newPassword) < 8 || len(newPassword) > 72 {
		return errUserInput
	}
	if caller == "root" {
		s.mu.Lock()
		currentHash := append([]byte(nil), s.hash...)
		repo := s.repo
		s.mu.Unlock()
		if bcrypt.CompareHashAndPassword(currentHash, []byte(currentPassword)) != nil {
			return ErrCredentials
		}
		hash, err := bcrypt.GenerateFromPassword([]byte(newPassword), 12)
		if err != nil {
			return err
		}
		if repo != nil {
			if err := repo.UpdateAdministratorPassword(ctx, string(hash)); err != nil {
				return err
			}
		}
		s.mu.Lock()
		s.hash = hash
		s.mu.Unlock()
		return nil
	}
	user, err := s.users.FindUser(ctx, caller, false)
	if err != nil {
		return err
	}
	if bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(currentPassword)) != nil {
		return ErrCredentials
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(newPassword), 12)
	if err != nil {
		return err
	}
	h := string(hash)
	_, err = s.users.UpdateUser(ctx, caller, UserPatch{PasswordHash: &h})
	return err
}

func (s *Service) DeleteUser(ctx context.Context, caller, id string) error {
	if id == "root" || caller == id {
		return errProtectedUser
	}
	return s.users.DeleteUser(ctx, id)
}

type memoryUsers struct {
	mu     sync.Mutex
	values map[string]User
}

func (m *memoryUsers) ListUsers(context.Context) ([]User, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	result := make([]User, 0, len(m.values))
	for _, user := range m.values {
		result = append(result, user)
	}
	sort.Slice(result, func(i, j int) bool { return result[i].Username < result[j].Username })
	return result, nil
}

func (m *memoryUsers) FindUser(_ context.Context, value string, byName bool) (User, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if !byName {
		if user, ok := m.values[value]; ok {
			return user, nil
		}
	} else {
		for _, user := range m.values {
			if user.Username == value {
				return user, nil
			}
		}
	}
	return User{}, fault.NotFound()
}

func (m *memoryUsers) CreateUser(_ context.Context, user User) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, existing := range m.values {
		if existing.Username == user.Username {
			return errUserExists
		}
	}
	if len(m.values) >= 100 {
		return errUserLimit
	}
	m.values[user.ID] = user
	return nil
}

func (m *memoryUsers) UpdateUser(_ context.Context, id string, patch UserPatch) (User, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	user, ok := m.values[id]
	if !ok {
		return User{}, fault.NotFound()
	}
	if patch.PasswordHash != nil {
		user.PasswordHash = *patch.PasswordHash
	}
	if patch.Role != nil {
		user.Role = *patch.Role
	}
	if patch.Scopes != nil {
		user.Scopes = *patch.Scopes
	}
	if patch.SetAllowedInstances {
		user.AllowedInstances = patch.AllowedInstances
	}
	if patch.SetInstanceScopes {
		user.InstanceScopes = patch.InstanceScopes
	}
	if patch.Disabled != nil {
		user.Disabled = *patch.Disabled
	}
	m.values[id] = user
	return user, nil
}

func (m *memoryUsers) DeleteUser(_ context.Context, id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, ok := m.values[id]; !ok {
		return fault.NotFound()
	}
	delete(m.values, id)
	return nil
}
