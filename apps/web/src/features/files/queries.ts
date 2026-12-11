import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { ApiClient } from "../../api/client";
import type { ApiNode } from "../../api/connection";
import type { FilePage, Folder, Instance, VaultFile } from "../../api/types";
import { useAuth, type ConnectedNode } from "../auth/auth";

export interface MultiFileItem {
  key: string;
  file: VaultFile;
  node: ApiNode;
  client: ApiClient;
  instance?: Instance;
}

export interface MultiFolderItem {
  key: string;
  folder: Folder;
  node: ApiNode;
  client: ApiClient;
}

export interface MultiFilesResult {
  items: MultiFileItem[];
  folders: MultiFolderItem[];
  allInstances: Array<{ node: ApiNode; instance: Instance }>;
  total: number;
  failedNodes: string[];
}

export function useFiles(params: URLSearchParams) {
  const { client } = useAuth();
  return useQuery({
    queryKey: ["files", params.toString()],
    queryFn: ({ signal }) =>
      client.request<FilePage>(`/files?${params}`, { signal }),
    placeholderData: keepPreviousData,
  });
}

/** 同时从所有已连接 API 节点拉取文件、文件夹与实例列表，并按上传时间合并展示 */
export function useMultiFiles(
  params: URLSearchParams,
  targets: ConnectedNode[],
) {
  const targetKey = targets
    .map((t) => `${t.node.id}:${t.node.admin}`)
    .join(",");
  const offset = Number(params.get("offset") ?? "0") || 0;
  const limit = Number(params.get("limit") ?? "20") || 20;

  return useQuery({
    queryKey: ["files", "multi", targetKey, params.toString()],
    enabled: targets.length > 0,
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }): Promise<MultiFilesResult> => {
      const fetchNode = async ({ node, client }: ConnectedNode) => {
        const [page, instRes, folderRes] = await Promise.all([
          client.request<FilePage>(`/files?${params}`, { signal }),
          client
            .request<{ items: Instance[] }>("/instances", { signal })
            .catch(() => ({ items: [] as Instance[] })),
          client
            .request<{ items: Folder[] }>("/folders", { signal })
            .catch(() => ({ items: [] as Folder[] })),
        ]);
        return {
          node,
          client,
          page,
          instances: instRes.items,
          folders: folderRes.items,
        };
      };

      if (targets.length === 1) {
        const { node, client, page, instances, folders } = await fetchNode(
          targets[0],
        );
        const instMap = new Map(instances.map((i) => [i.id, i]));
        return {
          items: page.items.map((file) => ({
            key: `${node.id}:${file.id}`,
            file,
            node,
            client,
            instance: instMap.get(file.instance_id),
          })),
          folders: folders.map((folder) => ({
            key: `${node.id}:${folder.id}`,
            folder,
            node,
            client,
          })),
          allInstances: instances.map((instance) => ({ node, instance })),
          total: page.total,
          failedNodes: [],
        };
      }

      const perNodeParams = new URLSearchParams(params);
      perNodeParams.set("offset", "0");
      perNodeParams.set("limit", String(Math.max(50, offset + limit)));

      const settled = await Promise.allSettled(
        targets.map(async ({ node, client }) => {
          const [page, instRes, folderRes] = await Promise.all([
            client.request<FilePage>(`/files?${perNodeParams}`, { signal }),
            client
              .request<{ items: Instance[] }>("/instances", { signal })
              .catch(() => ({ items: [] as Instance[] })),
            client
              .request<{ items: Folder[] }>("/folders", { signal })
              .catch(() => ({ items: [] as Folder[] })),
          ]);
          return {
            node,
            client,
            page,
            instances: instRes.items,
            folders: folderRes.items,
          };
        }),
      );

      const merged: MultiFileItem[] = [];
      const mergedFolders: MultiFolderItem[] = [];
      const allInstances: Array<{ node: ApiNode; instance: Instance }> = [];
      const failedNodes: string[] = [];
      let total = 0;

      for (let i = 0; i < settled.length; i++) {
        const res = settled[i];
        if (res.status === "rejected") {
          failedNodes.push(targets[i].node.name);
          continue;
        }
        const { node, client, page, instances, folders } = res.value;
        total += page.total;
        const instMap = new Map(instances.map((item) => [item.id, item]));
        for (const instance of instances) {
          allInstances.push({ node, instance });
        }
        for (const folder of folders) {
          mergedFolders.push({
            key: `${node.id}:${folder.id}`,
            folder,
            node,
            client,
          });
        }
        for (const file of page.items) {
          merged.push({
            key: `${node.id}:${file.id}`,
            file,
            node,
            client,
            instance: instMap.get(file.instance_id),
          });
        }
      }

      if (merged.length === 0 && failedNodes.length === targets.length) {
        throw new Error("所有已连接节点均无法读取文件列表");
      }

      const sortMode = params.get("sort") ?? "created_desc";
      merged.sort((a, b) => {
        switch (sortMode) {
          case "created_asc":
            return (
              Date.parse(a.file.created_at) - Date.parse(b.file.created_at)
            );
          case "name_asc":
            return a.file.name.localeCompare(b.file.name, "zh-CN");
          case "name_desc":
            return b.file.name.localeCompare(a.file.name, "zh-CN");
          case "size_desc":
            return b.file.size - a.file.size;
          case "size_asc":
            return a.file.size - b.file.size;
          default:
            return (
              Date.parse(b.file.created_at) - Date.parse(a.file.created_at)
            );
        }
      });
      mergedFolders.sort((a, b) =>
        a.folder.name.localeCompare(b.folder.name, "zh-CN"),
      );

      return {
        items: merged.slice(offset, offset + limit),
        folders: mergedFolders,
        allInstances,
        total,
        failedNodes,
      };
    },
  });
}
