/** D1 线上入口按 URL 主机隔离；支持单域一体化（同源）与管理/公开双域隔离 */
export function acceptsEntry(
  url: URL,
  adminHost?: string,
  publicHost?: string,
) {
  const admin = adminHost?.trim() || undefined;
  const pub = publicHost?.trim() || undefined;
  if (admin && pub && admin !== pub) {
    const host = url.hostname;
    if (host !== admin && host !== pub) return false;
    if (url.pathname === "/healthz") return true;
    if (host === pub && /^\/[spig]\//.test(url.pathname)) return true;
    const prefix = host === admin ? "/admin/v1" : "/api/v1";
    return url.pathname === prefix || url.pathname.startsWith(prefix + "/");
  }
  const singleHost = admin ?? pub;
  if (singleHost && url.hostname !== singleHost) return false;
  return true;
}
