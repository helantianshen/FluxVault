import { createContext, useContext } from "react";
import type { ApiClient } from "../../api/client";
import type { ApiConnection, ApiNode } from "../../api/connection";

export interface ConnectedNode {
  node: ApiNode;
  client: ApiClient;
}

export interface PanelCredentials {
  username: string;
  password: string;
}

interface Auth {
  nodes: ApiNode[];
  activeNode: ApiNode | null;
  connectedNodes: ConnectedNode[];
  refreshConnections: () => void;
  connection: ApiConnection;
  changeConnection: (connection: ApiConnection) => void;
  selectNode: (id: string) => void;
  addNode: (input: { name: string; admin: string; public: string }) => ApiNode;
  updateNode: (
    id: string,
    input: { name: string; admin: string; public: string },
  ) => void;
  removeNode: (id: string) => void;
  token: string | null;
  client: ApiClient;
  panelCredentials: PanelCredentials | null;
  setPanelCredentials: (credentials: PanelCredentials | null) => void;
  login: (token: string, expiresAt: string) => void;
  logout: () => void;
}

export const Context = createContext<Auth | null>(null);

export function useAuth() {
  const value = useContext(Context);
  if (!value) throw new Error("缺少认证上下文");
  return value;
}
