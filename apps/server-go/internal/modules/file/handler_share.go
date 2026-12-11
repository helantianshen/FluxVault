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
.stage{position:relative;overflow:hidden;margin:14px auto;border-radius:10px;touch-action:none;user-select:none;cursor:grab;background:var(--card);border:1px solid var(--line);padding:16px 16px 68px;min-height:260px;display:flex;align-items:center;justify-content:center}
.stage.dragging{cursor:grabbing}
.stage img{display:block;max-width:100%;max-height:74vh;object-fit:contain;margin:0 auto;border-radius:8px;transform-origin:center center;will-change:transform;transition:transform .16s ease}
.stage.dragging img{transition:none}
.stage.is-fs{position:fixed;inset:0;z-index:99;margin:0;padding:0;border:0;border-radius:0;background:#000;display:flex;flex-direction:column}
.stage.is-fs .vtop{display:flex}
.stage.is-fs .vwrap{flex:1;min-height:0;width:100%;display:flex;align-items:center;justify-content:center;overflow:hidden}
.stage.is-fs img{max-width:100vw;max-height:100dvh;border-radius:0;box-shadow:0 12px 48px rgba(0,0,0,.45)}
.vtop{display:none;align-items:center;justify-content:space-between;gap:12px;padding:12px 18px;width:100%;box-sizing:border-box;position:absolute;top:0;left:0;right:0;z-index:3;background:linear-gradient(180deg,rgba(0,0,0,.72),transparent);color:#e6edf3}
.vtop-title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px;font-weight:600;text-align:left}
.vtop-title small{margin-left:10px;font-size:12px;font-weight:400;color:#8b949e}
.vtop-actions{display:flex;gap:8px;flex-shrink:0;align-items:center}
.vtop-actions button,.vtop-actions a{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:36px;min-width:36px;padding:0 10px;border:1px solid rgba(255,255,255,.14);border-radius:999px;background:rgba(255,255,255,.08);color:#e6edf3;font:inherit;font-size:13px;cursor:pointer;text-decoration:none;box-sizing:border-box}
.vtop-actions button:hover,.vtop-actions a:hover{background:rgba(255,255,255,.18)}
.vtop-actions svg{width:18px;height:18px;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.vbar{position:absolute;bottom:14px;left:50%;transform:translateX(-50%);z-index:3;display:inline-flex;align-items:center;gap:6px;padding:6px 10px;border-radius:999px;background:rgba(30,36,46,.86);border:1px solid rgba(255,255,255,.12);box-shadow:0 10px 30px rgba(0,0,0,.4);backdrop-filter:blur(8px);color:#e6edf3;cursor:default}
.vbar button{display:inline-flex;align-items:center;justify-content:center;height:36px;min-width:36px;padding:0 10px;border:0;border-radius:999px;background:transparent;color:#e6edf3;font:inherit;font-size:13px;cursor:pointer;transition:background .15s ease}
.vbar button:hover{background:rgba(255,255,255,.18)}
.vbar svg{width:18px;height:18px;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.vbar-zoom{min-width:52px;text-align:center;font-size:13px;font-variant-numeric:tabular-nums;color:#c9d1d9}
.vbar-sep{width:1px;height:20px;background:rgba(255,255,255,.16);margin:0 4px}
.actions{display:flex;justify-content:center;align-items:center;gap:14px;flex-wrap:wrap;margin-top:4px}
.btn-orig{border:1px solid var(--line);background:var(--card);color:var(--text);font:inherit;font-size:13px;padding:5px 12px;border-radius:8px;cursor:pointer}
.btn-orig:hover{border-color:var(--accent);color:var(--accent)}
.hint{font-size:.82rem;color:var(--muted);margin:0 0 10px}
a{color:var(--accent);text-decoration:none}footer{font-size:.875rem;color:var(--muted)}
</style>
<main>
<div class="top">
<h1>{{.Name}}</h1>
<div class="theme-sw" role="group" aria-label="主题切换"><button type="button" data-t="light">亮色</button><button type="button" data-t="dark">深色</button><button type="button" data-t="system">跟随系统</button></div>
</div>
<div class="stage" id="stage"><div class="vtop"><span class="vtop-title" title="{{.Name}}">{{.Name}}<small id="vtag">预览图</small></span><div class="vtop-actions"><button type="button" id="origfs">查看原图</button><a href="/api/v1/files/{{.ID}}/content" download="{{.Name}}" title="下载原图" aria-label="下载原图"><svg viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg></a><button type="button" id="exfs" title="退出全屏 (Esc)" aria-label="退出全屏"><svg viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></svg></button></div></div><div class="vwrap"><img id="img" src="/api/v1/files/{{.ID}}/preview/detail" alt="{{.Name}}" draggable="false"></div><div class="vbar" id="vbar" role="toolbar" aria-label="图片操作"><button type="button" id="zout" title="缩小 (-)" aria-label="缩小"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3M8 11h6"/></svg></button><span class="vbar-zoom" id="zoom">100%</span><button type="button" id="zin" title="放大 (+)" aria-label="放大"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3M11 8v6M8 11h6"/></svg></button><span class="vbar-sep" aria-hidden="true"></span><button type="button" id="fs" title="全屏" aria-label="全屏"><svg viewBox="0 0 24 24"><path d="m15 3 6 0 0 6M9 21l-6 0 0-6M21 3l-7 7M3 21l7-7"/></svg></button><button type="button" id="rl" title="向左旋转 (Shift+R)" aria-label="向左旋转"><svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg></button><button type="button" id="rr" title="向右旋转 (R)" aria-label="向右旋转"><svg viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/></svg></button><span class="vbar-sep" aria-hidden="true"></span><button type="button" id="rst" title="重置 (0)">重置</button></div></div>
<p class="hint">滚轮缩放 · 按住拖动 · 双击重置 · 快捷键 + / - / 0 / R</p>
<div class="actions"><button type="button" class="btn-orig" id="orig">查看原图</button><a href="/api/v1/files/{{.ID}}/content" download="{{.Name}}">下载原图</a></div>
</main>
<footer>Powered by <a href="https://github.com/helantianshen/FluxVault">FluxVault</a></footer>
<script data-cfasync="false">
(()=>{const rEl=document.documentElement,K="fluxvault.share.theme",btns=document.querySelectorAll(".theme-sw button");function apply(m){if(m==="light"||m==="dark"){rEl.dataset.theme=m}else{delete rEl.dataset.theme;m="system"}try{localStorage.setItem(K,m)}catch{}btns.forEach(b=>b.classList.toggle("on",b.dataset.t===m))}let saved="system";try{saved=localStorage.getItem(K)||"system"}catch{}apply(saved);btns.forEach(b=>b.addEventListener("click",()=>apply(b.dataset.t)));const s=document.getElementById("stage"),i=document.getElementById("img"),z=document.getElementById("zoom"),vb=document.getElementById("vbar"),fsBtn=document.getElementById("fs"),origBtn=document.getElementById("orig"),origFsBtn=document.getElementById("origfs"),vtag=document.getElementById("vtag");let k=1,rot=0,x=0,y=0,d=null,fs=false,orig=false;const fsIcon='<svg viewBox="0 0 24 24"><path d="m15 3 6 0 0 6M9 21l-6 0 0-6M21 3l-7 7M3 21l7-7"/></svg>',exIcon='<svg viewBox="0 0 24 24"><path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/></svg>';function r(){i.style.transform="translate("+x+"px,"+y+"px) rotate("+rot+"deg) scale("+k+")";z.textContent=Math.round(k*100)+"%"}function zoomBy(f,cx,cy){var nk=Math.min(8,Math.max(.25,+(k*f).toFixed(3)));if(nk===k)return;var ratio=nk/k;if(cx!==undefined&&cy!==undefined){var b=s.getBoundingClientRect(),dx=cx-(b.left+b.width/2),dy=cy-(b.top+b.height/2);x=dx-ratio*(dx-x);y=dy-ratio*(dy-y)}else{x*=ratio;y*=ratio}k=nk;r()}function resetAll(){k=1;rot=0;x=0;y=0;r()}function toggleOrig(){orig=!orig;i.src=orig?"/api/v1/files/{{.ID}}/content":"/api/v1/files/{{.ID}}/preview/detail";const txt=orig?"查看预览图":"查看原图";origBtn.textContent=txt;origFsBtn.textContent=txt;vtag.textContent=orig?"原图":"预览图"}function setFs(on){fs=on;s.classList.toggle("is-fs",fs);fsBtn.innerHTML=fs?exIcon:fsIcon;fsBtn.title=fs?"退出全屏":"全屏";fsBtn.setAttribute("aria-label",fs?"退出全屏":"全屏")}function toggleFs(){const n=document.fullscreenElement||document.webkitFullscreenElement;if(n){if(document.exitFullscreen)document.exitFullscreen().catch(()=>{});else if(document.webkitExitFullscreen)document.webkitExitFullscreen();setFs(false);return}if(fs){setFs(false);return}setFs(true);if(s.requestFullscreen)s.requestFullscreen().catch(()=>{});else if(s.webkitRequestFullscreen)s.webkitRequestFullscreen()}document.addEventListener("fullscreenchange",()=>setFs(Boolean(document.fullscreenElement||document.webkitFullscreenElement)));document.addEventListener("webkitfullscreenchange",()=>setFs(Boolean(document.fullscreenElement||document.webkitFullscreenElement)));vb.addEventListener("pointerdown",e=>e.stopPropagation());vb.addEventListener("dblclick",e=>e.stopPropagation());vb.addEventListener("wheel",e=>e.stopPropagation(),{passive:true});document.querySelector(".vtop").addEventListener("pointerdown",e=>e.stopPropagation());document.getElementById("exfs").addEventListener("click",toggleFs);origFsBtn.addEventListener("click",toggleOrig);document.getElementById("zout").addEventListener("click",()=>zoomBy(1/1.25));document.getElementById("zin").addEventListener("click",()=>zoomBy(1.25));fsBtn.addEventListener("click",toggleFs);document.getElementById("rl").addEventListener("click",()=>{rot-=90;r()});document.getElementById("rr").addEventListener("click",()=>{rot+=90;r()});document.getElementById("rst").addEventListener("click",resetAll);origBtn.addEventListener("click",toggleOrig);s.addEventListener("wheel",e=>{e.preventDefault();zoomBy(e.deltaY<0?1.15:1/1.15,e.clientX,e.clientY)},{passive:false});s.addEventListener("pointerdown",e=>{if(e.button!==0)return;e.preventDefault();s.setPointerCapture(e.pointerId);s.classList.add("dragging");d={x:e.clientX,y:e.clientY,ox:x,oy:y}});s.addEventListener("pointermove",e=>{if(!d)return;x=d.ox+(e.clientX-d.x);y=d.oy+(e.clientY-d.y);r()});function up(e){if(!d)return;d=null;s.classList.remove("dragging");if(e&&s.hasPointerCapture(e.pointerId))s.releasePointerCapture(e.pointerId)}s.addEventListener("pointerup",up);s.addEventListener("pointercancel",up);s.addEventListener("dblclick",e=>{if(k!==1||rot!==0||x!==0||y!==0){resetAll()}else{zoomBy(2,e.clientX,e.clientY)}});window.addEventListener("keydown",e=>{if(e.key==="Escape"&&fs)toggleFs();else if(e.key==="+"||e.key==="=")zoomBy(1.2);else if(e.key==="-")zoomBy(1/1.2);else if(e.key==="0")resetAll();else if(e.key.toLowerCase()==="r"){rot+=e.shiftKey?-90:90;r()}})})();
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
	case "image/jpeg", "image/png", "image/gif", "image/webp", "image/bmp", "image/avif", "image/svg+xml", "image/x-icon":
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
.modal{position:fixed;inset:0;background:rgba(8,11,17,.92);color:#e6edf3;display:none;flex-direction:column;z-index:100}
.modal.open{display:flex}
.modal.is-fs{background:#000}
.mtop{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 18px;flex-shrink:0}
.modal.is-fs .mtop{position:absolute;top:0;left:0;right:0;z-index:2;background:linear-gradient(180deg,rgba(0,0,0,.72),transparent)}
.mtitle{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px;font-weight:600}
.mtitle small{margin-left:10px;font-size:12px;font-weight:400;color:#8b949e}
.mtop-actions{display:flex;gap:8px;flex-shrink:0;align-items:center}
.mtop-actions button,.mtop-actions a,.vbar button{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:36px;min-width:36px;padding:0 10px;border:1px solid rgba(255,255,255,.14);border-radius:999px;background:rgba(255,255,255,.08);color:#e6edf3;font:inherit;font-size:13px;cursor:pointer;text-decoration:none;box-sizing:border-box;transition:background .15s ease}
.vbar button{border:0;background:transparent}
.mtop-actions button:hover,.mtop-actions a:hover,.vbar button:hover{background:rgba(255,255,255,.18)}
.mtop-actions svg,.vbar svg{width:18px;height:18px;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.stage{position:relative;flex:1;min-height:0;display:flex;align-items:center;justify-content:center;overflow:hidden;touch-action:none;user-select:none}
.stage img{max-width:92vw;max-height:calc(100dvh - 150px);object-fit:contain;cursor:grab;transform-origin:center center;will-change:transform;box-shadow:0 12px 48px rgba(0,0,0,.45);transition:transform .16s ease}
.stage.dragging img{cursor:grabbing;transition:none}
.modal.is-fs .stage img{max-width:100vw;max-height:100dvh}
.vbar{display:flex;align-items:center;justify-content:center;gap:6px;margin:12px auto 18px;padding:6px 10px;border-radius:999px;background:rgba(30,36,46,.86);border:1px solid rgba(255,255,255,.12);box-shadow:0 10px 30px rgba(0,0,0,.4);backdrop-filter:blur(8px);flex-shrink:0}
.modal.is-fs .vbar{position:absolute;bottom:18px;left:50%;transform:translateX(-50%);z-index:2;margin:0}
.vbar-zoom{min-width:52px;text-align:center;font-size:13px;font-variant-numeric:tabular-nums;color:#c9d1d9}
.vbar-sep{width:1px;height:20px;background:rgba(255,255,255,.16);margin:0 4px}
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
<div class="mtop">
<span class="mtitle"><span id="mname"></span><small id="mtag">预览图</small></span>
<div class="mtop-actions">
<button type="button" id="morig" style="display:none">查看原图</button>
<a id="mdl" href="#" title="下载原文件" aria-label="下载原文件"><svg viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg></a>
<button type="button" id="mclose" title="关闭 (Esc)" aria-label="关闭"><svg viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></svg></button>
</div>
</div>
<div class="stage" id="stage"><img id="mimg" alt="" draggable="false"><video id="mvid" controls autoplay playsinline style="display:none;max-width:92vw;max-height:calc(100dvh - 120px);border-radius:8px;background:#000"></video></div>
<div class="vbar" id="vbar" role="toolbar" aria-label="图片操作"><button type="button" id="zout" title="缩小 (-)" aria-label="缩小"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3M8 11h6"/></svg></button><span class="vbar-zoom" id="mzoom">100%</span><button type="button" id="zin" title="放大 (+)" aria-label="放大"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3M11 8v6M8 11h6"/></svg></button><span class="vbar-sep" aria-hidden="true"></span><button type="button" id="fs" title="全屏" aria-label="全屏"><svg viewBox="0 0 24 24"><path d="m15 3 6 0 0 6M9 21l-6 0 0-6M21 3l-7 7M3 21l7-7"/></svg></button><button type="button" id="rl" title="向左旋转 (Shift+R)" aria-label="向左旋转"><svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg></button><button type="button" id="rr" title="向右旋转 (R)" aria-label="向右旋转"><svg viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/></svg></button><span class="vbar-sep" aria-hidden="true"></span><button type="button" id="rst" title="重置 (0)">重置</button></div>
</div>
<footer>Powered by <a href="https://github.com/helantianshen/FluxVault">FluxVault</a></footer>
<script data-cfasync="false">
(()=>{const rEl=document.documentElement,K="fluxvault.share.theme",btns=document.querySelectorAll(".theme-sw button");function apply(m){if(m==="light"||m==="dark"){rEl.dataset.theme=m}else{delete rEl.dataset.theme;m="system"}try{localStorage.setItem(K,m)}catch{}btns.forEach(b=>b.classList.toggle("on",b.dataset.t===m))}let saved="system";try{saved=localStorage.getItem(K)||"system"}catch{}apply(saved);btns.forEach(b=>b.addEventListener("click",()=>apply(b.dataset.t)));const cards=[...document.querySelectorAll(".card[data-dl-id]")],thumbs=[...document.querySelectorAll("img.thumb")],vthumbs=[...document.querySelectorAll("video.vthumb")],dlBtn=document.getElementById("dlall");dlBtn.addEventListener("click",async()=>{if(!cards.length)return;dlBtn.disabled=true;for(let idx=0;idx<cards.length;idx++){const c=cards[idx];dlBtn.textContent="正在下载 ("+(idx+1)+"/"+cards.length+")...";const a=document.createElement("a");a.href="/api/v1/files/"+c.dataset.dlId+"/content";a.download=c.dataset.dlName||"";document.body.appendChild(a);a.click();a.remove();await new Promise(ok=>setTimeout(ok,260))}dlBtn.disabled=false;dlBtn.textContent="一键下载全部"});const m=document.getElementById("modal"),s=document.getElementById("stage"),i=document.getElementById("mimg"),v=document.getElementById("mvid"),vb=document.getElementById("vbar"),z=document.getElementById("mzoom"),n=document.getElementById("mname"),tag=document.getElementById("mtag"),dl=document.getElementById("mdl"),fsBtn=document.getElementById("fs"),origBtn=document.getElementById("morig");let k=1,rot=0,x=0,y=0,d=null,fs=false,curId="",orig=false,bgDown=false;const fsIcon='<svg viewBox="0 0 24 24"><path d="m15 3 6 0 0 6M9 21l-6 0 0-6M21 3l-7 7M3 21l7-7"/></svg>',exIcon='<svg viewBox="0 0 24 24"><path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/></svg>';function r(){i.style.transform="translate("+x+"px,"+y+"px) rotate("+rot+"deg) scale("+k+")";z.textContent=Math.round(k*100)+"%"}function zoomBy(f,cx,cy){var nk=Math.min(8,Math.max(.25,+(k*f).toFixed(3)));if(nk===k)return;var ratio=nk/k;if(cx!==undefined&&cy!==undefined){var b=s.getBoundingClientRect(),dx=cx-(b.left+b.width/2),dy=cy-(b.top+b.height/2);x=dx-ratio*(dx-x);y=dy-ratio*(dy-y)}else{x*=ratio;y*=ratio}k=nk;r()}function resetAll(){k=1;rot=0;x=0;y=0;r()}function setFs(on){fs=on;m.classList.toggle("is-fs",fs);fsBtn.innerHTML=fs?exIcon:fsIcon;fsBtn.title=fs?"退出全屏":"全屏";fsBtn.setAttribute("aria-label",fs?"退出全屏":"全屏")}function toggleFs(){const ne=document.fullscreenElement||document.webkitFullscreenElement;if(ne){if(document.exitFullscreen)document.exitFullscreen().catch(()=>{});else if(document.webkitExitFullscreen)document.webkitExitFullscreen();setFs(false);return}if(fs){setFs(false);return}setFs(true);if(m.requestFullscreen)m.requestFullscreen().catch(()=>{});else if(m.webkitRequestFullscreen)m.webkitRequestFullscreen()}document.addEventListener("fullscreenchange",()=>setFs(Boolean(document.fullscreenElement||document.webkitFullscreenElement)));document.addEventListener("webkitfullscreenchange",()=>setFs(Boolean(document.fullscreenElement||document.webkitFullscreenElement)));function closeModal(){if(fs)toggleFs();m.classList.remove("open");v.pause();v.removeAttribute("src");v.style.display="none";i.style.display=""}thumbs.forEach(t=>t.addEventListener("click",()=>{v.pause();v.style.display="none";i.style.display="block";vb.style.display="flex";origBtn.style.display="inline-flex";tag.style.display="inline";curId=t.dataset.id||"";orig=false;origBtn.textContent="查看原图";tag.textContent="预览图";i.src=t.src;n.textContent=t.dataset.name||"";dl.href="/api/v1/files/"+curId+"/content";dl.download=t.dataset.name||"";resetAll();m.classList.add("open")}));vthumbs.forEach(vt=>vt.addEventListener("click",()=>{i.style.display="none";vb.style.display="none";origBtn.style.display="none";tag.style.display="none";v.style.display="block";v.src="/api/v1/files/"+vt.dataset.id+"/content";n.textContent=vt.dataset.name||"";dl.href="/api/v1/files/"+vt.dataset.id+"/content";dl.download=vt.dataset.name||"";m.classList.add("open")}));origBtn.addEventListener("click",()=>{if(!curId)return;orig=!orig;i.src=orig?"/api/v1/files/"+curId+"/content":"/api/v1/files/"+curId+"/preview/detail";origBtn.textContent=orig?"查看预览图":"查看原图";tag.textContent=orig?"原图":"预览图"});document.getElementById("zout").addEventListener("click",()=>zoomBy(1/1.25));document.getElementById("zin").addEventListener("click",()=>zoomBy(1.25));fsBtn.addEventListener("click",toggleFs);document.getElementById("rl").addEventListener("click",()=>{rot-=90;r()});document.getElementById("rr").addEventListener("click",()=>{rot+=90;r()});document.getElementById("rst").addEventListener("click",resetAll);document.getElementById("mclose").addEventListener("click",closeModal);s.addEventListener("click",e=>{const fromBg=bgDown;bgDown=false;if(fromBg&&e.target===s)closeModal()});s.addEventListener("wheel",e=>{if(i.style.display==="none")return;e.preventDefault();zoomBy(e.deltaY<0?1.15:1/1.15,e.clientX,e.clientY)},{passive:false});s.addEventListener("pointerdown",e=>{bgDown=e.target===s;if(e.button!==0||e.target===s||i.style.display==="none")return;e.preventDefault();s.setPointerCapture(e.pointerId);s.classList.add("dragging");d={x:e.clientX,y:e.clientY,ox:x,oy:y}});s.addEventListener("pointermove",e=>{if(!d)return;x=d.ox+(e.clientX-d.x);y=d.oy+(e.clientY-d.y);r()});function up(e){if(!d)return;d=null;s.classList.remove("dragging");if(e&&s.hasPointerCapture(e.pointerId))s.releasePointerCapture(e.pointerId)}s.addEventListener("pointerup",up);s.addEventListener("pointercancel",up);s.addEventListener("dblclick",e=>{if(i.style.display==="none"||e.target===s)return;if(k!==1||rot!==0||x!==0||y!==0){resetAll()}else{zoomBy(2,e.clientX,e.clientY)}});window.addEventListener("keydown",e=>{if(!m.classList.contains("open"))return;if(e.key==="Escape"){if(fs)toggleFs();else closeModal()}else if(i.style.display==="none"){return}else if(e.key==="+"||e.key==="=")zoomBy(1.2);else if(e.key==="-")zoomBy(1/1.2);else if(e.key==="0")resetAll();else if(e.key.toLowerCase()==="r"){rot+=e.shiftKey?-90:90;r()}})})();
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
	case "image/jpeg", "image/png", "image/gif", "image/webp", "image/bmp", "image/avif", "image/svg+xml", "image/x-icon":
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
