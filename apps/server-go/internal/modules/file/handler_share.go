package file

import (
	"bytes"
	"encoding/base64"
	"html/template"
	"net/http"

	"fluxvault/server-go/internal/fault"
	"fluxvault/server-go/internal/httpx"
	"fluxvault/server-go/internal/modules/identity"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

func DecodeShortCode(code string) string {
	if len(code) != 22 {
		return ""
	}
	raw, err := base64.RawURLEncoding.Strict().DecodeString(code)
	if err != nil {
		return ""
	}
	id, err := uuid.FromBytes(raw)
	if err != nil {
		return ""
	}
	return id.String()
}

var imageSharePage = template.Must(template.New("image-share").Parse(`<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{{.Name}} · FluxVault</title>
<style>
body{margin:0;min-height:100vh;display:grid;grid-template-rows:1fr auto;background:#f2f5f9;color:#21334e;font:16px system-ui,sans-serif}
main,footer{box-sizing:border-box;width:min(100%,1000px);margin:auto;padding:24px;text-align:center}
h1{font-size:1.25rem;overflow-wrap:anywhere}img{display:block;max-width:100%;max-height:72vh;margin:18px auto;border-radius:8px}
a{color:#1749a3}footer{font-size:.875rem;color:#536983} @media(prefers-color-scheme:dark){body{background:#111827;color:#edf2fa}a,footer{color:#a9c6fa}}
</style>
<main>
<h1>{{.Name}}</h1>
<img src="/api/v1/files/{{.ID}}/preview/detail" alt="{{.Name}}">
<a href="/api/v1/files/{{.ID}}/content">下载原图</a>
</main>
<footer>Powered by <a href="https://github.com/helantianshen/FluxVault">FluxVault</a></footer>
</html>`))

// ShareImage 渲染公开图片的独立分享页面，图片正文由预览接口提供。
func (h *Handler) ShareImage(c *gin.Context) {
	id := DecodeShortCode(c.Param("code"))
	if id == "" {
		httpx.Error(c, fault.NotFound())
		return
	}
	f, _, err := h.service.Download(c.Request.Context(), identity.Principal{}, id, "proxy")
	if err != nil {
		httpx.Error(c, err)
		return
	}
	switch f.ContentType {
	case "image/jpeg", "image/png", "image/gif", "image/webp", "image/bmp":
	default:
		httpx.Error(c, fault.NotFound())
		return
	}
	var html bytes.Buffer
	if err := imageSharePage.Execute(&html, f); err != nil {
		httpx.Error(c, err)
		return
	}
	c.Header("Content-Security-Policy", "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
	c.Data(http.StatusOK, "text/html; charset=utf-8", html.Bytes())
}
