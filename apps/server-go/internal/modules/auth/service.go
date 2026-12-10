// 管理员认证服务：密码验证、登录限流及 JWT 签验

// Package auth 管理管理员登录、密码验证与 JWT 认证
package auth

import (
	"context"
	"crypto/subtle"
	"errors"
	"strings"
	"sync"
	"time"
	"unicode"

	"fluxvault/server-go/internal/fault"
	"github.com/golang-jwt/jwt/v5"
	"golang.org/x/crypto/bcrypt"
)

// Service 保存管理员认证材料和进程内登录尝试窗口
type Service struct {
	username    string
	hash        []byte
	initialized bool
	nodeKey     string
	allowAnyKey bool
	secret      []byte
	ttl         time.Duration
	repo        Repository
	users       Users
	mu          sync.Mutex
	attempts    int
	window      time.Time
}

// NewService 使用 bcrypt 成本 12 生成管理员密码哈希，并保存 JWT 签名材料和有效期
func NewService(username, password, secret string, ttl time.Duration) (*Service, error) {
	// bcrypt 成本参数 12 对应指数工作因子，由库管理盐和比较过程
	hash, err := bcrypt.GenerateFromPassword([]byte(password), 12)
	if err != nil {
		return nil, err
	}
	return &Service{
		username:    username,
		hash:        hash,
		initialized: true,
		secret:      []byte(secret),
		ttl:         ttl,
		users:       &memoryUsers{values: make(map[string]User)},
	}, nil
}

// NewServiceWithHash 复用持久化摘要，不在重启时重新生成或覆盖密码
func NewServiceWithHash(username, hash, secret string, ttl time.Duration, repo Repository) (*Service, error) {
	if _, err := bcrypt.Cost([]byte(hash)); err != nil {
		return nil, ErrCredentials
	}
	return &Service{
		username:    username,
		hash:        []byte(hash),
		initialized: true,
		secret:      []byte(secret),
		ttl:         ttl,
		repo:        repo,
		users:       repo,
	}, nil
}

// NewUninitializedService 在尚无管理员记录时启动服务，等待面板通过节点 API Key 完成首次创建
func NewUninitializedService(secret string, ttl time.Duration, repo Repository, nodeKey string) *Service {
	return &Service{
		initialized: false,
		nodeKey:     nodeKey,
		secret:      []byte(secret),
		ttl:         ttl,
		repo:        repo,
		users:       repo,
	}
}

// ConfigurePairing 设置节点配对密钥及 mock 空密钥回退行为
func (s *Service) ConfigurePairing(nodeKey string, allowAnyKey bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.nodeKey = nodeKey
	s.allowAnyKey = allowAnyKey
}

func (s *Service) checkRateLimitLocked(now time.Time) bool {
	if now.Sub(s.window) >= time.Minute {
		s.window = now
		s.attempts = 0
	}
	s.attempts++
	return s.attempts > 10
}

func (s *Service) verifyNodeKeyLocked(apiKey string) error {
	if s.nodeKey == "" {
		if s.allowAnyKey && strings.TrimSpace(apiKey) != "" {
			return nil
		}
		return ErrNodeKeyDisabled
	}
	if subtle.ConstantTimeCompare([]byte(apiKey), []byte(s.nodeKey)) != 1 {
		return ErrNodeKeyInvalid
	}
	return nil
}

func (s *Service) signToken(username, id string, now time.Time) (string, time.Time, error) {
	expiry := now.Add(s.ttl)
	claims := jwt.RegisteredClaims{
		Issuer:    "fluxvault-admin",
		Subject:   username,
		ID:        id,
		Audience:  jwt.ClaimStrings{"fluxvault-console"},
		ExpiresAt: jwt.NewNumericDate(expiry),
		IssuedAt:  jwt.NewNumericDate(now),
	}
	token, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString(s.secret)
	return token, expiry, err
}

// PairStatus 校验节点 API Key 并返回当前节点是否已创建管理员账号
func (s *Service) PairStatus(_ context.Context, apiKey string) (bool, string, error) {
	s.mu.Lock()
	now := time.Now().UTC()
	if s.checkRateLimitLocked(now) {
		s.mu.Unlock()
		return false, "", ErrLoginRateLimit
	}
	if err := s.verifyNodeKeyLocked(apiKey); err != nil {
		s.mu.Unlock()
		return false, "", err
	}
	initialized := s.initialized
	username := s.username
	s.mu.Unlock()
	if !initialized {
		return false, "", nil
	}
	return true, username, nil
}

// PairSync 使用节点 API Key 初始化管理员账号，或在确认重置时同步新的用户名与密码
func (s *Service) PairSync(ctx context.Context, apiKey, username, password string, reset bool) (string, time.Time, error) {
	username = strings.TrimSpace(username)
	if username == "" || len(username) > 120 || strings.ContainsFunc(username, unicode.IsControl) ||
		len(password) < 8 || len(password) > 72 {
		return "", time.Time{}, ErrLoginInput
	}
	s.mu.Lock()
	now := time.Now().UTC()
	if s.checkRateLimitLocked(now) {
		s.mu.Unlock()
		return "", time.Time{}, ErrLoginRateLimit
	}
	if err := s.verifyNodeKeyLocked(apiKey); err != nil {
		s.mu.Unlock()
		return "", time.Time{}, err
	}
	initialized := s.initialized
	repo := s.repo
	s.mu.Unlock()

	if initialized && !reset {
		return "", time.Time{}, ErrAlreadyInitialized
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(password), 12)
	if err != nil {
		return "", time.Time{}, err
	}
	if repo != nil {
		admin := Administrator{Username: username, PasswordHash: string(hash)}
		if initialized {
			admin, err = repo.ResetAdministrator(ctx, admin)
		} else {
			admin, err = repo.InitializeAdministrator(ctx, admin)
		}
		if err != nil {
			return "", time.Time{}, err
		}
		username = admin.Username
		hash = []byte(admin.PasswordHash)
	}

	s.mu.Lock()
	s.username = username
	s.hash = hash
	s.initialized = true
	s.mu.Unlock()

	return s.signToken(username, "", now)
}

// Login 按一分钟窗口限制尝试次数，验证密码后签发含过期时间的管理员 JWT
func (s *Service) Login(ctx context.Context, username, password string) (string, time.Time, error) {
	// 登录尝试计数只在锁内更新，耗时密码验证不占用该锁
	s.mu.Lock()
	now := time.Now().UTC()
	blocked := s.checkRateLimitLocked(now)
	initialized := s.initialized
	rootUsername := s.username
	rootHash := append([]byte(nil), s.hash...)
	s.mu.Unlock()
	if blocked {
		return "", time.Time{}, ErrLoginRateLimit
	}
	if !initialized {
		return "", time.Time{}, ErrNotInitialized
	}
	hash := rootHash
	known := username == rootUsername
	var id string
	if !known {
		user, err := s.users.FindUser(ctx, username, true)
		if err == nil {
			if user.Disabled {
				return "", time.Time{}, fault.New("forbidden", "该账号已被禁用，请联系管理员")
			}
			id, hash, known = user.ID, []byte(user.PasswordHash), true
		} else if !errors.Is(err, fault.ErrNotFound) {
			return "", time.Time{}, err
		}
	}
	if bcrypt.CompareHashAndPassword(hash, []byte(password)) != nil || !known {
		return "", time.Time{}, ErrCredentials
	}
	return s.signToken(username, id, now)
}

// Verify 仅接受 HS256 和指定签发者、受众、管理员主题及有效过期时间
func (s *Service) Verify(ctx context.Context, raw string) (User, error) {
	claims := &jwt.RegisteredClaims{}
	token, err := jwt.ParseWithClaims(
		raw,
		claims,
		func(_ *jwt.Token) (any, error) {
			return s.secret, nil
		},
		jwt.WithValidMethods([]string{"HS256"}),
		jwt.WithIssuer("fluxvault-admin"),
		jwt.WithAudience("fluxvault-console"),
		jwt.WithExpirationRequired(),
	)
	if err != nil || !token.Valid {
		return User{}, ErrAdminSession
	}
	s.mu.Lock()
	initialized := s.initialized
	rootUsername := s.username
	s.mu.Unlock()
	if !initialized {
		return User{}, ErrAdminSession
	}
	if claims.ID == "" && claims.Subject == rootUsername {
		return User{ID: "root", Username: rootUsername, Role: "admin", Scopes: append([]string(nil), AllUserScopes...)}, nil
	}
	if claims.ID == "" {
		return User{}, ErrAdminSession
	}
	user, err := s.users.FindUser(ctx, claims.ID, false)
	if errors.Is(err, fault.ErrNotFound) || (err == nil && (user.Username != claims.Subject || user.Disabled)) {
		return User{}, ErrAdminSession
	}
	return user, err
}
