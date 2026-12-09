package storage

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"io"
	"strings"
)

const encPrefix = "enc1:"

func deriveKey(secret string) []byte {
	sum := sha256.Sum256([]byte(secret))
	return sum[:]
}

// EncryptCredentials 使用由进程密钥派生的 AES-256-GCM 密钥加密实例凭据 JSON
func EncryptCredentials(secret string, plaintext []byte) (string, error) {
	if secret == "" {
		return "", errors.New("缺少凭据加密密钥")
	}
	block, err := aes.NewCipher(deriveKey(secret))
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return "", err
	}
	sealed := gcm.Seal(nonce, nonce, plaintext, nil)
	return encPrefix + base64.RawURLEncoding.EncodeToString(sealed), nil
}

// DecryptCredentials 解密存储实例中的加密凭据 JSON
func DecryptCredentials(secret, encoded string) ([]byte, error) {
	if secret == "" || !strings.HasPrefix(encoded, encPrefix) {
		return nil, errors.New("无效的加密凭据")
	}
	raw, err := base64.RawURLEncoding.DecodeString(strings.TrimPrefix(encoded, encPrefix))
	if err != nil {
		return nil, err
	}
	block, err := aes.NewCipher(deriveKey(secret))
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	if len(raw) < gcm.NonceSize() {
		return nil, errors.New("加密凭据已损坏")
	}
	nonce, ciphertext := raw[:gcm.NonceSize()], raw[gcm.NonceSize():]
	return gcm.Open(nil, nonce, ciphertext, nil)
}
