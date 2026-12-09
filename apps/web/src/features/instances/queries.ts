import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../auth/auth";
import type { ApiNode } from "../../api/connection";
import type { Instance } from "../../api/types";
import { errorMessage } from "../../lib/utils";

export interface NodeInstancesGroup {
  node: ApiNode;
  online: boolean;
  error?: string;
  items: Instance[];
}

// 共享实例查询缓存，供单节点文件上传等操作使用
export function useInstances() {
  const { client } = useAuth();
  return useQuery({
    queryKey: ["instances"],
    queryFn: ({ signal }) =>
      client.request<{ items: Instance[] }>("/instances", { signal }),
  });
}

// 聚合查询全部已接入节点的存储实例与在线状态
export function useAllNodeInstances() {
  const { nodes, connectedNodes } = useAuth();
  return useQuery({
    queryKey: [
      "all-instances",
      nodes.map((n) => n.id).join(","),
      connectedNodes.map((c) => c.node.id).join(","),
    ],
    queryFn: async ({ signal }): Promise<NodeInstancesGroup[]> => {
      return Promise.all(
        nodes.map(async (node) => {
          const connected = connectedNodes.find((c) => c.node.id === node.id);
          if (!connected) {
            return { node, online: false, error: "节点未登录", items: [] };
          }
          try {
            const res = await connected.client.request<{ items: Instance[] }>(
              "/instances",
              { signal },
            );
            return { node, online: true, items: res.items };
          } catch (cause) {
            return {
              node,
              online: false,
              error: errorMessage(cause),
              items: [],
            };
          }
        }),
      );
    },
  });
}
