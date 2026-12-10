// 持久化组装：元数据、管理员初始化与真实对象适配器

package app

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"regexp"
	"strings"
	"time"

	"fluxvault/server-go/internal/config"
	"fluxvault/server-go/internal/fault"
	"fluxvault/server-go/internal/infra/d1"
	"fluxvault/server-go/internal/infra/providers"
	"fluxvault/server-go/internal/middleware"
	"fluxvault/server-go/internal/modules/auth"
	"fluxvault/server-go/internal/modules/file"
	"fluxvault/server-go/internal/modules/identity"
	"fluxvault/server-go/internal/modules/storage"
	"fluxvault/server-go/internal/server"

	"golang.org/x/crypto/bcrypt"
)

// ManageAdministrator operates on the bootstrap account in the configured database.
func ManageAdministrator(c config.Config, password io.Reader, listKeys bool) error {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	var repo auth.Repository
	var keys identity.Repository
	var err error
	if c.Mode == "sqlite" {
		var closeDB func() error
		_, _, keys, repo, closeDB, err = d1.NewSQLiteRepositories(ctx, c.SQLitePath)
		if err == nil {
			defer closeDB()
		}
	} else if c.Mode == "d1" {
		_, _, keys, repo, err = d1.NewRepositories(c.D1AccountID, c.D1DatabaseID, c.D1APIToken)
	} else {
		return errors.New("管理员管理仅支持持久化模式")
	}
	if err != nil {
		return err
	}
	if listKeys {
		items, err := keys.ListKeys(ctx)
		if err != nil {
			return err
		}
		for _, key := range items {
			line, err := json.Marshal(struct {
				ID, Name, Prefix, Status string
				Scopes                   []string
				ExpiresAt                *time.Time
			}{key.ID, key.Name, key.Prefix, key.Status, key.Scopes, key.ExpiresAt})
			if err != nil {
				return err
			}
			fmt.Println(string(line))
		}
		return nil
	}
	if password == nil {
		a, err := repo.FindAdministrator(ctx)
		if err != nil {
			return err
		}
		fmt.Println(a.Username)
		return nil
	}
	raw, err := io.ReadAll(io.LimitReader(password, 73))
	if err != nil || len(raw) < 12 || len(raw) > 72 {
		return errors.New("管理员密码需要 12 到 72 字节")
	}
	hash, err := bcrypt.GenerateFromPassword(raw, 12)
	if err != nil {
		return err
	}
	return repo.UpdateAdministratorPassword(ctx, string(hash))
}

// Persistent migrates SQLite locally and connects to an already migrated D1 database.
func Persistent(c config.Config) (routes server.Routes, cleanup func() error, err error) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	var files file.Repository
	var instances storage.Repository
	var keys identity.Repository
	var administrators auth.Repository
	closeDB := func() error { return nil }
	if c.Mode == "sqlite" {
		files, instances, keys, administrators, closeDB, err = d1.NewSQLiteRepositories(ctx, c.SQLitePath)
	} else {
		files, instances, keys, administrators, err = d1.NewRepositories(c.D1AccountID, c.D1DatabaseID, c.D1APIToken)
	}
	if err != nil {
		return server.Routes{}, nil, err
	}
	defer func() {
		if err != nil {
			_ = closeDB()
		}
	}()
	var admin *auth.Service
	a, err := administrators.FindAdministrator(ctx)
	if errors.Is(err, fault.ErrNotFound) {
		if len(c.AdminPassword) >= 12 && len(c.AdminPassword) <= 72 {
			hash, e := bcrypt.GenerateFromPassword([]byte(c.AdminPassword), 12)
			if e != nil {
				return server.Routes{}, nil, e
			}
			a, err = administrators.InitializeAdministrator(ctx, auth.Administrator{Username: c.AdminUsername, PasswordHash: string(hash)})
			if err != nil {
				return server.Routes{}, nil, err
			}
			admin, err = auth.NewServiceWithHash(a.Username, a.PasswordHash, c.JWTSecret, c.JWTTTL, administrators)
		} else if c.NodeKey != "" {
			admin = auth.NewUninitializedService(c.JWTSecret, c.JWTTTL, administrators, c.NodeKey)
			err = nil
		} else {
			return server.Routes{}, nil, errors.New("数据库尚无管理员，请填写初始化密码或节点 API Key")
		}
	} else if err == nil {
		admin, err = auth.NewServiceWithHash(a.Username, a.PasswordHash, c.JWTSecret, c.JWTTTL, administrators)
	}
	if err != nil {
		return server.Routes{}, nil, err
	}
	admin.ConfigurePairing(c.NodeKey, false)
	instanceService := storage.NewService(instances)
	instanceService.ConfigureCredentials(
		c.JWTSecret,
		func(ref string) bool { v, ok := os.LookupEnv(ref); return ok && v != "" },
		providers.ValidateConfig,
	)
	syncEnvInstances(ctx, instanceService)
	keyService := identity.NewService(keys)
	handlers := server.Handlers{
		Mode: c.Mode, UploadBytes: c.UploadBytes(), Auth: auth.NewHandler(admin),
		Files:     file.NewHandler(file.NewService(files, instanceService, SDKObjects(c)), true),
		Instances: storage.NewHandler(instanceService), Keys: identity.NewHandler(keyService),
	}
	return server.NewRoutes(handlers, middleware.NewAuth(admin, keyService), c.AllowedOrigin), closeDB, nil
}

var envSecretKeyPattern = regexp.MustCompile(`^[A-Z][A-Z0-9_]{0,63}$`)

func syncEnvInstances(ctx context.Context, svc *storage.Service) {
	existing, err := svc.List(ctx)
	if err != nil {
		return
	}
	seen := make(map[string]bool, len(existing))
	for _, item := range existing {
		seen[item.SecretRef] = true
	}
	for _, entry := range os.Environ() {
		key, val, ok := strings.Cut(entry, "=")
		if !ok || seen[key] || !envSecretKeyPattern.MatchString(key) || strings.HasPrefix(key, "FLUXVAULT_") {
			continue
		}
		provider, priv, valid := providers.InferProvider(val)
		if !valid {
			continue
		}
		_, _ = svc.Create(ctx, storage.CreateInput{
			Name:             provider + " (" + key + ")",
			Provider:         provider,
			SecretRef:        key,
			PrivateSupported: priv,
		})
		seen[key] = true
	}
}
