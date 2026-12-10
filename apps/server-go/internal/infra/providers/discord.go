// Discord 适配器：支持 Bot API 或 Webhook 上传消息附件并在下载时刷新 CDN 链接

package providers

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"net/url"
	"os"
)

type discordAdapter struct {
	cfg  DiscordConfig
	http *http.Client
}

type discordKey struct {
	C string `json:"c"`
	M string `json:"m"`
	A string `json:"a"`
}

type discordMsg struct {
	ID          string `json:"id"`
	ChannelID   string `json:"channel_id"`
	Attachments []struct {
		ID  string `json:"id"`
		URL string `json:"url"`
	} `json:"attachments"`
}

func newDiscord(cfg DiscordConfig, client *http.Client) adapter {
	return &discordAdapter{cfg: cfg, http: client}
}

func (d *discordAdapter) useBot() bool {
	return d.cfg.BotToken != "" && d.cfg.ChannelID != ""
}

func (d *discordAdapter) upload(ctx context.Context, id string, f *os.File, _ int64) (string, error) {
	if _, err := f.Seek(0, io.SeekStart); err != nil {
		return "", err
	}
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	part, err := mw.CreateFormFile("files[0]", id)
	if err != nil {
		return "", err
	}
	if _, err := io.Copy(part, f); err != nil {
		return "", err
	}
	_ = mw.Close()

	endpoint := d.cfg.WebhookURL + "?wait=true"
	if d.useBot() {
		endpoint = "https://discord.com/api/v10/channels/" + url.PathEscape(d.cfg.ChannelID) + "/messages"
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, &body)
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", mw.FormDataContentType())
	if d.useBot() {
		req.Header.Set("Authorization", "Bot "+d.cfg.BotToken)
	}
	resp, err := d.http.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", storageError()
	}
	var msg discordMsg
	if json.NewDecoder(resp.Body).Decode(&msg) != nil || msg.ID == "" || msg.ChannelID == "" || len(msg.Attachments) == 0 || msg.Attachments[0].ID == "" {
		return "", storageError()
	}
	raw, _ := json.Marshal(discordKey{C: msg.ChannelID, M: msg.ID, A: msg.Attachments[0].ID})
	return string(raw), nil
}

func (d *discordAdapter) download(ctx context.Context, key string) (io.ReadCloser, error) {
	var ref discordKey
	if json.Unmarshal([]byte(key), &ref) != nil || ref.C == "" || ref.M == "" || ref.A == "" {
		return nil, storageError()
	}
	endpoint := d.cfg.WebhookURL + "/messages/" + url.PathEscape(ref.M)
	if d.useBot() {
		endpoint = "https://discord.com/api/v10/channels/" + url.PathEscape(ref.C) + "/messages/" + url.PathEscape(ref.M)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, err
	}
	if d.useBot() {
		req.Header.Set("Authorization", "Bot "+d.cfg.BotToken)
	}
	resp, err := d.http.Do(req)
	if err != nil {
		return nil, err
	}
	var msg discordMsg
	decErr := json.NewDecoder(resp.Body).Decode(&msg)
	_ = resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 || decErr != nil {
		return nil, storageError()
	}
	var fileURL string
	for _, att := range msg.Attachments {
		if att.ID == ref.A {
			fileURL = att.URL
			break
		}
	}
	if fileURL == "" && len(msg.Attachments) > 0 {
		fileURL = msg.Attachments[0].URL
	}
	if fileURL == "" {
		return nil, storageError()
	}
	fileReq, err := http.NewRequestWithContext(ctx, http.MethodGet, fileURL, nil)
	if err != nil {
		return nil, err
	}
	fileResp, err := d.http.Do(fileReq)
	if err != nil {
		return nil, err
	}
	if fileResp.StatusCode < 200 || fileResp.StatusCode >= 300 {
		_ = fileResp.Body.Close()
		return nil, storageError()
	}
	return fileResp.Body, nil
}

func (d *discordAdapter) delete(ctx context.Context, key string) error {
	var ref discordKey
	if json.Unmarshal([]byte(key), &ref) != nil || ref.C == "" || ref.M == "" {
		return storageError()
	}
	endpoint := d.cfg.WebhookURL + "/messages/" + url.PathEscape(ref.M)
	if d.useBot() {
		endpoint = "https://discord.com/api/v10/channels/" + url.PathEscape(ref.C) + "/messages/" + url.PathEscape(ref.M)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodDelete, endpoint, nil)
	if err != nil {
		return err
	}
	if d.useBot() {
		req.Header.Set("Authorization", "Bot "+d.cfg.BotToken)
	}
	resp, err := d.http.Do(req)
	if err != nil {
		return err
	}
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusNotFound && (resp.StatusCode < 200 || resp.StatusCode >= 300) {
		return storageError()
	}
	return nil
}
