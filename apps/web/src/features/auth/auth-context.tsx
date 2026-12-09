import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  QueryClient,
  QueryClientProvider,
  useQueryClient,
} from "@tanstack/react-query";
import { toast } from "sonner";
import { ApiClient } from "../../api/client";
import {
  clearSessionForOrigin,
  loadNodesState,
  restoreSessionForOrigin,
  saveNodesState,
  saveSessionForOrigin,
  type ApiConnection,
  type ApiNode,
  type NodesState,
} from "../../api/connection";
import { Context, type ConnectedNode, type PanelCredentials } from "./auth";

/** 在标签页会话中保留登录，退出、过期或 401 时清理凭据和查询 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [nodesState, setNodesState] = useState<NodesState>(loadNodesState);
  const [panelCredentials, setPanelCredentials] =
    useState<PanelCredentials | null>(null);
  const activeNode =
    nodesState.nodes.find((item) => item.id === nodesState.activeId) ??
    nodesState.nodes[0] ??
    null;
  const connection: ApiConnection = activeNode
    ? { admin: activeNode.admin, public: activeNode.public }
    : { admin: "", public: "" };

  return (
    <ConnectionSession
      key={activeNode ? `${activeNode.id}:${activeNode.admin}` : "empty"}
      nodesState={nodesState}
      setNodesState={setNodesState}
      activeNode={activeNode}
      connection={connection}
      panelCredentials={panelCredentials}
      setPanelCredentials={setPanelCredentials}
    >
      {children}
    </ConnectionSession>
  );
}

type SessionProps = {
  children: ReactNode;
  nodesState: NodesState;
  setNodesState: React.Dispatch<React.SetStateAction<NodesState>>;
  activeNode: ApiNode | null;
  connection: ApiConnection;
  panelCredentials: PanelCredentials | null;
  setPanelCredentials: React.Dispatch<
    React.SetStateAction<PanelCredentials | null>
  >;
};

function ConnectionSession(props: SessionProps) {
  const [cache] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: 1, staleTime: 15000 },
          mutations: { retry: false },
        },
      }),
  );
  return (
    <QueryClientProvider client={cache}>
      <SessionProvider {...props} />
    </QueryClientProvider>
  );
}

function createNodeId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function")
    return crypto.randomUUID();
  return `node-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function SessionProvider({
  children,
  nodesState,
  setNodesState,
  activeNode,
  connection,
  panelCredentials,
  setPanelCredentials,
}: SessionProps) {
  const [session, setSession] = useState(() =>
    restoreSessionForOrigin(connection.admin),
  );
  const cache = useQueryClient();

  const persist = useCallback(
    (next: NodesState) => {
      if (!saveNodesState(next))
        toast.info("浏览器无法保存节点配置，本次打开面板期间仍可使用");
      setNodesState(next);
    },
    [setNodesState],
  );

  const logout = useCallback(() => {
    clearSessionForOrigin(connection.admin);
    setSession(null);
    setPanelCredentials(null);
    cache.clear();
  }, [cache, connection.admin, setPanelCredentials]);

  const login = useCallback(
    (token: string, expiresAt: string) => {
      const value = saveSessionForOrigin(connection.admin, token, expiresAt);
      setSession(value);
    },
    [connection.admin],
  );

  useEffect(() => {
    if (!session) return;
    const timeout = setTimeout(
      logout,
      Math.min(Math.max(0, session.expiresAt - Date.now()), 2147483647),
    );
    return () => clearTimeout(timeout);
  }, [session, logout]);

  const [sessionRevision, setSessionRevision] = useState(0);
  const refreshConnections = useCallback(
    () => setSessionRevision((n) => n + 1),
    [],
  );
  const token = session?.token ?? null;
  const client = useMemo(
    () => new ApiClient(token, logout, connection.admin),
    [token, logout, connection.admin],
  );
  const connectedNodes = useMemo<ConnectedNode[]>(() => {
    void sessionRevision;
    const list: ConnectedNode[] = [];
    for (const node of nodesState.nodes) {
      if (node.id === activeNode?.id) {
        if (token) list.push({ node, client });
        continue;
      }
      const nodeSession = restoreSessionForOrigin(node.admin);
      if (nodeSession) {
        list.push({
          node,
          client: new ApiClient(
            nodeSession.token,
            () => {
              clearSessionForOrigin(node.admin);
              setSessionRevision((n) => n + 1);
            },
            node.admin,
          ),
        });
      }
    }
    return list;
  }, [nodesState.nodes, activeNode?.id, token, client, sessionRevision]);

  const selectNode = useCallback(
    (id: string) => {
      if (id === nodesState.activeId) return;
      if (!nodesState.nodes.some((item) => item.id === id)) return;
      cache.clear();
      persist({ ...nodesState, activeId: id });
    },
    [cache, nodesState, persist],
  );

  const addNode = useCallback(
    (input: { name: string; admin: string; public: string }) => {
      const node: ApiNode = {
        id: createNodeId(),
        name: input.name.trim() || "API 节点",
        admin: input.admin,
        public: input.public,
      };
      const nextNodes = [...nodesState.nodes, node];
      const nextActive = nodesState.activeId || node.id;
      persist({ nodes: nextNodes, activeId: nextActive });
      return node;
    },
    [nodesState, persist],
  );

  const updateNode = useCallback(
    (id: string, input: { name: string; admin: string; public: string }) => {
      const target = nodesState.nodes.find((item) => item.id === id);
      if (!target) return;
      const addressChanged = target.admin !== input.admin;
      if (addressChanged) {
        clearSessionForOrigin(target.admin);
        if (id === nodesState.activeId) {
          setSession(null);
          cache.clear();
        }
      }
      const nextNodes = nodesState.nodes.map((item) =>
        item.id === id
          ? {
              ...item,
              name: input.name.trim() || item.name,
              admin: input.admin,
              public: input.public,
            }
          : item,
      );
      persist({ nodes: nextNodes, activeId: nodesState.activeId });
    },
    [cache, nodesState, persist],
  );

  const removeNode = useCallback(
    (id: string) => {
      if (nodesState.nodes.length <= 1) return;
      const target = nodesState.nodes.find((item) => item.id === id);
      if (!target) return;
      clearSessionForOrigin(target.admin);
      const nextNodes = nodesState.nodes.filter((item) => item.id !== id);
      const nextActive =
        nodesState.activeId === id ? nextNodes[0].id : nodesState.activeId;
      if (nodesState.activeId === id) {
        cache.clear();
      }
      persist({ nodes: nextNodes, activeId: nextActive });
    },
    [cache, nodesState, persist],
  );

  const changeConnection = useCallback(
    (next: ApiConnection) => {
      if (!activeNode) {
        const node: ApiNode = {
          id: "default",
          name: "默认节点",
          admin: next.admin,
          public: next.public,
        };
        persist({ nodes: [node], activeId: node.id });
        return;
      }
      if (next.admin === activeNode.admin && next.public === activeNode.public)
        return;
      updateNode(activeNode.id, {
        name: activeNode.name,
        admin: next.admin,
        public: next.public,
      });
    },
    [activeNode, persist, updateNode],
  );

  return (
    <Context
      value={{
        nodes: nodesState.nodes,
        activeNode,
        connectedNodes,
        refreshConnections,
        connection,
        changeConnection,
        selectNode,
        addNode,
        updateNode,
        removeNode,
        token,
        client,
        panelCredentials,
        setPanelCredentials,
        login,
        logout,
      }}
    >
      {children}
    </Context>
  );
}
