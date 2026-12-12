import { Hono } from "hono";
import { cors } from "hono/cors";
import { Fault } from "./fault";
import { createPersistent } from "./app/persistent";
import { createMock, type Bindings } from "./app/mock";
import { acceptsEntry } from "./server/entry";
let runtime:
  Promise<{ app: Awaited<ReturnType<typeof createMock>>["app"] }> | undefined;

function isBackendPath(pathname: string) {
  return (
    pathname === "/healthz" ||
    pathname === "/admin/v1" ||
    pathname.startsWith("/admin/v1/") ||
    pathname === "/api/v1" ||
    pathname.startsWith("/api/v1/") ||
    /^\/[spig]\//.test(pathname)
  );
}

function runtimeConfigResponse(env: Bindings) {
  const admin = env.ADMIN_HOST?.trim();
  const pub = env.PUBLIC_HOST?.trim();
  const dual = Boolean(admin && pub && admin !== pub);
  const adminUrl = dual ? `https://${admin}` : "same-origin";
  const publicUrl = dual ? `https://${pub}` : "same-origin";
  const body = `globalThis.FLUXVAULT_CONFIG = ${JSON.stringify({
    admin: adminUrl,
    public: publicUrl,
    nodes: [
      { id: "default", name: "本机", admin: adminUrl, public: publicUrl },
    ],
  })};`;
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

// 入口校验通过后先处理预检，数据库不可用时仍向受信任的前端返回可读的错误
const api = new Hono<{ Bindings: Bindings }>();
api.use(
  "*",
  cors({
    origin: (origin, c) => {
      const allowed = c.env.ALLOWED_ORIGIN?.trim();
      return allowed && (allowed === "*" || allowed === origin)
        ? allowed
        : null;
    },
    allowHeaders: ["Authorization", "Content-Type"],
    allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    exposeHeaders: ["X-Request-ID"],
  }),
);
api.all("*", async (c) => {
  const env = c.env;
  try {
    runtime ??= (
      env.RUNTIME_MODE === "d1" ? createPersistent(env) : createMock(env)
    ).catch((error) => {
      runtime = undefined;
      throw error;
    });
    const { app } = await runtime;
    return app.fetch(c.req.raw, undefined, c.executionCtx);
  } catch (error) {
    // 只记录故障类别，避免泄露数据库语句和凭据
    const reason =
      error instanceof Fault
        ? error.code
        : error instanceof Error && error.message.startsWith("D1_")
          ? "d1"
          : "configuration";
    console.error("Worker initialization failed", {
      reason,
      ray: c.req.header("cf-ray"),
    });
    c.header("Cache-Control", "no-store");
    return c.json(
      {
        error: {
          code: "configuration_error",
          message:
            env.RUNTIME_MODE === "d1"
              ? "请检查数据库迁移、管理员凭据与 JWT 密钥"
              : "请配置本地 mock 管理员密码与 JWT 密钥",
        },
      },
      503,
    );
  }
});

export default {
  /** 先隔离域名与静态资源，再进入 API 中间件 */
  async fetch(request: Request, env: Bindings, ctx: ExecutionContext) {
    const url = new URL(request.url);
    const host = url.hostname;
    if (
      env.RUNTIME_MODE === "mock" &&
      !["127.0.0.1", "localhost", "[::1]"].includes(host)
    )
      return Response.json(
        {
          error: {
            code: "mock_local_only",
            message: "mock 仅允许本机开发访问",
          },
        },
        { status: 503 },
      );

    // 在初始化数据库和 CORS 之前拒绝错误入口，不能用请求头绕过域名限制
    if (
      env.RUNTIME_MODE === "d1" &&
      !acceptsEntry(url, env.ADMIN_HOST, env.PUBLIC_HOST)
    )
      return Response.json(
        { error: { code: "not_found", message: "资源不存在" } },
        {
          status: 404,
          headers: {
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
          },
        },
      );
    if (url.pathname === "/fluxvault-config.js") {
      return runtimeConfigResponse(env);
    }
    if (env.ASSETS && !isBackendPath(url.pathname)) {
      return await env.ASSETS.fetch(request);
    }
    return api.fetch(request, env, ctx);
  },
};
