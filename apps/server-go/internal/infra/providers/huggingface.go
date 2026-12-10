// HuggingFace Datasets 适配器：通过 commit API 上传/删除数据集文件并从 resolve 端点下载

package providers

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
)

type huggingfaceAdapter struct {
	cfg  HuggingFaceConfig
	http *http.Client
}

func newHuggingFace(cfg HuggingFaceConfig, client *http.Client) adapter {
	return &huggingfaceAdapter{cfg: cfg, http: client}
}

func (h *huggingfaceAdapter) objectPath(id string) string {
	if h.cfg.Prefix != "" {
		return h.cfg.Prefix + "/" + id
	}
	return id
}

func (h *huggingfaceAdapter) upload(ctx context.Context, id string, f *os.File, size int64) (string, error) {
	if _, err := f.Seek(0, io.SeekStart); err != nil {
		return "", err
	}
	data, err := io.ReadAll(f)
	if err != nil {
		return "", err
	}
	hfPath := h.objectPath(id)
	sampleLen := min(len(data), 512)
	preBody, _ := json.Marshal(map[string]any{
		"files": []map[string]any{
			{"path": hfPath, "size": size, "sample": base64.StdEncoding.EncodeToString(data[:sampleLen])},
		},
	})
	preReq, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://huggingface.co/api/datasets/"+h.cfg.Repo+"/preupload/main", bytes.NewReader(preBody))
	if err != nil {
		return "", err
	}
	preReq.Header.Set("Authorization", "Bearer "+h.cfg.Token)
	preReq.Header.Set("Content-Type", "application/json")
	preResp, err := h.http.Do(preReq)
	if err != nil {
		return "", err
	}
	var pre struct {
		Files []struct {
			UploadMode string `json:"uploadMode"`
		} `json:"files"`
	}
	decErr := json.NewDecoder(preResp.Body).Decode(&pre)
	_ = preResp.Body.Close()
	if preResp.StatusCode < 200 || preResp.StatusCode >= 300 || decErr != nil {
		return "", storageError()
	}

	var commitOp map[string]any
	if len(pre.Files) > 0 && pre.Files[0].UploadMode == "lfs" {
		sum := sha256.Sum256(data)
		oid := hex.EncodeToString(sum[:])
		batchBody, _ := json.Marshal(map[string]any{
			"operation": "upload",
			"transfers": []string{"basic"},
			"objects":   []map[string]any{{"oid": oid, "size": size}},
			"hash_algo": "sha256",
		})
		bReq, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://huggingface.co/datasets/"+h.cfg.Repo+".git/info/lfs/objects/batch", bytes.NewReader(batchBody))
		if err != nil {
			return "", err
		}
		bReq.Header.Set("Authorization", "Bearer "+h.cfg.Token)
		bReq.Header.Set("Content-Type", "application/vnd.git-lfs+json")
		bReq.Header.Set("Accept", "application/vnd.git-lfs+json")
		bResp, err := h.http.Do(bReq)
		if err != nil {
			return "", err
		}
		var batch struct {
			Objects []struct {
				Actions struct {
					Upload *struct {
						Href   string            `json:"href"`
						Header map[string]string `json:"header"`
					} `json:"upload"`
				} `json:"actions"`
			} `json:"objects"`
		}
		bErr := json.NewDecoder(bResp.Body).Decode(&batch)
		_ = bResp.Body.Close()
		if bResp.StatusCode < 200 || bResp.StatusCode >= 300 || bErr != nil {
			return "", storageError()
		}
		if len(batch.Objects) > 0 && batch.Objects[0].Actions.Upload != nil {
			up := batch.Objects[0].Actions.Upload
			pReq, err := http.NewRequestWithContext(ctx, http.MethodPut, up.Href, bytes.NewReader(data))
			if err != nil {
				return "", err
			}
			for k, v := range up.Header {
				pReq.Header.Set(k, v)
			}
			pReq.Header.Set("Content-Type", "application/octet-stream")
			pResp, err := h.http.Do(pReq)
			if err != nil {
				return "", err
			}
			_ = pResp.Body.Close()
			if pResp.StatusCode < 200 || pResp.StatusCode >= 300 {
				return "", storageError()
			}
		}
		commitOp = map[string]any{
			"key":   "lfsFile",
			"value": map[string]any{"path": hfPath, "algo": "sha256", "oid": oid, "size": size},
		}
	} else {
		commitOp = map[string]any{
			"key":   "file",
			"value": map[string]any{"path": hfPath, "encoding": "base64", "content": base64.StdEncoding.EncodeToString(data)},
		}
	}

	hdr, _ := json.Marshal(map[string]any{"key": "header", "value": map[string]any{"summary": "Upload " + hfPath}})
	op, _ := json.Marshal(commitOp)
	ndjson := append(append(hdr, '\n'), append(op, '\n')...)
	cReq, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://huggingface.co/api/datasets/"+h.cfg.Repo+"/commit/main", bytes.NewReader(ndjson))
	if err != nil {
		return "", err
	}
	cReq.Header.Set("Authorization", "Bearer "+h.cfg.Token)
	cReq.Header.Set("Content-Type", "application/x-ndjson")
	cResp, err := h.http.Do(cReq)
	if err != nil {
		return "", err
	}
	_ = cResp.Body.Close()
	if cResp.StatusCode < 200 || cResp.StatusCode >= 300 {
		return "", storageError()
	}
	return hfPath, nil
}

func (h *huggingfaceAdapter) download(ctx context.Context, key string) (io.ReadCloser, error) {
	parts := strings.Split(key, "/")
	for idx, p := range parts {
		parts[idx] = url.PathEscape(p)
	}
	target := "https://huggingface.co/datasets/" + h.cfg.Repo + "/resolve/main/" + strings.Join(parts, "/")
	client := *h.http
	client.CheckRedirect = nil
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+h.cfg.Token)
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		_ = resp.Body.Close()
		return nil, storageError()
	}
	return resp.Body, nil
}

func (h *huggingfaceAdapter) delete(ctx context.Context, key string) error {
	hdr, _ := json.Marshal(map[string]any{"key": "header", "value": map[string]any{"summary": "Delete " + key}})
	op, _ := json.Marshal(map[string]any{"key": "deletedFile", "value": map[string]any{"path": key}})
	ndjson := append(append(hdr, '\n'), append(op, '\n')...)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://huggingface.co/api/datasets/"+h.cfg.Repo+"/commit/main", bytes.NewReader(ndjson))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+h.cfg.Token)
	req.Header.Set("Content-Type", "application/x-ndjson")
	resp, err := h.http.Do(req)
	if err != nil {
		return err
	}
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusNotFound && (resp.StatusCode < 200 || resp.StatusCode >= 300) {
		return storageError()
	}
	return nil
}
