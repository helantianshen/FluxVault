import { Hono, type MiddlewareHandler } from "hono";
import type { HTTPEnv } from "../../httpx/types";
import { json } from "../../httpx/validation";
import type { AdminAuthenticator } from "./model";
import {
  loginSchema,
  pairStatusSchema,
  pairSyncSchema,
  userSchema,
} from "./schema";
import { requireAdmin } from "./middleware";

/** 注册公开登录入口，仅在凭据验证成功后返回管理员 JWT */
export function authRoutes(
  auth: AdminAuthenticator,
  session: MiddlewareHandler<HTTPEnv>,
) {
  const app = new Hono<HTTPEnv>();
  app.post("/login", async (c) => {
    const input = await json(c, loginSchema);
    const result = await auth.login(input.username, input.password);
    return c.json({
      access_token: result.token,
      token_type: "Bearer",
      expires_at: result.expiresAt,
    });
  });
  app.post("/pair/status", async (c) => {
    const input = await json(c, pairStatusSchema);
    return c.json(await auth.pairStatus(input.api_key));
  });
  app.post("/pair/sync", async (c) => {
    const input = await json(c, pairSyncSchema);
    const result = await auth.pairSync(
      input.api_key,
      input.username,
      input.password,
      input.reset === true,
    );
    return c.json({
      access_token: result.token,
      token_type: "Bearer",
      expires_at: result.expiresAt,
    });
  });
  app.get("/me", session, (c) => c.json(c.get("consoleUser")));
  return app;
}

export function userRoutes(
  auth: AdminAuthenticator,
  session: MiddlewareHandler<HTTPEnv>,
) {
  const app = new Hono<HTTPEnv>();
  app.use("*", session, requireAdmin);
  app.get("/", async (c) => c.json({ items: await auth.listUsers() }));
  app.post("/", async (c) => {
    const input = await json(c, userSchema);
    return c.json(
      await auth.createUser(input.username, input.password, input.role),
      201,
    );
  });
  app.delete("/:id", async (c) => {
    await auth.deleteUser(c.get("consoleUser").id, c.req.param("id"));
    return c.body(null, 204);
  });
  return app;
}
