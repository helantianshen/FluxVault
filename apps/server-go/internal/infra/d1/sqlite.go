package d1

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"io/fs"
	"net/url"
	"os"
	"path/filepath"
	"strings"

	"fluxvault/database"
	"fluxvault/server-go/internal/modules/auth"
	"fluxvault/server-go/internal/modules/file"
	"fluxvault/server-go/internal/modules/identity"
	"fluxvault/server-go/internal/modules/storage"

	_ "modernc.org/sqlite"
)

// NewSQLiteRepositories opens and migrates the local metadata database.
func NewSQLiteRepositories(ctx context.Context, name string) (file.Repository, storage.Repository, identity.Repository, auth.Repository, func() error, error) {
	db, err := openSQLite(ctx, name)
	if err != nil {
		return nil, nil, nil, nil, nil, err
	}
	files, instances, keys, administrators := repositories(sqliteExecutor{db})
	return files, instances, keys, administrators, db.Close, nil
}

func openSQLite(ctx context.Context, name string) (*sql.DB, error) {
	fullPath, err := filepath.Abs(name)
	if err != nil {
		return nil, fmt.Errorf("SQLite 数据库路径无效: %w", err)
	}
	if err := os.MkdirAll(filepath.Dir(fullPath), 0o700); err != nil {
		return nil, fmt.Errorf("无法创建 SQLite 数据目录: %w", err)
	}
	// SQLite creates its journal using the database file's permissions.
	f, err := os.OpenFile(fullPath, os.O_RDWR|os.O_CREATE, 0o600)
	if err != nil {
		return nil, fmt.Errorf("无法打开 SQLite 文件: %w", err)
	}
	if err := f.Close(); err != nil {
		return nil, err
	}
	path := filepath.ToSlash(fullPath)
	if !strings.HasPrefix(path, "/") {
		path = "/" + path
	}
	dsn := url.URL{Scheme: "file", Path: path}
	dsn.RawQuery = url.Values{"_pragma": {"busy_timeout(5000)", "foreign_keys(1)"}}.Encode()
	db, err := sql.Open("sqlite", dsn.String())
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	if err := migrateSQLite(ctx, db); err != nil {
		db.Close()
		return nil, err
	}
	return db, nil
}

func migrateSQLite(ctx context.Context, db *sql.DB) error {
	names, err := fs.Glob(database.Migrations, "migrations/*.sql")
	if err != nil {
		return err
	}
	if len(names) == 0 {
		return fmt.Errorf("SQLite 迁移缺失")
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, "CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY) STRICT"); err != nil {
		return fmt.Errorf("无法初始化 SQLite 迁移记录: %w", err)
	}
	rows, err := tx.QueryContext(ctx, "SELECT name FROM schema_migrations ORDER BY name")
	if err != nil {
		return err
	}
	applied := 0
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			rows.Close()
			return err
		}
		if applied >= len(names) || name != names[applied] {
			rows.Close()
			return fmt.Errorf("SQLite 数据库的迁移版本与当前程序不兼容")
		}
		applied++
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for _, name := range names[applied:] {
		script, err := database.Migrations.ReadFile(name)
		if err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, string(script)); err != nil {
			return fmt.Errorf("SQLite 迁移 %s 失败: %w", name, err)
		}
		if _, err := tx.ExecContext(ctx, "INSERT INTO schema_migrations(name) VALUES (?)", name); err != nil {
			return err
		}
	}
	return tx.Commit()
}

type sqliteExecutor struct{ db *sql.DB }

func (c sqliteExecutor) execute(ctx context.Context, statements ...statement) ([]result, error) {
	// Keep paginated counts and rows in the same read snapshot.
	tx, err := c.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, failure()
	}
	defer tx.Rollback()
	results := make([]result, 0, len(statements))
	for _, statement := range statements {
		data, err := sqliteRows(ctx, tx, statement)
		if err != nil {
			return nil, failure()
		}
		results = append(results, result{Success: true, Results: data})
	}
	if err := tx.Commit(); err != nil {
		return nil, failure()
	}
	return results, nil
}

func sqliteRows(ctx context.Context, tx *sql.Tx, stmt statement) (json.RawMessage, error) {
	rows, err := tx.QueryContext(ctx, stmt.SQL, stmt.Params...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	columns, err := rows.Columns()
	if err != nil {
		return nil, err
	}
	values := make([]any, len(columns))
	dest := make([]any, len(values))
	for i := range values {
		dest[i] = &values[i]
	}
	data := make([]map[string]any, 0)
	for rows.Next() {
		if err := rows.Scan(dest...); err != nil {
			return nil, err
		}
		row := make(map[string]any, len(columns))
		for i, column := range columns {
			row[column] = values[i]
		}
		data = append(data, row)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return json.Marshal(data)
}
