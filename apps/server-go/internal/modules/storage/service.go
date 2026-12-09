// 实例服务：管理配置与实例生命周期

package storage

import (
	"context"
	"encoding/json"
	"strings"
	"time"

	"fluxvault/server-go/internal/fault"

	"github.com/google/uuid"
)

// Service 管理存储实例配置和生命周期
type Service struct {
	instanceRepo  Repository
	secretKey     string
	hasEnvSecret  func(string) bool
	validateCreds func(string, []byte) error
}

// NewService 注入存储实例仓储
func NewService(repo Repository) *Service { return &Service{instanceRepo: repo} }

// ConfigureCredentials 注入内联凭据加密密钥、环境 Secret 检查与格式校验回调
func (s *Service) ConfigureCredentials(secretKey string, hasEnvSecret func(string) bool, validateCreds func(string, []byte) error) {
	s.secretKey = secretKey
	s.hasEnvSecret = hasEnvSecret
	s.validateCreds = validateCreds
}

// IsConfigured 判断实例是否已有加密凭据或对应的环境变量 Secret
func (s *Service) IsConfigured(i Instance) bool {
	if i.CredentialsEnc != "" {
		return true
	}
	if s.hasEnvSecret != nil {
		return s.hasEnvSecret(i.SecretRef)
	}
	return false
}

// CreateInput 承载实例创建所需配置，可选内联凭据（仅写入加密保存）
type CreateInput struct {
	Name, Provider, SecretRef string
	PrivateSupported          bool
	Credentials               map[string]any
}

func (s *Service) encodeCredentials(provider string, creds map[string]any) (string, error) {
	raw, err := json.Marshal(creds)
	if err != nil {
		return "", fault.New("invalid_request", "存储凭据格式无效")
	}
	if s.validateCreds != nil {
		if err := s.validateCreds(provider, raw); err != nil {
			return "", fault.New("invalid_request", "存储凭据缺少必填字段或格式无效")
		}
	}
	return EncryptCredentials(s.secretKey, raw)
}

// Create 生成实例标识并校验配置，持久化后返回实例元数据
func (s *Service) Create(ctx context.Context, cmd CreateInput) (Instance, error) {
	id := uuid.NewString()
	secretRef := strings.TrimSpace(cmd.SecretRef)
	var credentialsEnc string
	if len(cmd.Credentials) > 0 {
		if secretRef == "" {
			secretRef = "INST_" + strings.ToUpper(strings.ReplaceAll(id, "-", ""))[:12]
		}
		var err error
		credentialsEnc, err = s.encodeCredentials(cmd.Provider, cmd.Credentials)
		if err != nil {
			return Instance{}, err
		}
	}
	i := Instance{
		ID:               id,
		Name:             strings.TrimSpace(cmd.Name),
		Provider:         cmd.Provider,
		SecretRef:        secretRef,
		CredentialsEnc:   credentialsEnc,
		PrivateSupported: cmd.PrivateSupported,
		Enabled:          true,
		CreatedAt:        time.Now().UTC(),
	}
	if err := i.Validate(); err != nil {
		return i, err
	}
	return i, s.instanceRepo.CreateInstance(ctx, i)
}

// Update 校验非空更新和名称长度，再更新实例的名称、启用状态或内联凭据
func (s *Service) Update(ctx context.Context, id string, name *string, enabled *bool, credentials map[string]any) (Instance, error) {
	if name == nil && enabled == nil && len(credentials) == 0 {
		return Instance{}, ErrEmptyUpdate
	}
	if name != nil {
		*name = strings.TrimSpace(*name)
		if *name == "" || len(*name) > 120 {
			return Instance{}, ErrInstanceName
		}
	}
	var credentialsEnc *string
	if len(credentials) > 0 {
		existing, err := s.instanceRepo.FindInstance(ctx, id)
		if err != nil {
			return Instance{}, err
		}
		enc, err := s.encodeCredentials(existing.Provider, credentials)
		if err != nil {
			return Instance{}, err
		}
		credentialsEnc = &enc
	}
	return s.instanceRepo.UpdateInstance(ctx, id, name, enabled, credentialsEnc)
}

// List 返回管理员可管理的全部存储实例
func (s *Service) List(ctx context.Context) ([]Instance, error) {
	return s.instanceRepo.ListInstances(ctx)
}

// Delete 删除未被文件引用的实例，引用约束由仓储原子检查
func (s *Service) Delete(ctx context.Context, id string) error {
	return s.instanceRepo.RemoveInstance(ctx, id)
}

// Get 返回内部文件流程所需实例配置，不公开 Secret 的实际值
func (s *Service) Get(ctx context.Context, id string) (Instance, error) {
	return s.instanceRepo.FindInstance(ctx, id)
}

// ForUpload 检查实例存在性、启用状态及上传可见性能力
func (s *Service) ForUpload(ctx context.Context, id, visibility string) (Instance, error) {
	instance, err := s.instanceRepo.FindInstance(ctx, id)
	if err != nil {
		return instance, err
	}
	return instance, instance.Accept(visibility)
}
