// WebDAV 适配器：支持 Basic 或 Bearer 鉴权执行 MKCOL/PUT/GET/DELETE

package providers

import (
	"context"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
)

type webdavAdapter struct {
	cfg  WebDavConfig
	http *http.Client
}

func newWebDav(cfg WebDavConfig, client *http.Client) adapter {
	return &webdavAdapter{cfg: cfg, http: client}
}

func (w *webdavAdapter) urlFor(path string) string {
	segs := strings.Split(path, "/")
	out := make([]string, 0, len(segs))
	for _, s := range segs {
		if s != "" {
			out = append(out, url.PathEscape(s))
		}
	}
	if len(out) == 0 {
		return w.cfg.BaseURL
	}
	return w.cfg.BaseURL + "/" + strings.Join(out, "/")
}

func (w *webdavAdapter) setAuth(req *http.Request) {
	if w.cfg.BearerToken != "" {
		req.Header.Set("Authorization", "Bearer "+w.cfg.BearerToken)
		return
	}
	if w.cfg.Username != "" || w.cfg.Password != "" {
		req.SetBasicAuth(w.cfg.Username, w.cfg.Password)
	}
}

func (w *webdavAdapter) ensureDirs(ctx context.Context, path string) error {
	segs := strings.Split(path, "/")
	if len(segs) <= 1 {
		return nil
	}
	cur := ""
	for i := 0; i < len(segs)-1; i++ {
		if segs[i] == "" {
			continue
		}
		if cur != "" {
			cur += "/"
		}
		cur += segs[i]
		req, err := http.NewRequestWithContext(ctx, "MKCOL", w.urlFor(cur), nil)
		if err != nil {
			return err
		}
		w.setAuth(req)
		resp, err := w.http.Do(req)
		if err != nil {
			return err
		}
		_ = resp.Body.Close()
		switch resp.StatusCode {
		case 200, 201, 204, 301, 302, 405:
		default:
			return storageError()
		}
	}
	return nil
}

func (w *webdavAdapter) upload(ctx context.Context, id string, f *os.File, size int64) (string, error) {
	if _, err := f.Seek(0, io.SeekStart); err != nil {
		return "", err
	}
	key := id
	if w.cfg.RootPath != "" {
		key = w.cfg.RootPath + "/" + id
	}
	if err := w.ensureDirs(ctx, key); err != nil {
		return "", err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPut, w.urlFor(key), f)
	if err != nil {
		return "", err
	}
	req.ContentLength = size
	req.Header.Set("Content-Type", "application/octet-stream")
	w.setAuth(req)
	resp, err := w.http.Do(req)
	if err != nil {
		return "", err
	}
	_ = resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", storageError()
	}
	return key, nil
}

func (w *webdavAdapter) download(ctx context.Context, key string) (io.ReadCloser, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, w.urlFor(key), nil)
	if err != nil {
		return nil, err
	}
	w.setAuth(req)
	resp, err := w.http.Do(req)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		_ = resp.Body.Close()
		return nil, storageError()
	}
	return resp.Body, nil
}

func (w *webdavAdapter) delete(ctx context.Context, key string) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodDelete, w.urlFor(key), nil)
	if err != nil {
		return err
	}
	w.setAuth(req)
	resp, err := w.http.Do(req)
	if err != nil {
		return err
	}
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusNotFound && (resp.StatusCode < 200 || resp.StatusCode >= 300) {
		return storageError()
	}
	return nil
}
