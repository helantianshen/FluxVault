package file

import (
	"bytes"
	"encoding/base64"
	"fmt"
	"html/template"
	"net/http"
	"path/filepath"
	"strings"
	"time"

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
:root{--bg:#f2f5f9;--text:#21334e;--muted:#536983;--card:#fff;--line:#dbe4ef;--accent:#1749a3;--sub:#e5edf7}
:root[data-theme="dark"]{--bg:#0d1117;--text:#e6edf3;--muted:#8b949e;--card:#161b22;--line:#283345;--accent:#58a6ff;--sub:#1f2733}
@media(prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#0d1117;--text:#e6edf3;--muted:#8b949e;--card:#161b22;--line:#283345;--accent:#58a6ff;--sub:#1f2733}}
body{margin:0;min-height:100vh;display:grid;grid-template-rows:1fr auto;background:var(--bg);color:var(--text);font:16px system-ui,sans-serif}
main,footer{box-sizing:border-box;width:min(100%,1040px);margin:auto;padding:20px 24px;text-align:center}
.top{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:10px}
h1{font-size:1.15rem;margin:0;overflow-wrap:anywhere}
.theme-sw{display:inline-flex;gap:2px;padding:2px;border:1px solid var(--line);border-radius:8px;background:var(--sub)}
.theme-sw button{border:0;background:transparent;color:var(--muted);font:inherit;font-size:12px;padding:4px 9px;border-radius:6px;cursor:pointer}
.theme-sw button.on{background:var(--card);color:var(--text)}
.stage{position:relative;overflow:hidden;margin:14px auto;border-radius:10px;touch-action:none;user-select:none;cursor:grab;background:var(--card);border:1px solid var(--line);padding:12px}
.stage.dragging{cursor:grabbing}
.stage img{display:block;min-width:min(55vw,560px);min-height:min(45vh,420px);max-width:100%;max-height:74vh;object-fit:contain;margin:0 auto;border-radius:8px;transform-origin:center center;will-change:transform}
.hint{font-size:.82rem;color:var(--muted);margin:0 0 10px}
a{color:var(--accent);text-decoration:none}footer{font-size:.875rem;color:var(--muted)}
</style>
<main>
<div class="top">
<h1>{{.Name}}</h1>
<div class="theme-sw" role="group" aria-label="主题切换"><button type="button" data-t="light">亮色</button><button type="button" data-t="dark">深色</button><button type="button" data-t="system">跟随系统</button></div>
</div>
<div class="stage" id="stage"><img id="img" src="/api/v1/files/{{.ID}}/preview/detail" alt="{{.Name}}" draggable="false"></div>
<p class="hint">滚轮缩放 · 按住拖动 · 双击重置（<span id="zoom">100%</span>）</p>
<a href="/api/v1/files/{{.ID}}/content" download="{{.Name}}">下载原图</a>
</main>
<footer>Powered by <a href="https://github.com/helantianshen/FluxVault">FluxVault</a></footer>
<script data-cfasync="false">
(()=>{const rEl=document.documentElement,K="fluxvault.share.theme",btns=document.querySelectorAll(".theme-sw button");function apply(m){if(m==="light"||m==="dark"){rEl.dataset.theme=m}else{delete rEl.dataset.theme;m="system"}try{localStorage.setItem(K,m)}catch{}btns.forEach(b=>b.classList.toggle("on",b.dataset.t===m))}let saved="system";try{saved=localStorage.getItem(K)||"system"}catch{}apply(saved);btns.forEach(b=>b.addEventListener("click",()=>apply(b.dataset.t)));const s=document.getElementById("stage"),i=document.getElementById("img"),z=document.getElementById("zoom");let k=1,x=0,y=0,d=null;function r(){i.style.transform="translate("+x+"px,"+y+"px) scale("+k+")";z.textContent=Math.round(k*100)+"%"}s.addEventListener("wheel",e=>{e.preventDefault();k=Math.min(8,Math.max(.5,+(k*(e.deltaY<0?1.15:1/1.15)).toFixed(3)));r()},{passive:false});s.addEventListener("pointerdown",e=>{if(e.button!==0)return;e.preventDefault();s.setPointerCapture(e.pointerId);s.classList.add("dragging");d={x:e.clientX,y:e.clientY,ox:x,oy:y}});s.addEventListener("pointermove",e=>{if(!d)return;x=d.ox+(e.clientX-d.x);y=d.oy+(e.clientY-d.y);r()});function up(e){if(!d)return;d=null;s.classList.remove("dragging");if(e&&s.hasPointerCapture(e.pointerId))s.releasePointerCapture(e.pointerId)}s.addEventListener("pointerup",up);s.addEventListener("pointercancel",up);s.addEventListener("dblclick",()=>{if(k!==1||x!==0||y!==0){k=1;x=0;y=0}else{k=2}r()})})();
</script>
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
	c.Header("Content-Security-Policy", "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
	c.Data(http.StatusOK, "text/html; charset=utf-8", html.Bytes())
}

var gallerySharePage = template.Must(template.New("gallery-share").Parse(`<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{{if .Title}}{{.Title}}{{else}}文件分享（{{len .Items}} 个文件）{{end}} · FluxVault</title>
<style>
:root{--bg:#f2f5f9;--text:#21334e;--muted:#536983;--card:#fff;--line:#dbe4ef;--accent:#1749a3;--sub:#e5edf7}
:root[data-theme="dark"]{--bg:#0d1117;--text:#e6edf3;--muted:#8b949e;--card:#161b22;--line:#283345;--accent:#58a6ff;--sub:#1f2733}
@media(prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#0d1117;--text:#e6edf3;--muted:#8b949e;--card:#161b22;--line:#283345;--accent:#58a6ff;--sub:#1f2733}}
body{margin:0;min-height:100vh;display:grid;grid-template-rows:1fr auto;background:var(--bg);color:var(--text);font:15px system-ui,sans-serif}
main,footer{box-sizing:border-box;width:min(100%,1120px);margin:0 auto;padding:24px}
.head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:18px}
h1{font-size:1.2rem;margin:0}
.head-actions{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.btn-dl{border:1px solid var(--line);background:var(--card);color:var(--text);font:inherit;font-size:13px;font-weight:500;padding:6px 12px;border-radius:8px;cursor:pointer}
.btn-dl:hover{border-color:var(--accent);color:var(--accent)}
.theme-sw{display:inline-flex;gap:2px;padding:2px;border:1px solid var(--line);border-radius:8px;background:var(--sub)}
.theme-sw button{border:0;background:transparent;color:var(--muted);font:inherit;font-size:12px;padding:4px 9px;border-radius:6px;cursor:pointer}
.theme-sw button.on{background:var(--card);color:var(--text)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:16px}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px;display:flex;flex-direction:column;gap:8px}
.thumb{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:6px;cursor:pointer;background:var(--sub)}
.file-cover{width:100%;aspect-ratio:4/3;border-radius:6px;background:var(--sub);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;color:var(--muted)}
.ext-badge{display:inline-block;padding:4px 10px;border-radius:6px;background:var(--card);border:1px solid var(--line);color:var(--text);font-size:13px;font-weight:600;letter-spacing:.04em}
.file-size{font-size:12px;color:var(--muted)}
.name{font-size:13px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.meta{display:flex;justify-content:space-between;align-items:center;font-size:12px;color:var(--muted)}
a{color:var(--accent);text-decoration:none}
.modal{position:fixed;inset:0;background:rgba(15,23,42,.88);display:none;flex-direction:column;align-items:center;justify-content:center;padding:20px;z-index:50}
.modal.open{display:flex}
.stage{position:relative;max-width:92vw;max-height:78vh;overflow:hidden;touch-action:none;user-select:none;cursor:grab}
.stage.dragging{cursor:grabbing}
.stage img{display:block;min-width:min(62vw,640px);min-height:min(50vh,460px);max-width:92vw;max-height:78vh;object-fit:contain;border-radius:8px;transform-origin:center center;will-change:transform}
.bar{margin-top:12px;color:#e2e8f0;font-size:13px;display:flex;gap:14px;align-items:center;flex-wrap:wrap;justify-content:center}
.bar button{border:1px solid rgba(255,255,255,.25);background:rgba(255,255,255,.1);color:#fff;padding:4px 12px;border-radius:6px;cursor:pointer}
.bar a{color:#93c5fd}
footer{font-size:.875rem;color:var(--muted);text-align:center}
</style>
<main>
<div class="head">
<div>
<h1>{{if .Title}}{{.Title}}{{else}}共分享 {{len .Items}} 个文件{{end}}</h1>
{{if .ExpiresLabel}}<div style="font-size:12px;color:var(--muted);margin-top:4px">{{.ExpiresLabel}}</div>{{end}}
</div>
<div class="head-actions">
<button type="button" class="btn-dl" id="dlall">一键下载全部</button>
<div class="theme-sw" role="group" aria-label="主题切换"><button type="button" data-t="light">亮色</button><button type="button" data-t="dark">深色</button><button type="button" data-t="system">跟随系统</button></div>
</div>
</div>
<div class="grid">
{{range .Items}}
<div class="card" data-dl-id="{{.ID}}" data-dl-name="{{.Name}}">
{{if .IsImage}}
<img class="thumb" src="/api/v1/files/{{.ID}}/preview/detail" alt="{{.Name}}" data-id="{{.ID}}" data-name="{{.Name}}">
<div class="name" title="{{.Name}}">{{.Name}}</div>
<div class="meta"><span>点击放大 · {{.SizeText}}</span><a href="/api/v1/files/{{.ID}}/content" download="{{.Name}}">下载原图</a></div>
{{else if .IsVideo}}
<video class="thumb vthumb" muted preload="metadata" playsinline src="/api/v1/files/{{.ID}}/content#t=0.5" data-id="{{.ID}}" data-name="{{.Name}}"></video>
<div class="name" title="{{.Name}}">{{.Name}}</div>
<div class="meta"><span>点击播放 · {{.SizeText}}</span><a href="/api/v1/files/{{.ID}}/content" download="{{.Name}}">下载视频</a></div>
{{else}}
<div class="file-cover"><span class="ext-badge">{{.ExtLabel}}</span><span class="file-size">{{.SizeText}}</span></div>
<div class="name" title="{{.Name}}">{{.Name}}</div>
<div class="meta"><span>{{.ExtLabel}} 文件</span><a href="/api/v1/files/{{.ID}}/content" download="{{.Name}}">下载文件</a></div>
{{end}}
</div>
{{end}}
</div>
</main>
<div class="modal" id="modal">
<div class="stage" id="stage"><img id="mimg" alt="" draggable="false"></div>
<video id="mvid" controls autoplay playsinline style="display:none;max-width:92vw;max-height:78vh;border-radius:8px;background:#000"></video>
<div class="bar">
<span id="mname"></span>
<span id="mzoom">100%</span>
<a id="mdl" href="#">下载原文件</a>
<button type="button" id="mclose">关闭</button>
</div>
</div>
<footer>Powered by <a href="https://github.com/helantianshen/FluxVault">FluxVault</a></footer>
<script data-cfasync="false">
(()=>{const rEl=document.documentElement,K="fluxvault.share.theme",btns=document.querySelectorAll(".theme-sw button");function apply(m){if(m==="light"||m==="dark"){rEl.dataset.theme=m}else{delete rEl.dataset.theme;m="system"}try{localStorage.setItem(K,m)}catch{}btns.forEach(b=>b.classList.toggle("on",b.dataset.t===m))}let saved="system";try{saved=localStorage.getItem(K)||"system"}catch{}apply(saved);btns.forEach(b=>b.addEventListener("click",()=>apply(b.dataset.t)));const cards=[...document.querySelectorAll(".card[data-dl-id]")],thumbs=[...document.querySelectorAll("img.thumb")],vthumbs=[...document.querySelectorAll("video.vthumb")],dlBtn=document.getElementById("dlall");dlBtn.addEventListener("click",async()=>{if(!cards.length)return;dlBtn.disabled=true;for(let idx=0;idx<cards.length;idx++){const c=cards[idx];dlBtn.textContent="正在下载 ("+(idx+1)+"/"+cards.length+")...";const a=document.createElement("a");a.href="/api/v1/files/"+c.dataset.dlId+"/content";a.download=c.dataset.dlName||"";document.body.appendChild(a);a.click();a.remove();await new Promise(ok=>setTimeout(ok,260))}dlBtn.disabled=false;dlBtn.textContent="一键下载全部"});const m=document.getElementById("modal"),s=document.getElementById("stage"),i=document.getElementById("mimg"),v=document.getElementById("mvid"),z=document.getElementById("mzoom"),n=document.getElementById("mname"),dl=document.getElementById("mdl");let k=1,x=0,y=0,d=null;function r(){i.style.transform="translate("+x+"px,"+y+"px) scale("+k+")";z.textContent=Math.round(k*100)+"%"}function closeModal(){m.classList.remove("open");v.pause();v.removeAttribute("src");v.style.display="none";s.style.display=""}thumbs.forEach(t=>t.addEventListener("click",()=>{v.pause();v.style.display="none";s.style.display="";z.style.display="";i.src=t.src;n.textContent=t.dataset.name||"";dl.href="/api/v1/files/"+t.dataset.id+"/content";dl.download=t.dataset.name||"";k=1;x=0;y=0;r();m.classList.add("open")}));vthumbs.forEach(vt=>vt.addEventListener("click",()=>{s.style.display="none";z.style.display="none";v.style.display="block";v.src="/api/v1/files/"+vt.dataset.id+"/content";n.textContent=vt.dataset.name||"";dl.href="/api/v1/files/"+vt.dataset.id+"/content";dl.download=vt.dataset.name||"";m.classList.add("open")}));document.getElementById("mclose").addEventListener("click",closeModal);m.addEventListener("click",e=>{if(e.target===m)closeModal()});s.addEventListener("wheel",e=>{e.preventDefault();k=Math.min(8,Math.max(.5,+(k*(e.deltaY<0?1.15:1/1.15)).toFixed(3)));r()},{passive:false});s.addEventListener("pointerdown",e=>{if(e.button!==0)return;e.preventDefault();s.setPointerCapture(e.pointerId);s.classList.add("dragging");d={x:e.clientX,y:e.clientY,ox:x,oy:y}});s.addEventListener("pointermove",e=>{if(!d)return;x=d.ox+(e.clientX-d.x);y=d.oy+(e.clientY-d.y);r()});function up(e){if(!d)return;d=null;s.classList.remove("dragging");if(e&&s.hasPointerCapture(e.pointerId))s.releasePointerCapture(e.pointerId)}s.addEventListener("pointerup",up);s.addEventListener("pointercancel",up);s.addEventListener("dblclick",()=>{if(k!==1||x!==0||y!==0){k=1;x=0;y=0}else{k=2}r()})})();
</script>
</html>`))

type galleryItem struct {
	ID       string
	Name     string
	SizeText string
	ExtLabel string
	IsImage  bool
	IsVideo  bool
}

func formatShareBytes(size int64) string {
	switch {
	case size >= 1<<30:
		return fmt.Sprintf("%.2f GiB", float64(size)/float64(1<<30))
	case size >= 1<<20:
		return fmt.Sprintf("%.2f MiB", float64(size)/float64(1<<20))
	case size >= 1<<10:
		return fmt.Sprintf("%.1f KiB", float64(size)/float64(1<<10))
	default:
		return fmt.Sprintf("%d B", size)
	}
}

func buildGalleryItem(f File, allowVideoPlay bool) galleryItem {
	isImg := false
	switch f.ContentType {
	case "image/jpeg", "image/png", "image/gif", "image/webp", "image/bmp":
		isImg = true
	}
	ext := strings.TrimPrefix(strings.ToUpper(filepath.Ext(f.Name)), ".")
	if ext == "" {
		ext = "FILE"
	}
	isVid := false
	if allowVideoPlay {
		isVid = strings.HasPrefix(f.ContentType, "video/")
		switch ext {
		case "MP4", "WEBM", "MOV", "M4V", "OGG":
			isVid = true
		}
	}
	return galleryItem{
		ID:       f.ID,
		Name:     f.Name,
		SizeText: formatShareBytes(f.Size),
		ExtLabel: ext,
		IsImage:  isImg,
		IsVideo:  isVid,
	}
}

type galleryPageData struct {
	Title        string
	ExpiresLabel string
	Items        []galleryItem
}

var shareClosedPage = template.Must(template.New("share-closed").Parse(`<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{{.Title}} · FluxVault</title>
<style>
:root{--bg:#f2f5f9;--text:#21334e;--muted:#536983;--card:#fff;--line:#dbe4ef}
@media(prefers-color-scheme:dark){:root{--bg:#0d1117;--text:#e6edf3;--muted:#8b949e;--card:#161b22;--line:#283345}}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--text);font:15px system-ui,sans-serif;padding:24px}
.box{max-width:420px;width:100%;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:28px;text-align:center}
h1{font-size:1.15rem;margin:0 0 8px}
p{margin:0;color:var(--muted);font-size:14px}
</style>
<div class="box"><h1>{{.Title}}</h1><p>{{.Message}}</p></div>
</html>`))

// ShareGallery 渲染多个公开文件（图片及其他文件）的聚合分享页面，或按受管分享短码校验有效期并展示。
func (h *Handler) ShareGallery(c *gin.Context) {
	param := c.Param("codes")
	var ids []string
	var title string
	var expiresLabel string
	allowVideoPlay := true
	if !strings.ContainsAny(param, ".,") && DecodeShortCode(param) == "" {
		share, err := h.service.GetPublicShareByCode(c.Request.Context(), param)
		if err != nil {
			httpx.Error(c, err)
			return
		}
		status := share.Status(time.Now().UTC())
		if status == "revoked" || status == "expired" {
			msgTitle := "分享已停止"
			msgBody := "该分享链接已被创建者停止访问。"
			if status == "expired" {
				msgTitle = "分享已过期"
				msgBody = "该分享链接已超过有效期。"
			}
			var closed bytes.Buffer
			_ = shareClosedPage.Execute(&closed, struct{ Title, Message string }{msgTitle, msgBody})
			c.Header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
			c.Data(http.StatusNotFound, "text/html; charset=utf-8", closed.Bytes())
			return
		}
		ids = share.FileIDs
		title = share.Title
		allowVideoPlay = share.AllowVideoPlay
		if share.ExpiresAt != nil {
			expiresLabel = "有效期至 " + share.ExpiresAt.Local().Format("2006-01-02 15:04")
		} else {
			expiresLabel = "永久有效"
		}
	} else {
		raw := strings.FieldsFunc(param, func(r rune) bool { return r == '.' || r == ',' })
		if len(raw) == 0 || len(raw) > 50 {
			httpx.Error(c, fault.NotFound())
			return
		}
		for _, code := range raw {
			if id := DecodeShortCode(code); id != "" {
				ids = append(ids, id)
			}
		}
	}
	items := make([]galleryItem, 0, len(ids))
	seen := make(map[string]struct{}, len(ids))
	for _, id := range ids {
		if _, dup := seen[id]; dup {
			continue
		}
		f, _, err := h.service.Download(c.Request.Context(), identity.Principal{}, id, "proxy")
		if err != nil {
			continue
		}
		seen[id] = struct{}{}
		items = append(items, buildGalleryItem(f, allowVideoPlay))
	}
	if len(items) == 0 {
		httpx.Error(c, fault.NotFound())
		return
	}
	var html bytes.Buffer
	if err := gallerySharePage.Execute(&html, galleryPageData{Title: title, ExpiresLabel: expiresLabel, Items: items}); err != nil {
		httpx.Error(c, err)
		return
	}
	c.Header("Content-Security-Policy", "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
	c.Data(http.StatusOK, "text/html; charset=utf-8", html.Bytes())
}
