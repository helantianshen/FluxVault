// 存储适配入口：分发真实 SDK 操作并隔离凭据和远端错误

package providers

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"time"

	"fluxvault/server-go/internal/modules/file"
	"fluxvault/server-go/internal/modules/storage"
)

// Store 按实例配置分派 SDK 操作，并隐藏远端凭据和错误详情
type Store struct {
	secrets  SecretResolver
	decrypt  func(string) ([]byte, error)
	http     *http.Client
	maxBytes int64
}

var _ file.ObjectStore = (*Store)(nil)

// New creates the client for provider requests and disables automatic redirects.
func New(secrets SecretResolver, maxBytes int64, transferTimeout time.Duration) *Store {
	return NewWithDecrypt(secrets, nil, maxBytes, transferTimeout)
}

// NewWithDecrypt 构造同时支持环境 Secret 与内联加密凭据解密的对象存储客户端
func NewWithDecrypt(secrets SecretResolver, decrypt func(string) ([]byte, error), maxBytes int64, transferTimeout time.Duration) *Store {
	c := http.Client{Timeout: transferTimeout}
	c.CheckRedirect = func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	}
	return &Store{secrets: secrets, decrypt: decrypt, http: &c, maxBytes: maxBytes}
}

// storageError 返回不包含远端 URL、签名或凭据的统一存储错误
func storageError() error {
	return ErrStorageFailure
}

// Upload 校验实例和对象标识，有界暂存后上传并返回带目标绑定的版本化定位符
func (s *Store) Upload(ctx context.Context, i storage.Instance, id string, body io.Reader) (storage.Locator, int64, error) {
	if !objectIDPattern.MatchString(id) {
		return storage.Locator{}, 0, storageError()
	}
	b, err := s.resolve(i)
	if err != nil {
		return storage.Locator{}, 0, storageError()
	}
	f, size, cleanup, err := spool(ctx, body, b.maxBytes)
	if err != nil {
		return storage.Locator{}, 0, err
	}
	defer cleanup()
	key, err := b.adapter.upload(ctx, id, f, size)
	if err != nil || key == "" {
		return storage.Locator{}, 0, storageError()
	}
	// 定位信息只绑定目标身份，不保存凭据或临时下载链接
	raw, _ := json.Marshal(remoteLocator{
		Version:  1,
		Provider: i.Provider,
		Instance: i.ID,
		Target:   b.target,
		Key:      key,
	})
	return storage.Locator{
		ObjectKey: string(raw),
	}, size, nil
}

// locate 校验定位符版本、实例、Provider 和目标绑定后返回远端定位信息
func (s *Store) locate(i storage.Instance, l storage.Locator) (binding, remoteLocator, error) {
	b, err := s.resolve(i)
	if err != nil {
		return binding{}, remoteLocator{}, storageError()
	}
	var r remoteLocator
	if decodeConfig(l.ObjectKey, &r) != nil || r.Instance != i.ID || r.Provider != i.Provider || r.Target != b.target {
		return binding{}, remoteLocator{}, storageError()
	}
	if r.Version == 1 && r.Key != "" {
		return b, r, nil
	}
	if r.Version == 2 && len(r.Parts) > 0 {
		return b, r, nil
	}
	return binding{}, remoteLocator{}, storageError()
}

type multiPartReader struct {
	ctx     context.Context
	adapter adapter
	parts   []PartRef
	idx     int
	cur     io.ReadCloser
}

func (m *multiPartReader) Read(p []byte) (int, error) {
	for {
		if m.cur == nil {
			if m.idx >= len(m.parts) {
				return 0, io.EOF
			}
			rc, err := m.adapter.download(m.ctx, m.parts[m.idx].Key)
			if err != nil || rc == nil {
				return 0, storageError()
			}
			m.cur = rc
		}
		n, err := m.cur.Read(p)
		if err == io.EOF {
			_ = m.cur.Close()
			m.cur = nil
			m.idx++
			if n > 0 {
				return n, nil
			}
			continue
		}
		if err != nil {
			_ = m.cur.Close()
			m.cur = nil
			return n, storageError()
		}
		return n, nil
	}
}

func (m *multiPartReader) Close() error {
	if m.cur != nil {
		err := m.cur.Close()
		m.cur = nil
		return err
	}
	return nil
}

// UploadPart 上传单个分片，返回远端对象 key 与字节大小
func (s *Store) UploadPart(ctx context.Context, i storage.Instance, partID string, body io.Reader) (string, int64, error) {
	if !objectIDPattern.MatchString(partID) {
		return "", 0, storageError()
	}
	b, err := s.resolve(i)
	if err != nil {
		return "", 0, storageError()
	}
	f, size, cleanup, err := spool(ctx, body, 0)
	if err != nil {
		return "", 0, err
	}
	defer cleanup()
	key, err := b.adapter.upload(ctx, partID, f, size)
	if err != nil || key == "" {
		return "", 0, storageError()
	}
	return key, size, nil
}

// BuildMultiPartLocator 构造 v2 多分片定位符
func (s *Store) BuildMultiPartLocator(i storage.Instance, keys []string, sizes []int64) (storage.Locator, error) {
	b, err := s.resolve(i)
	if err != nil || len(keys) == 0 || len(keys) != len(sizes) {
		return storage.Locator{}, storageError()
	}
	parts := make([]PartRef, len(keys))
	for idx := range keys {
		parts[idx] = PartRef{Key: keys[idx], Size: sizes[idx]}
	}
	raw, _ := json.Marshal(remoteLocator{
		Version:  2,
		Provider: i.Provider,
		Instance: i.ID,
		Target:   b.target,
		Parts:    parts,
	})
	return storage.Locator{ObjectKey: string(raw)}, nil
}

// DeleteRawKeys 取消分片上传时清理已上传的远端分片
func (s *Store) DeleteRawKeys(ctx context.Context, i storage.Instance, keys []string) {
	if i.MetadataOnlyDelete() {
		return
	}
	b, err := s.resolve(i)
	if err != nil {
		return
	}
	for _, key := range keys {
		_ = b.adapter.delete(ctx, key)
	}
}

// Download 校验定位绑定后获取响应流，支持单文件与多分片流式拼接
func (s *Store) Download(ctx context.Context, i storage.Instance, l storage.Locator) (io.ReadCloser, error) {
	b, r, err := s.locate(i, l)
	if err != nil {
		return nil, err
	}
	if r.Version == 1 {
		body, err := b.adapter.download(ctx, r.Key)
		if err != nil || body == nil {
			return nil, storageError()
		}
		return &safeBody{ReadCloser: body}, nil
	}
	return &multiPartReader{ctx: ctx, adapter: b.adapter, parts: r.Parts}, nil
}

// Delete Telegram 直接成功，其他 Provider 校验绑定后执行远端删除
func (s *Store) Delete(ctx context.Context, i storage.Instance, l storage.Locator) error {
	if i.MetadataOnlyDelete() {
		return nil
	}
	b, r, err := s.locate(i, l)
	if err != nil {
		return err
	}
	if r.Version == 1 {
		if b.adapter.delete(ctx, r.Key) != nil {
			return storageError()
		}
		return nil
	}
	for _, part := range r.Parts {
		if b.adapter.delete(ctx, part.Key) != nil {
			return storageError()
		}
	}
	return nil
}
