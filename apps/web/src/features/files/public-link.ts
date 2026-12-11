import type { VaultFile } from "../../api/types";

function shortCode(id: string): string | null {
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id)) return null;
  const hex = id.replaceAll("-", "");
  const bytes = hex.match(/../g)!.map((byte) => parseInt(byte, 16));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

export function shortPublicLink(
  file: VaultFile,
  link: string,
  kind: "s" | "p" | "i" | "g" = "s",
) {
  const code = shortCode(file.id);
  if (!code) return null;
  return new URL(`/${kind}/${code}`, link).href;
}

export function galleryPublicLink(files: VaultFile[], link: string) {
  const codes = files
    .map((file) => shortCode(file.id))
    .filter((code): code is string => code !== null);
  if (codes.length === 0) return null;
  return new URL(`/g/${codes.join(".")}`, link).href;
}

/** 从公开入口生成稳定地址，缺少配置时不猜测管理域名 */
export function publicFileLink(
  file: VaultFile,
  publicOrigin: string,
): string | null {
  if (!publicOrigin || file.visibility !== "public" || file.state !== "ready")
    return null;
  try {
    const url = new URL(publicOrigin);
    if (
      !["https:", "http:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== "/"
    )
      return null;
    url.pathname = `/api/v1/files/${encodeURIComponent(file.id)}/content`;
    return url.href;
  } catch {
    return null;
  }
}

/** 公开图片使用独立预览入口，可直接嵌入 Markdown 或 HTML 图片 */
export function publicImageLink(
  file: VaultFile,
  publicOrigin: string,
): string | null {
  const link = publicFileLink(file, publicOrigin);
  const isImage =
    [
      "image/jpeg",
      "image/png",
      "image/gif",
      "image/webp",
      "image/bmp",
      "image/x-ms-bmp",
      "image/avif",
      "image/svg+xml",
      "image/x-icon",
    ].includes(file.content_type) ||
    /\.(jpe?g|png|gif|webp|bmp|avif|svg|ico)$/i.test(file.name);
  if (!link || !isImage) return null;
  return link.replace(/\/content$/, "/preview/detail");
}
