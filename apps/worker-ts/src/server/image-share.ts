import { notFound } from "../fault";
import type { Files } from "../modules/file/service";
import { anonymous } from "../modules/identity/model";

export async function imageShare(files: Files, id: string) {
  const { file } = await files.download(anonymous, id, "proxy");
  if (
    ![
      "image/jpeg",
      "image/png",
      "image/gif",
      "image/webp",
      "image/bmp",
    ].includes(file.contentType)
  )
    throw notFound();
  const name = file.name
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
  return new Response(
    `<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${name} · FluxVault</title>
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
<h1>${name}</h1>
<div class="theme-sw" role="group" aria-label="主题切换"><button type="button" data-t="light">亮色</button><button type="button" data-t="dark">深色</button><button type="button" data-t="system">跟随系统</button></div>
</div>
<div class="stage" id="stage"><img id="img" src="/api/v1/files/${id}/preview/detail" alt="${name}" draggable="false"></div>
<p class="hint">滚轮缩放 · 按住拖动 · 双击重置（<span id="zoom">100%</span>）</p>
<a href="/api/v1/files/${id}/content" download="${name}">下载原图</a>
</main>
<footer>Powered by <a href="https://github.com/helantianshen/FluxVault">FluxVault</a></footer>
<script data-cfasync="false">
(()=>{const rEl=document.documentElement,K="fluxvault.share.theme",btns=document.querySelectorAll(".theme-sw button");function apply(m){if(m==="light"||m==="dark"){rEl.dataset.theme=m}else{delete rEl.dataset.theme;m="system"}try{localStorage.setItem(K,m)}catch{}btns.forEach(b=>b.classList.toggle("on",b.dataset.t===m))}let saved="system";try{saved=localStorage.getItem(K)||"system"}catch{}apply(saved);btns.forEach(b=>b.addEventListener("click",()=>apply(b.dataset.t)));const s=document.getElementById("stage"),i=document.getElementById("img"),z=document.getElementById("zoom");let k=1,x=0,y=0,d=null;function r(){i.style.transform="translate("+x+"px,"+y+"px) scale("+k+")";z.textContent=Math.round(k*100)+"%"}s.addEventListener("wheel",e=>{e.preventDefault();k=Math.min(8,Math.max(.5,+(k*(e.deltaY<0?1.15:1/1.15)).toFixed(3)));r()},{passive:false});s.addEventListener("pointerdown",e=>{if(e.button!==0)return;e.preventDefault();s.setPointerCapture(e.pointerId);s.classList.add("dragging");d={x:e.clientX,y:e.clientY,ox:x,oy:y}});s.addEventListener("pointermove",e=>{if(!d)return;x=d.ox+(e.clientX-d.x);y=d.oy+(e.clientY-d.y);r()});function up(e){if(!d)return;d=null;s.classList.remove("dragging");if(e&&s.hasPointerCapture(e.pointerId))s.releasePointerCapture(e.pointerId)}s.addEventListener("pointerup",up);s.addEventListener("pointercancel",up);s.addEventListener("dblclick",()=>{if(k!==1||x!==0||y!==0){k=1;x=0;y=0}else{k=2}r()})})();
</script>
</html>`,
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy":
          "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}

const IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/bmp",
]);

function escapeHtml(raw: string) {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatShareBytes(size: number) {
  if (size >= 1 << 30) return `${(size / (1 << 30)).toFixed(2)} GiB`;
  if (size >= 1 << 20) return `${(size / (1 << 20)).toFixed(2)} MiB`;
  if (size >= 1 << 10) return `${(size / (1 << 10)).toFixed(1)} KiB`;
  return `${size} B`;
}

export function shareClosedResponse(title: string, message: string) {
  return new Response(
    `<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} · FluxVault</title>
<style>
:root{--bg:#f2f5f9;--text:#21334e;--muted:#536983;--card:#fff;--line:#dbe4ef}
@media(prefers-color-scheme:dark){:root{--bg:#0d1117;--text:#e6edf3;--muted:#8b949e;--card:#161b22;--line:#283345}}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--text);font:15px system-ui,sans-serif;padding:24px}
.box{max-width:420px;width:100%;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:28px;text-align:center}
h1{font-size:1.15rem;margin:0 0 8px}
p{margin:0;color:var(--muted);font-size:14px}
</style>
<div class="box"><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p></div>
</html>`,
    {
      status: 404,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy":
          "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}

export async function galleryShare(
  files: Files,
  ids: string[],
  meta?: { title?: string; expiresLabel?: string; allowVideoPlay?: boolean },
) {
  const items: Array<{
    id: string;
    name: string;
    isImage: boolean;
    isVideo: boolean;
    sizeText: string;
    extLabel: string;
  }> = [];
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) continue;
    try {
      const { file } = await files.download(anonymous, id, "proxy");
      seen.add(id);
      const dot = file.name.lastIndexOf(".");
      const extLabel =
        dot > 0 && dot < file.name.length - 1
          ? escapeHtml(file.name.slice(dot + 1).toUpperCase())
          : "FILE";
      const isVideo =
        (meta?.allowVideoPlay ?? true) &&
        (file.contentType.startsWith("video/") ||
          ["MP4", "WEBM", "MOV", "M4V", "OGG"].includes(extLabel));
      items.push({
        id: file.id,
        name: escapeHtml(file.name),
        isImage: IMAGE_TYPES.has(file.contentType),
        isVideo,
        sizeText: formatShareBytes(file.size),
        extLabel,
      });
    } catch {
      /* skip inaccessible or non-public items */
    }
  }
  if (!items.length) throw notFound();
  const cards = items
    .map((item) =>
      item.isImage
        ? `<div class="card" data-dl-id="${item.id}" data-dl-name="${item.name}">
<img class="thumb" src="/api/v1/files/${item.id}/preview/detail" alt="${item.name}" data-id="${item.id}" data-name="${item.name}">
<div class="name" title="${item.name}">${item.name}</div>
<div class="meta"><span>点击放大 · ${item.sizeText}</span><a href="/api/v1/files/${item.id}/content" download="${item.name}">下载原图</a></div>
</div>`
        : item.isVideo
          ? `<div class="card" data-dl-id="${item.id}" data-dl-name="${item.name}">
<video class="thumb vthumb" muted preload="metadata" playsinline src="/api/v1/files/${item.id}/content#t=0.5" data-id="${item.id}" data-name="${item.name}"></video>
<div class="name" title="${item.name}">${item.name}</div>
<div class="meta"><span>点击播放 · ${item.sizeText}</span><a href="/api/v1/files/${item.id}/content" download="${item.name}">下载视频</a></div>
</div>`
          : `<div class="card" data-dl-id="${item.id}" data-dl-name="${item.name}">
<div class="file-cover"><span class="ext-badge">${item.extLabel}</span><span class="file-size">${item.sizeText}</span></div>
<div class="name" title="${item.name}">${item.name}</div>
<div class="meta"><span>${item.extLabel} 文件</span><a href="/api/v1/files/${item.id}/content" download="${item.name}">下载文件</a></div>
</div>`,
    )
    .join("");
  const heading = meta?.title
    ? escapeHtml(meta.title)
    : `共分享 ${items.length} 个文件`;
  const expiresNote = meta?.expiresLabel
    ? `<div style="font-size:12px;color:var(--muted);margin-top:4px">${escapeHtml(meta.expiresLabel)}</div>`
    : "";
  return new Response(
    `<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${heading} · FluxVault</title>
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
<h1>${heading}</h1>
${expiresNote}
</div>
<div class="head-actions">
<button type="button" class="btn-dl" id="dlall">一键下载全部</button>
<div class="theme-sw" role="group" aria-label="主题切换"><button type="button" data-t="light">亮色</button><button type="button" data-t="dark">深色</button><button type="button" data-t="system">跟随系统</button></div>
</div>
</div>
<div class="grid">${cards}</div>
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
</html>`,
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy":
          "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}
