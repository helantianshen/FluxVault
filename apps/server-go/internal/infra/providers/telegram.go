// Telegram 适配：通过 Bot API 存取文档并保留远端内容

package providers

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"mime/multipart"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"

	"github.com/go-telegram/bot"
)

type telegramAdapter struct {
	client  *bot.Bot
	http    *http.Client
	config  TelegramConfig
	baseURL string
}

// newTelegram 构造不执行 getMe 或轮询的 Bot 客户端，内部错误只记录安全摘要
func newTelegram(c TelegramConfig, client *http.Client) (*telegramAdapter, error) {
	base := c.APIURL
	if base == "" {
		base = "https://api.telegram.org"
	}
	b, err := bot.New(
		c.BotToken,
		bot.WithSkipGetMe(),
		bot.WithServerURL(base),
		bot.WithHTTPClient(client.Timeout, client),
		bot.WithErrorsHandler(func(error) { slog.Warn("Telegram SDK 内部处理失败") }),
	)
	return &telegramAdapter{client: b, http: client, config: c, baseURL: base}, err
}

// upload 将文件作为静默文档发送到目标 chat，保存可用于取回的 file_id
func (a *telegramAdapter) upload(ctx context.Context, id string, body *os.File, size int64) (string, error) {
	// Only multipart headers and the closing boundary are buffered.
	var framing bytes.Buffer
	w := multipart.NewWriter(&framing)
	for name, value := range map[string]string{
		"chat_id":                        a.config.ChatID,
		"disable_content_type_detection": "true",
		"disable_notification":           "true",
	} {
		if err := w.WriteField(name, value); err != nil {
			return "", err
		}
	}
	if _, err := w.CreateFormFile("document", id); err != nil {
		return "", err
	}
	offset := framing.Len()
	if err := w.Close(); err != nil {
		return "", err
	}
	payload := io.MultiReader(bytes.NewReader(framing.Bytes()[:offset]), body, bytes.NewReader(framing.Bytes()[offset:]))
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, a.baseURL+"/bot"+a.config.BotToken+"/sendDocument", payload)
	if err != nil {
		return "", err
	}
	req.ContentLength = int64(framing.Len()) + size
	req.Header.Set("Content-Type", w.FormDataContentType())
	response, err := a.http.Do(req)
	if err != nil {
		return "", err
	}
	defer response.Body.Close()
	var result struct {
		OK     bool `json:"ok"`
		Result struct {
			Document struct {
				FileID string `json:"file_id"`
			} `json:"document"`
		} `json:"result"`
	}
	if response.StatusCode != http.StatusOK || json.NewDecoder(io.LimitReader(response.Body, 256<<10)).Decode(&result) != nil || !result.OK || result.Result.Document.FileID == "" {
		return "", storageError()
	}
	return result.Result.Document.FileID, nil
}

// download 通过 getFile 重新取得安全相对路径，仅在服务端使用含 Token 的下载地址
func (a *telegramAdapter) download(ctx context.Context, key string) (io.ReadCloser, error) {
	f, err := a.client.GetFile(ctx, &bot.GetFileParams{FileID: key})
	if err != nil {
		return nil, err
	}
	if f == nil || f.FilePath == "" {
		return nil, storageError()
	}
	if a.config.FilesRoot != "" {
		return openTelegramFile(a.config.FilesRoot, f.FilePath)
	}
	if path.IsAbs(f.FilePath) || path.Clean(f.FilePath) != f.FilePath || strings.ContainsAny(f.FilePath, "?%#\\\r\n") || strings.HasPrefix(f.FilePath, "..") {
		return nil, storageError()
	}
	// 每次下载重新取路径，带 Token 的 URL 只用于服务端请求
	return getBody(ctx, a.http, a.client.FileDownloadLink(f))
}

func openTelegramFile(rootPath, filePath string) (io.ReadCloser, error) {
	if !filepath.IsAbs(filePath) {
		return nil, storageError()
	}
	name, err := filepath.Rel(rootPath, filePath)
	if err != nil || !filepath.IsLocal(name) {
		return nil, storageError()
	}
	root, err := os.OpenRoot(rootPath)
	if err != nil {
		return nil, err
	}
	defer root.Close()
	stat, err := root.Stat(name)
	if err != nil || !stat.Mode().IsRegular() {
		return nil, storageError()
	}
	return root.Open(name)
}

// delete 保持 Telegram 仅清理元数据的约定，不调用消息删除 API
func (*telegramAdapter) delete(context.Context, string) error { return nil }
