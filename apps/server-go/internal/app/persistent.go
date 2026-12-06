// 持久化组装：元数据、管理员初始化与真实对象适配器

package app

import (
	"context"
	"errors"
	"time"

	"fluxvault/server-go/internal/config"
	"fluxvault/server-go/internal/fault"
	"fluxvault/server-go/internal/infra/d1"
	"fluxvault/server-go/internal/middleware"
	"fluxvault/server-go/internal/modules/auth"
	"fluxvault/server-go/internal/modules/file"
	"fluxvault/server-go/internal/modules/identity"
	"fluxvault/server-go/internal/modules/storage"
	"fluxvault/server-go/internal/server"

	"golang.org/x/crypto/bcrypt"
)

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
	a, err := administrators.FindAdministrator(ctx)
	if errors.Is(err, fault.ErrNotFound) {
		if len(c.AdminPassword) < 12 || len(c.AdminPassword) > 72 {
			return server.Routes{}, nil, errors.New("数据库尚无管理员，请填写初始化密码")
		}
		hash, e := bcrypt.GenerateFromPassword([]byte(c.AdminPassword), 12)
		if e != nil {
			return server.Routes{}, nil, e
		}
		a, err = administrators.InitializeAdministrator(ctx, auth.Administrator{Username: c.AdminUsername, PasswordHash: string(hash)})
	}
	if err != nil {
		return server.Routes{}, nil, err
	}
	admin, err := auth.NewServiceWithHash(a.Username, a.PasswordHash, c.JWTSecret, c.JWTTTL, administrators)
	if err != nil {
		return server.Routes{}, nil, err
	}
	instanceService := storage.NewService(instances)
	keyService := identity.NewService(keys)
	handlers := server.Handlers{
		Mode: c.Mode, UploadBytes: c.UploadBytes(), Auth: auth.NewHandler(admin),
		Files:     file.NewHandler(file.NewService(files, instanceService, SDKObjects(c)), true),
		Instances: storage.NewHandler(instanceService), Keys: identity.NewHandler(keyService),
	}
	return server.NewRoutes(handlers, middleware.NewAuth(admin, keyService), c.AllowedOrigin), closeDB, nil
}
