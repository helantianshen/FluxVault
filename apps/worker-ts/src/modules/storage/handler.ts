import type { Instances } from "./service";
import { Hono, type MiddlewareHandler } from "hono";
import type { HTTPEnv } from "../../httpx/types";
import { instanceDTO } from "./dto";
import { json } from "../../httpx/validation";
import { requireAdmin } from "../auth/middleware";
import { canAccessInstance } from "../identity/policy";
import { createInstanceSchema, updateInstanceSchema } from "./schema";

/** 注册管理员的存储实例接口，每条路由保留管理员认证 */
export function instancesRoutes(
  instances: Instances,
  auth: MiddlewareHandler<HTTPEnv>,
) {
  const app = new Hono<HTTPEnv>();
  // 返回当前用户有权访问的实例展示数据
  app.get("/", auth, async (c) => {
    const principal = c.get("principal");
    return c.json({
      items: (await instances.list())
        .filter((i) => canAccessInstance(principal, i.id))
        .map((i) => instanceDTO(i, instances.isConfigured(i))),
    });
  });
  // 创建实例前按 Schema 校验 Provider 与 Secret 引用或内联凭据
  app.post("/", auth, requireAdmin, async (c) => {
    const input = await json(c, createInstanceSchema);
    const instance = await instances.create({
      name: input.name,
      provider: input.provider,
      secretRef: input.secret_ref,
      privateSupported: input.private_supported,
      credentials: input.credentials,
    });
    return c.json(instanceDTO(instance, instances.isConfigured(instance)), 201);
  });
  // 更新指定实例的名称、启用状态或内联凭据
  app.patch("/:id", auth, requireAdmin, async (c) => {
    const updated = await instances.update(
      c.req.param("id"),
      await json(c, updateInstanceSchema),
    );
    return c.json(instanceDTO(updated, instances.isConfigured(updated)));
  });
  // 删除无文件引用的实例，成功时返回 204
  app.delete("/:id", auth, requireAdmin, async (c) => {
    await instances.delete(c.req.param("id"));
    return c.body(null, 204);
  });
  return app;
}
