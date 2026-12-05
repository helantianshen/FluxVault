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
body{margin:0;min-height:100vh;display:grid;grid-template-rows:1fr auto;background:#f2f5f9;color:#21334e;font:16px system-ui,sans-serif}
main,footer{box-sizing:border-box;width:min(100%,1000px);margin:auto;padding:24px;text-align:center}
h1{font-size:1.25rem;overflow-wrap:anywhere}img{display:block;max-width:100%;max-height:72vh;margin:18px auto;border-radius:8px}
a{color:#1749a3}footer{font-size:.875rem;color:#536983} @media(prefers-color-scheme:dark){body{background:#111827;color:#edf2fa}a,footer{color:#a9c6fa}}
</style>
<main>
<h1>${name}</h1>
<img src="/api/v1/files/${id}/preview/detail" alt="${name}">
<a href="/api/v1/files/${id}/content">下载原图</a>
</main>
<footer>Powered by <a href="https://github.com/helantianshen/FluxVault">FluxVault</a></footer>
</html>`,
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy":
          "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}
