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
	errUserInput     = fault.New("invalid_request", "请输入有效用户名、角色和 12 至 72 字节的密码")
	errProtectedUser = fault.New("conflict", "不能删除受保护账号或当前登录的账号")
)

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
	return append([]User{{ID: "root", Username: rootName, Role: "admin"}}, users...), nil
}

func (s *Service) CreateUser(ctx context.Context, username, password, role string) (User, error) {
	username = strings.TrimSpace(username)
	if username == "" || len(username) > 120 || strings.ContainsFunc(username, unicode.IsControl) ||
		len(password) < 12 || len(password) > 72 || (role != "admin" && role != "member") {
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
	user := User{ID: uuid.NewString(), Username: username, Role: role, PasswordHash: string(hash)}
	return user, s.users.CreateUser(ctx, user)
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

func (m *memoryUsers) DeleteUser(_ context.Context, id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, ok := m.values[id]; !ok {
		return fault.NotFound()
	}
	delete(m.values, id)
	return nil
}
