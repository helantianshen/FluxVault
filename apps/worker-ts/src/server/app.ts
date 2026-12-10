import { Hono } from "hono";
import { galleryShare, imageShare, shareClosedResponse } from "./image-share";
import { shareStatus } from "../modules/file/model";
import { cors } from "hono/cors";
import { ZodError } from "zod";
import { Fault, notFound } from "../fault";
import { anonymous } from "../modules/identity/model";
import { authMiddleware } from "../modules/auth/middleware";
import type { HTTPEnv } from "../httpx/types";
import type { Services } from "./types";
import { adminRoutes } from "./admin";
import { fileRoutes } from "../modules/file/handler";
import type { ContentfulStatusCode } from "hono/utils/http-status";
const statuses: Record<string, ContentfulStatusCode> = {
  invalid_request: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  payload_too_large: 413,
  direct_unavailable: 422,
  preview_unavailable: 422,
  rate_limited: 429,
  storage_failure: 502,
  metadata_failure: 503,
  capacity_exceeded: 503,
};
/** 注册请求边界与两组 API，业务模块只接收各自需要的服务 */
export function createApp(s: Services) {
  const app = new Hono<HTTPEnv>();
  app.use("*", async (c, next) => {
    c.set("principal", anonymous);
    c.header("X-Request-ID", crypto.randomUUID());
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Cache-Control", "no-store");
    await next();
  });
  if (s.allowedOrigin) {
    app.use(
      "*",
      cors({
        origin: s.allowedOrigin,
        allowHeaders: ["Authorization", "Content-Type"],
        allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
        exposeHeaders: ["X-Request-ID"],
      }),
    );
  }
  app.onError((error, c) => {
    if (!(error instanceof Fault) && !(error instanceof ZodError)) {
      console.error("Unhandled error:", error);
    }
    const fault =
      error instanceof Fault
        ? error
        : error instanceof ZodError
          ? new Fault("invalid_request", "请求字段或类型无效")
          : new Fault("internal_error", "服务暂时不可用");
    const status = statuses[fault.code] ?? 500;
    if (status === 401) c.header("WWW-Authenticate", "Bearer");
    if (status === 429) c.header("Retry-After", "60");
    return c.json(
      {
        error: {
          code: fault.code,
          message: fault.message,
          ...(fault.fileID ? { file_id: fault.fileID } : {}),
        },
      },
      status,
    );
  });
  app.notFound(() => {
    throw notFound();
  });
  const auth = authMiddleware(s.auth, s.keys);
  app.get("/healthz", (c) =>
    c.json({ status: "ok", mode: s.mode ?? "mock", backend: "worker-ts" }),
  );
  function decodeShortCode(code: string) {
    if (!/^[A-Za-z0-9_-]{21}[AQgw]$/.test(code)) return null;
    const hex = Array.from(
      atob(code.replaceAll("-", "+").replaceAll("_", "/") + "=="),
      (byte) => byte.charCodeAt(0).toString(16).padStart(2, "0"),
    ).join("");
    return [
      hex.slice(0, 8),
      hex.slice(8, 12),
      hex.slice(12, 16),
      hex.slice(16, 20),
      hex.slice(20),
    ].join("-");
  }
  app.get("/:kind{s|p|i}/:code", (c) => {
    const id = decodeShortCode(c.req.param("code"));
    if (!id) throw notFound();
    const kind = c.req.param("kind");
    if (kind === "i") return imageShare(s.files, id);
    const suffix = kind === "s" ? "content" : "preview/detail";
    return c.redirect(`/api/v1/files/${id}/${suffix}`, 307);
  });
  app.get("/g/:codes", async (c) => {
    const param = c.req.param("codes");
    if (!/[.,]/.test(param) && !decodeShortCode(param)) {
      const share = await s.files.getPublicShareByCode(param);
      const st = shareStatus(share);
      if (st === "revoked") {
        return shareClosedResponse(
          "分享已停止",
          "该分享链接已被创建者停止访问。",
        );
      }
      if (st === "expired") {
        return shareClosedResponse("分享已过期", "该分享链接已超过有效期。");
      }
      const expiresLabel = share.expiresAt
        ? `有效期至 ${new Date(share.expiresAt).toLocaleString("zh-CN", { hour12: false })}`
        : "永久有效";
      return galleryShare(s.files, share.fileIDs, {
        title: share.title,
        expiresLabel,
        allowVideoPlay: share.allowVideoPlay,
      });
    }
    const parts = param.split(/[.,]/).filter(Boolean);
    if (!parts.length || parts.length > 50) throw notFound();
    const ids = parts
      .map(decodeShortCode)
      .filter((id): id is string => id !== null);
    if (!ids.length) throw notFound();
    return galleryShare(s.files, ids);
  });
  app.route("/admin/v1", adminRoutes(s, auth.consoleSession));
  app.route(
    "/api/v1",
    fileRoutes(s.files, auth.key, auth.optionalKey, s.mode === "d1", s.preview),
  );
  return app;
}
