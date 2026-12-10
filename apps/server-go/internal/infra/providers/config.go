// 存储实例配置：严格解析 Secret 并校验各 Provider 的目标

// Package providers 封装 S3、GitHub 和 Telegram 真实存储 SDK
package providers

import (
	"encoding/json"
	"io"
	"net"
	"net/url"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"

	"fluxvault/server-go/internal/modules/storage"
)

// S3Config 定义 S3 对象 API 目标、凭据和可选对象前缀
type S3Config struct {
	Endpoint     string `json:"endpoint"`
	Region       string `json:"region"`
	Bucket       string `json:"bucket"`
	AccessKey    string `json:"access_key"`
	SecretKey    string `json:"secret_key"`
	SessionToken string `json:"session_token,omitempty"`
	Prefix       string `json:"prefix,omitempty"`
}

// GitHubConfig 定义发行资产的目标仓库、发行 ID 和授权令牌
type GitHubConfig struct {
	Owner     string `json:"owner"`
	Repo      string `json:"repo"`
	ReleaseID int64  `json:"release_id"`
	Token     string `json:"token"`
}

// TelegramConfig 定义归档 Bot 和目标聊天
type TelegramConfig struct {
	BotToken  string `json:"bot_token"`
	ChatID    string `json:"chat_id"`
	APIURL    string `json:"api_url,omitempty"`
	FilesRoot string `json:"files_root,omitempty"`
}

// DiscordConfig 定义 Discord Webhook 或 Bot + 频道
type DiscordConfig struct {
	WebhookURL string `json:"webhook_url,omitempty"`
	BotToken   string `json:"bot_token,omitempty"`
	ChannelID  string `json:"channel_id,omitempty"`
}

// HuggingFaceConfig 定义 HuggingFace Datasets 仓库与令牌
type HuggingFaceConfig struct {
	Token  string `json:"token"`
	Repo   string `json:"repo"`
	Prefix string `json:"prefix,omitempty"`
}

// WebDavConfig 定义 WebDAV 服务地址与鉴权
type WebDavConfig struct {
	BaseURL     string `json:"base_url"`
	Username    string `json:"username,omitempty"`
	Password    string `json:"password,omitempty"`
	BearerToken string `json:"bearer_token,omitempty"`
	RootPath    string `json:"root_path,omitempty"`
}

var objectIDPattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$`)
var repositoryPartPattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$`)
var botTokenPattern = regexp.MustCompile(`^[1-9][0-9]*:[A-Za-z0-9_-]+$`)
var chatIDPattern = regexp.MustCompile(`^-?[1-9][0-9]*$`)
var prefixPattern = regexp.MustCompile(`^[A-Za-z0-9_/-]*$`)

// Validate 校验 S3 对象 API 根地址、静态凭据及 bucket 和对象前缀
func (c S3Config) Validate() error {
	endpoint, err := url.Parse(c.Endpoint)
	if err != nil {
		return storageError()
	}
	schemeInvalid := endpoint.Scheme != "https" && endpoint.Scheme != "http"
	addressInvalid := endpoint.Hostname() == "" || endpoint.User != nil
	suffixInvalid := endpoint.RawQuery != "" || endpoint.Fragment != "" || (endpoint.Path != "" && endpoint.Path != "/")
	credentialsMissing := c.AccessKey == "" || c.SecretKey == ""
	targetInvalid := strings.TrimSpace(c.Region) == "" || !repositoryPartPattern.MatchString(c.Bucket) || !prefixPattern.MatchString(c.Prefix)
	if schemeInvalid || addressInvalid || suffixInvalid || credentialsMissing || targetInvalid {
		return storageError()
	}
	return nil
}

// Validate 将发行 ID 限制在两端均可精确表示的正整数范围，要求明确仓库和 Token
func (c GitHubConfig) Validate() error {
	repositoryInvalid := !repositoryPartPattern.MatchString(c.Owner) || !repositoryPartPattern.MatchString(c.Repo)
	releaseInvalid := c.ReleaseID <= 0 || c.ReleaseID > 9007199254740991
	if repositoryInvalid || releaseInvalid || strings.TrimSpace(c.Token) == "" {
		return storageError()
	}
	return nil
}

// Validate 校验 Bot Token 和十进制 chat ID，允许群组使用负数 ID
func (c TelegramConfig) Validate() error {
	if !botTokenPattern.MatchString(c.BotToken) || !chatIDPattern.MatchString(c.ChatID) {
		return storageError()
	}
	if c.APIURL == "" && c.FilesRoot == "" {
		return nil
	}
	u, err := url.Parse(c.APIURL)
	if err != nil || u.Hostname() == "" || u.User != nil || u.ForceQuery || u.RawQuery != "" || u.Fragment != "" ||
		(u.Path != "" && u.Path != "/") || strings.EqualFold(strings.TrimSuffix(u.Hostname(), "."), "api.telegram.org") {
		return storageError()
	}
	loopback := u.Hostname() == "localhost" || net.ParseIP(u.Hostname()).IsLoopback()
	if (u.Scheme != "https" && !(u.Scheme == "http" && loopback)) || !filepath.IsAbs(c.FilesRoot) || filepath.Dir(filepath.Clean(c.FilesRoot)) == filepath.Clean(c.FilesRoot) {
		return storageError()
	}
	return nil
}

var discordChannelPattern = regexp.MustCompile(`^[1-9][0-9]*$`)
var hfRepoPattern = regexp.MustCompile(`^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$`)

func (c DiscordConfig) Validate() error {
	hasWH := strings.TrimSpace(c.WebhookURL) != ""
	hasBot := strings.TrimSpace(c.BotToken) != "" && discordChannelPattern.MatchString(c.ChannelID)
	if !hasWH && !hasBot {
		return storageError()
	}
	if hasWH {
		u, err := url.Parse(c.WebhookURL)
		if err != nil || u.Scheme != "https" || (u.Hostname() != "discord.com" && u.Hostname() != "discordapp.com") {
			return storageError()
		}
	}
	return nil
}

func normalizeHFRepo(repo string) string {
	r := strings.TrimSpace(repo)
	r = strings.TrimPrefix(r, "https://huggingface.co/datasets/")
	r = strings.TrimPrefix(r, "http://huggingface.co/datasets/")
	return strings.TrimRight(r, "/")
}

func (c HuggingFaceConfig) Validate() error {
	if strings.TrimSpace(c.Token) == "" || !hfRepoPattern.MatchString(normalizeHFRepo(c.Repo)) || !prefixPattern.MatchString(c.Prefix) {
		return storageError()
	}
	return nil
}

func (c WebDavConfig) Validate() error {
	u, err := url.Parse(c.BaseURL)
	if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Hostname() == "" || !prefixPattern.MatchString(c.RootPath) {
		return storageError()
	}
	if strings.TrimSpace(c.BearerToken) == "" && c.Username == "" && c.Password == "" {
		return storageError()
	}
	return nil
}

// decodeConfig 拒绝超过 16 KiB、未知字段或多个 JSON 值的配置内容
func decodeConfig(raw string, out any) error {
	if len(raw) == 0 || len(raw) > 16384 {
		return storageError()
	}
	d := json.NewDecoder(strings.NewReader(raw))
	d.DisallowUnknownFields()
	if d.Decode(out) != nil || d.Decode(new(any)) != io.EOF {
		return storageError()
	}
	return nil
}

// ValidateConfig 在创建或更新内联凭据时校验指定 Provider 的 JSON 结构与字段约束
func ValidateConfig(provider string, raw []byte) error {
	switch provider {
	case "s3":
		var c S3Config
		if decodeConfig(string(raw), &c) != nil {
			return storageError()
		}
		return c.Validate()
	case "github":
		var c GitHubConfig
		if decodeConfig(string(raw), &c) != nil {
			return storageError()
		}
		return c.Validate()
	case "telegram":
		var c TelegramConfig
		if decodeConfig(string(raw), &c) != nil {
			return storageError()
		}
		return c.Validate()
	case "discord":
		var c DiscordConfig
		if decodeConfig(string(raw), &c) != nil {
			return storageError()
		}
		return c.Validate()
	case "huggingface":
		var c HuggingFaceConfig
		if decodeConfig(string(raw), &c) != nil {
			return storageError()
		}
		return c.Validate()
	case "webdav":
		var c WebDavConfig
		if decodeConfig(string(raw), &c) != nil {
			return storageError()
		}
		return c.Validate()
	default:
		return storageError()
	}
}

// InferProvider 根据环境变量 JSON 结构推断存储 Provider 类型并校验配置
func InferProvider(raw string) (string, bool, bool) {
	trimmed := strings.TrimSpace(raw)
	if !strings.HasPrefix(trimmed, "{") {
		return "", false, false
	}
	var obj map[string]any
	if json.Unmarshal([]byte(trimmed), &obj) != nil {
		return "", false, false
	}
	var provider string
	privateSupported := true
	switch {
	case obj["bot_token"] != nil && obj["chat_id"] != nil:
		provider = "telegram"
	case obj["endpoint"] != nil && obj["bucket"] != nil && obj["access_key"] != nil:
		provider = "s3"
	case obj["owner"] != nil && obj["repo"] != nil && obj["release_id"] != nil:
		provider = "github"
		privateSupported = false
	case obj["webhook_url"] != nil || (obj["bot_token"] != nil && obj["channel_id"] != nil):
		provider = "discord"
	case obj["repo"] != nil && obj["token"] != nil:
		provider = "huggingface"
	case obj["base_url"] != nil:
		provider = "webdav"
	default:
		return "", false, false
	}
	if ValidateConfig(provider, []byte(trimmed)) != nil {
		return "", false, false
	}
	return provider, privateSupported, true
}

// resolve 解析实例引用的 Secret 或解密内联凭据，校验对应配置后绑定真实适配器及目标身份
func (s *Store) resolve(i storage.Instance) (binding, error) {
	if i.Validate() != nil {
		return binding{}, storageError()
	}
	var raw string
	if i.CredentialsEnc != "" && s.decrypt != nil {
		plain, err := s.decrypt(i.CredentialsEnc)
		if err != nil {
			return binding{}, storageError()
		}
		raw = string(plain)
	} else {
		if s.secrets == nil {
			return binding{}, storageError()
		}
		var ok bool
		raw, ok = s.secrets(i.SecretRef)
		if !ok {
			return binding{}, storageError()
		}
	}
	switch i.Provider {
	case "s3":
		var c S3Config
		if decodeConfig(raw, &c) != nil {
			return binding{}, storageError()
		}
		if c.Validate() != nil {
			return binding{}, storageError()
		}
		c.Endpoint = strings.TrimSuffix(c.Endpoint, "/")
		c.Prefix = strings.Trim(c.Prefix, "/")
		return binding{adapter: newS3(c, s.http), target: c.Endpoint + "/" + c.Bucket + "/" + c.Prefix, maxBytes: s.maxBytes}, nil
	case "github":
		var c GitHubConfig
		if decodeConfig(raw, &c) != nil || c.Validate() != nil {
			return binding{}, storageError()
		}
		a, err := newGitHub(c, s.http)
		return binding{adapter: a, target: c.Owner + "/" + c.Repo + "/" + strconv.FormatInt(c.ReleaseID, 10), maxBytes: s.maxBytes}, err
	case "telegram":
		var c TelegramConfig
		if decodeConfig(raw, &c) != nil || c.Validate() != nil {
			return binding{}, storageError()
		}
		botID, _, _ := strings.Cut(c.BotToken, ":")
		c.APIURL = strings.TrimSuffix(c.APIURL, "/")
		a, err := newTelegram(c, s.http)
		limit := s.maxBytes
		if c.APIURL == "" {
			if limit <= 0 || limit > telegramCloudMaxBytes {
				limit = telegramCloudMaxBytes
			}
		}
		return binding{adapter: a, target: botID + "/" + c.ChatID, maxBytes: limit}, err
	case "discord":
		var c DiscordConfig
		if decodeConfig(raw, &c) != nil || c.Validate() != nil {
			return binding{}, storageError()
		}
		target := "wh"
		if c.ChannelID != "" {
			target = "bot/" + c.ChannelID
		} else if len(c.WebhookURL) >= 16 {
			target = "wh/" + c.WebhookURL[len(c.WebhookURL)-16:]
		}
		return binding{adapter: newDiscord(c, s.http), target: target, maxBytes: s.maxBytes}, nil
	case "huggingface":
		var c HuggingFaceConfig
		if decodeConfig(raw, &c) != nil || c.Validate() != nil {
			return binding{}, storageError()
		}
		c.Repo = normalizeHFRepo(c.Repo)
		c.Prefix = strings.Trim(c.Prefix, "/")
		return binding{adapter: newHuggingFace(c, s.http), target: c.Repo + "/" + c.Prefix, maxBytes: s.maxBytes}, nil
	case "webdav":
		var c WebDavConfig
		if decodeConfig(raw, &c) != nil || c.Validate() != nil {
			return binding{}, storageError()
		}
		c.BaseURL = strings.TrimRight(c.BaseURL, "/")
		c.RootPath = strings.Trim(c.RootPath, "/")
		return binding{adapter: newWebDav(c, s.http), target: c.BaseURL + "/" + c.RootPath, maxBytes: s.maxBytes}, nil
	default:
		return binding{}, storageError()
	}
}
