// 文件仓储：参数化筛选、原子实例检查和条件状态转换

package d1

import (
	"context"
	"encoding/json"
	"errors"
	"fluxvault/server-go/internal/fault"
	"fluxvault/server-go/internal/modules/file"
	"fluxvault/server-go/internal/modules/storage"
	"strings"
	"time"
)

type fileRepository struct {
	executor
}

type fileRow struct {
	file.File
	LocatorJSON *string
}

const ownerColumn = "COALESCE('user:' || owner_user_id,owner_key_id,'system')"
const fileColumns = `id AS ID,name AS Name,content_type AS ContentType,size AS Size,instance_id AS InstanceID,` + ownerColumn + ` AS OwnerID,visibility AS Visibility,state AS State,locator_json AS LocatorJSON,last_error AS LastError,folder_id AS FolderID,created_at AS CreatedAt,updated_at AS UpdatedAt`
const folderColumns = `id AS ID,name AS Name,parent_id AS ParentID,COALESCE('user:' || owner_user_id,'system') AS OwnerID,created_at AS CreatedAt,updated_at AS UpdatedAt`

func decodeFile(r fileRow) (file.File, error) {
	if r.LocatorJSON != nil {
		var loc struct {
			ObjectKey string `json:"objectKey"`
		}
		if json.Unmarshal([]byte(*r.LocatorJSON), &loc) != nil || loc.ObjectKey == "" {
			return file.File{}, failure()
		}
		r.File.Locator.ObjectKey = loc.ObjectKey
	}
	return r.File, nil
}

// CreateFile 在同一 SQL 中复核实例存在、启用和私有能力后写入 pending
func (r *fileRepository) CreateFile(ctx context.Context, f file.File) error {
	var owner any = f.OwnerID
	var user any
	kind := "api_key"
	if id, ok := strings.CutPrefix(f.OwnerID, "user:"); ok {
		user = id
		owner = nil
		kind = "system"
	} else if f.OwnerID == "system" {
		owner = nil
		kind = "system"
	}
	data, err := query[fileRow](ctx, r.executor, `INSERT INTO files(id,name,name_search,content_type,size,instance_id,owner_key_id,owner_user_id,owner_kind,visibility,state,folder_id,created_at,updated_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,? FROM storage_instances WHERE id=? AND enabled=1 AND (? <> 'private' OR (private_supported=1 AND provider <> 'github')) AND (? IS NULL OR EXISTS(SELECT 1 FROM console_users WHERE id=? AND deleted_at IS NULL)) ON CONFLICT(id) DO NOTHING RETURNING `+fileColumns, f.ID, f.Name, strings.ToLower(f.Name), f.ContentType, f.Size, f.InstanceID, owner, user, kind, f.Visibility, f.State, f.FolderID, timestamp(f.CreatedAt), timestamp(f.UpdatedAt), f.InstanceID, f.Visibility, user, user)
	if err != nil {
		return err
	}
	if len(data) > 0 {
		return nil
	}
	i, err := (&instanceRepository{r.executor}).FindInstance(ctx, f.InstanceID)
	if err != nil {
		return err
	}
	if err = i.Accept(f.Visibility); err != nil {
		return err
	}
	return file.ErrFileExists
}

// FindFile 按标识读取元数据和内部定位
func (r *fileRepository) FindFile(ctx context.Context, id string) (file.File, error) {
	data, err := query[fileRow](ctx, r.executor, "SELECT "+fileColumns+" FROM files WHERE id=?", id)
	if err != nil {
		return file.File{}, err
	}
	if len(data) == 0 {
		return file.File{}, fault.NotFound()
	}
	return decodeFile(data[0])
}

// ListFiles 在同一批事务快照中获取总数和当前页，字面匹配名称避免通配符改变语义
func (r *fileRepository) ListFiles(ctx context.Context, f file.Filter) (file.Page, error) {
	clauses := []string{"instr(name_search,?) > 0"}
	params := []any{strings.ToLower(f.Query)}
	for _, part := range []struct{ column, value string }{{"state", f.State}, {"visibility", f.Visibility}, {"instance_id", f.InstanceID}} {
		if part.value != "" {
			clauses = append(clauses, part.column+"=?")
			params = append(params, part.value)
		}
	}
	if f.FolderID == "root" {
		clauses = append(clauses, "folder_id IS NULL")
	} else if f.FolderID != "" {
		clauses = append(clauses, "folder_id=?")
		params = append(params, f.FolderID)
	}
	if f.OwnerID != "" {
		if id, ok := strings.CutPrefix(f.OwnerID, "user:"); ok {
			clauses = append(clauses, "owner_user_id=?")
			params = append(params, id)
		} else {
			clauses = append(clauses, "owner_key_id=?")
			params = append(params, f.OwnerID)
		}
	}
	where := " FROM files WHERE " + strings.Join(clauses, " AND ")
	orderBy := map[string]string{
		"created_asc": "created_at ASC,id ASC",
		"name_asc":    "name COLLATE NOCASE ASC,id ASC",
		"name_desc":   "name COLLATE NOCASE DESC,id DESC",
		"size_desc":   "size DESC,id DESC",
		"size_asc":    "size ASC,id ASC",
	}[f.Sort]
	if orderBy == "" {
		orderBy = "created_at DESC,id DESC"
	}
	paged := append(append([]any{}, params...), f.Limit, f.Offset)
	results, err := r.execute(ctx, statement{"SELECT count(*) AS Total" + where, params}, statement{"SELECT " + fileColumns + where + " ORDER BY " + orderBy + " LIMIT ? OFFSET ?", paged})
	if err != nil {
		return file.Page{}, err
	}
	count, err := rows[struct{ Total int }](results[0])
	if err != nil || len(count) != 1 {
		return file.Page{}, failure()
	}
	data, err := rows[fileRow](results[1])
	if err != nil {
		return file.Page{}, err
	}
	page := file.Page{Items: []file.File{}, Total: count[0].Total, Limit: f.Limit, Offset: f.Offset}
	for _, row := range data {
		value, err := decodeFile(row)
		if err != nil {
			return file.Page{}, err
		}
		page.Items = append(page.Items, value)
	}
	return page, nil
}

// CompleteFile 只允许 pending 原子进入 ready
func (r *fileRepository) CompleteFile(ctx context.Context, id string, loc storage.Locator, size int64) (file.File, error) {
	encoded, err := json.Marshal(map[string]string{"objectKey": loc.ObjectKey})
	if err != nil {
		return file.File{}, failure()
	}
	return r.transition(ctx, id, file.ErrNotPending, `UPDATE files SET locator_json=?,size=?,state='ready',last_error='',updated_at=? WHERE id=? AND state='pending' RETURNING `+fileColumns, string(encoded), size, now(), id)
}
func (r *fileRepository) transition(ctx context.Context, id string, conflict error, sql string, params ...any) (file.File, error) {
	data, err := query[fileRow](ctx, r.executor, sql, params...)
	if err != nil {
		return file.File{}, err
	}
	if len(data) > 0 {
		return decodeFile(data[0])
	}
	if _, err = r.FindFile(ctx, id); err != nil {
		return file.File{}, err
	}
	return file.File{}, conflict
}

// RecordFailure 仅保存错误代码，不改变并发状态转换的结果
func (r *fileRepository) RecordFailure(ctx context.Context, id, code string) error {
	data, err := query[fileRow](ctx, r.executor, "UPDATE files SET last_error=?,updated_at=? WHERE id=? RETURNING "+fileColumns, code, now(), id)
	if err != nil {
		return err
	}
	if len(data) == 0 {
		return fault.NotFound()
	}
	return nil
}

// BeginDelete 允许 pending/ready/deleting 进入或重试 deleting 状态
func (r *fileRepository) BeginDelete(ctx context.Context, id string) (file.File, error) {
	return r.transition(ctx, id, file.ErrPendingDelete, "UPDATE files SET state='deleting',updated_at=? WHERE id=? AND state IN ('pending','ready','deleting') RETURNING "+fileColumns, now(), id)
}

// RemoveFile 只移除 deleting 记录，已不存在时保持幂等
func (r *fileRepository) RemoveFile(ctx context.Context, id string) error {
	data, err := query[fileRow](ctx, r.executor, "DELETE FROM files WHERE id=? AND state='deleting' RETURNING "+fileColumns, id)
	if err != nil {
		return err
	}
	if len(data) > 0 {
		return nil
	}
	_, err = r.FindFile(ctx, id)
	if errors.Is(err, fault.ErrNotFound) {
		return nil
	}
	if err != nil {
		return err
	}
	return file.ErrNotDeleting
}

// UpdateFile 更新文件名称、所属文件夹或可见性
func (r *fileRepository) UpdateFile(ctx context.Context, id string, name *string, setFolder bool, folderID *string, visibility *string) (file.File, error) {
	sets := []string{"updated_at=?"}
	params := []any{now()}
	if name != nil {
		sets = append(sets, "name=?")
		params = append(params, *name)
	}
	if setFolder {
		sets = append(sets, "folder_id=?")
		params = append(params, folderID)
	}
	if visibility != nil {
		sets = append(sets, "visibility=?")
		params = append(params, *visibility)
	}
	params = append(params, id)
	data, err := query[fileRow](ctx, r.executor, "UPDATE files SET "+strings.Join(sets, ",")+" WHERE id=? RETURNING "+fileColumns, params...)
	if err != nil {
		return file.File{}, err
	}
	if len(data) == 0 {
		return file.File{}, fault.NotFound()
	}
	return decodeFile(data[0])
}

// ListFolders 按目录与权限范围列出文件夹
func (r *fileRepository) ListFolders(ctx context.Context, parentFilter, ownerID string) ([]file.Folder, error) {
	clauses := []string{"1=1"}
	params := []any{}
	if parentFilter == "root" {
		clauses = append(clauses, "parent_id IS NULL")
	} else if parentFilter != "" {
		clauses = append(clauses, "parent_id=?")
		params = append(params, parentFilter)
	}
	if ownerID != "" {
		if id, ok := strings.CutPrefix(ownerID, "user:"); ok {
			clauses = append(clauses, "owner_user_id=?")
			params = append(params, id)
		} else {
			clauses = append(clauses, "owner_user_id IS NULL")
		}
	}
	items, err := query[file.Folder](ctx, r.executor, "SELECT "+folderColumns+" FROM folders WHERE "+strings.Join(clauses, " AND ")+" ORDER BY lower(name) ASC,id ASC", params...)
	if err != nil {
		return nil, err
	}
	if items == nil {
		items = []file.Folder{}
	}
	return items, nil
}

// FindFolder 按标识读取文件夹
func (r *fileRepository) FindFolder(ctx context.Context, id string) (file.Folder, error) {
	data, err := query[file.Folder](ctx, r.executor, "SELECT "+folderColumns+" FROM folders WHERE id=?", id)
	if err != nil {
		return file.Folder{}, err
	}
	if len(data) == 0 {
		return file.Folder{}, fault.NotFound()
	}
	return data[0], nil
}

// CreateFolder 插入文件夹记录，同目录重名时返回冲突错误
func (r *fileRepository) CreateFolder(ctx context.Context, folder file.Folder) error {
	var user any
	if id, ok := strings.CutPrefix(folder.OwnerID, "user:"); ok {
		user = id
	}
	data, err := query[file.Folder](ctx, r.executor, "INSERT INTO folders(id,name,parent_id,owner_user_id,created_at,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING RETURNING "+folderColumns, folder.ID, folder.Name, folder.ParentID, user, timestamp(folder.CreatedAt), timestamp(folder.UpdatedAt))
	if err != nil {
		return err
	}
	if len(data) == 0 {
		return file.ErrFolderExists
	}
	return nil
}

// UpdateFolder 重命名或移动文件夹
func (r *fileRepository) UpdateFolder(ctx context.Context, id string, name *string, setParent bool, parentID *string) (file.Folder, error) {
	sets := []string{"updated_at=?"}
	params := []any{now()}
	if name != nil {
		sets = append(sets, "name=?")
		params = append(params, *name)
	}
	if setParent {
		sets = append(sets, "parent_id=?")
		params = append(params, parentID)
	}
	params = append(params, id)
	data, err := query[file.Folder](ctx, r.executor, "UPDATE folders SET "+strings.Join(sets, ",")+" WHERE id=? RETURNING "+folderColumns, params...)
	if err != nil {
		if strings.Contains(err.Error(), "UNIQUE") || strings.Contains(err.Error(), "constraint") {
			return file.Folder{}, file.ErrFolderExists
		}
		return file.Folder{}, err
	}
	if len(data) == 0 {
		return file.Folder{}, fault.NotFound()
	}
	return data[0], nil
}

// DeleteFolder 删除空文件夹
func (r *fileRepository) DeleteFolder(ctx context.Context, id string) error {
	results, err := r.execute(ctx,
		statement{"SELECT count(*) AS Total FROM folders WHERE parent_id=?", []any{id}},
		statement{"SELECT count(*) AS Total FROM files WHERE folder_id=?", []any{id}},
	)
	if err != nil {
		return err
	}
	subCount, err := rows[struct{ Total int }](results[0])
	if err != nil || len(subCount) != 1 {
		return failure()
	}
	fileCount, err := rows[struct{ Total int }](results[1])
	if err != nil || len(fileCount) != 1 {
		return failure()
	}
	if subCount[0].Total > 0 || fileCount[0].Total > 0 {
		return file.ErrFolderNotEmpty
	}
	data, err := query[file.Folder](ctx, r.executor, "DELETE FROM folders WHERE id=? RETURNING "+folderColumns, id)
	if err != nil {
		return err
	}
	if len(data) == 0 {
		return fault.NotFound()
	}
	return nil
}

type shareRow struct {
	ID             string
	Code           string
	Title          string
	FileIDsJSON    string
	OwnerID        string
	AllowVideoPlay int
	ExpiresAt      *time.Time
	RevokedAt      *time.Time
	CreatedAt      time.Time
	UpdatedAt      time.Time
}

const shareColumns = `id AS ID,code AS Code,title AS Title,file_ids_json AS FileIDsJSON,COALESCE('user:' || owner_user_id,'system') AS OwnerID,allow_video_play AS AllowVideoPlay,expires_at AS ExpiresAt,revoked_at AS RevokedAt,created_at AS CreatedAt,updated_at AS UpdatedAt`

func decodeShare(row shareRow) (file.Share, error) {
	var ids []string
	if err := json.Unmarshal([]byte(row.FileIDsJSON), &ids); err != nil {
		return file.Share{}, failure()
	}
	return file.Share{
		ID:             row.ID,
		Code:           row.Code,
		Title:          row.Title,
		FileIDs:        ids,
		OwnerID:        row.OwnerID,
		AllowVideoPlay: row.AllowVideoPlay != 0,
		ExpiresAt:      row.ExpiresAt,
		RevokedAt:      row.RevokedAt,
		CreatedAt:      row.CreatedAt,
		UpdatedAt:      row.UpdatedAt,
	}, nil
}

// ListShares 按权限范围列出分享记录
func (r *fileRepository) ListShares(ctx context.Context, ownerID string) ([]file.Share, error) {
	clauses := []string{"1=1"}
	params := []any{}
	if ownerID != "" {
		if id, ok := strings.CutPrefix(ownerID, "user:"); ok {
			clauses = append(clauses, "owner_user_id=?")
			params = append(params, id)
		} else {
			clauses = append(clauses, "owner_user_id IS NULL")
		}
	}
	rows, err := query[shareRow](ctx, r.executor, "SELECT "+shareColumns+" FROM shares WHERE "+strings.Join(clauses, " AND ")+" ORDER BY created_at DESC, id DESC", params...)
	if err != nil {
		return nil, err
	}
	out := make([]file.Share, 0, len(rows))
	for _, row := range rows {
		item, err := decodeShare(row)
		if err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	return out, nil
}

// FindShare 按 ID 查找分享记录
func (r *fileRepository) FindShare(ctx context.Context, id string) (file.Share, error) {
	rows, err := query[shareRow](ctx, r.executor, "SELECT "+shareColumns+" FROM shares WHERE id=?", id)
	if err != nil {
		return file.Share{}, err
	}
	if len(rows) == 0 {
		return file.Share{}, fault.NotFound()
	}
	return decodeShare(rows[0])
}

// FindShareByCode 按短码查找分享记录
func (r *fileRepository) FindShareByCode(ctx context.Context, code string) (file.Share, error) {
	rows, err := query[shareRow](ctx, r.executor, "SELECT "+shareColumns+" FROM shares WHERE code=?", code)
	if err != nil {
		return file.Share{}, err
	}
	if len(rows) == 0 {
		return file.Share{}, fault.NotFound()
	}
	return decodeShare(rows[0])
}

// CreateShare 写入新的分享记录
func (r *fileRepository) CreateShare(ctx context.Context, share file.Share) error {
	idsJSON, err := json.Marshal(share.FileIDs)
	if err != nil {
		return failure()
	}
	var ownerUser any
	if id, ok := strings.CutPrefix(share.OwnerID, "user:"); ok {
		ownerUser = id
	}
	var exp any
	if share.ExpiresAt != nil {
		exp = share.ExpiresAt.UTC().Format(time.RFC3339Nano)
	}
	allowInt := 0
	if share.AllowVideoPlay {
		allowInt = 1
	}
	_, err = r.execute(ctx, statement{
		"INSERT INTO shares(id,code,title,file_ids_json,owner_user_id,allow_video_play,expires_at,revoked_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
		[]any{share.ID, share.Code, share.Title, string(idsJSON), ownerUser, allowInt, exp, nil, share.CreatedAt.UTC().Format(time.RFC3339Nano), share.UpdatedAt.UTC().Format(time.RFC3339Nano)},
	})
	return err
}

// UpdateShare 更新分享标题、有效期、视频播放权限或停止状态
func (r *fileRepository) UpdateShare(ctx context.Context, id string, title *string, setExpires bool, expiresAt *time.Time, revoked *bool, allowVideoPlay *bool) (file.Share, error) {
	sets := []string{"updated_at=?"}
	params := []any{now()}
	if title != nil {
		sets = append(sets, "title=?")
		params = append(params, *title)
	}
	if setExpires {
		sets = append(sets, "expires_at=?")
		if expiresAt != nil {
			params = append(params, expiresAt.UTC().Format(time.RFC3339Nano))
		} else {
			params = append(params, nil)
		}
	}
	if allowVideoPlay != nil {
		sets = append(sets, "allow_video_play=?")
		if *allowVideoPlay {
			params = append(params, 1)
		} else {
			params = append(params, 0)
		}
	}
	if revoked != nil {
		sets = append(sets, "revoked_at=?")
		if *revoked {
			params = append(params, now())
		} else {
			params = append(params, nil)
		}
	}
	params = append(params, id)
	rows, err := query[shareRow](ctx, r.executor, "UPDATE shares SET "+strings.Join(sets, ",")+" WHERE id=? RETURNING "+shareColumns, params...)
	if err != nil {
		return file.Share{}, err
	}
	if len(rows) == 0 {
		return file.Share{}, fault.NotFound()
	}
	return decodeShare(rows[0])
}

// DeleteShare 删除分享记录
func (r *fileRepository) DeleteShare(ctx context.Context, id string) error {
	rows, err := query[shareRow](ctx, r.executor, "DELETE FROM shares WHERE id=? RETURNING "+shareColumns, id)
	if err != nil {
		return err
	}
	if len(rows) == 0 {
		return fault.NotFound()
	}
	return nil
}
