import type { UserScope } from "../identity/model";

export const ALL_USER_SCOPES: UserScope[] = [
  "read",
  "upload",
  "delete",
  "share",
];

export interface UserPatch {
  password?: string;
  role?: ConsoleUser["role"];
  scopes?: UserScope[];
  allowed_instances?: string[] | null;
  instance_scopes?: Record<string, UserScope[]> | null;
  disabled?: boolean;
}

export interface AdminAuthenticator {
  login(
    username: string,
    password: string,
  ): Promise<{ token: string; expiresAt: string }>;
  pairStatus(
    apiKey: string,
  ): Promise<{ initialized: boolean; username?: string }>;
  pairSync(
    apiKey: string,
    username: string,
    password: string,
    reset: boolean,
  ): Promise<{ token: string; expiresAt: string }>;
  verify(token: string): Promise<ConsoleUser>;
  listUsers(): Promise<ConsoleUser[]>;
  createUser(
    username: string,
    password: string,
    role: ConsoleUser["role"],
    options?: {
      scopes?: UserScope[];
      allowed_instances?: string[] | null;
      instance_scopes?: Record<string, UserScope[]> | null;
      disabled?: boolean;
    },
  ): Promise<ConsoleUser>;
  updateUser(
    caller: string,
    id: string,
    patch: UserPatch,
  ): Promise<ConsoleUser>;
  changePassword(
    caller: string,
    currentPassword: string,
    newPassword: string,
  ): Promise<void>;
  deleteUser(caller: string, id: string): Promise<void>;
}

export interface AdministratorStore {
  initializeAdministrator(
    username: string,
    passwordHash: string,
  ): Promise<{ username: string; password_hash: string }>;
  resetAdministrator(
    username: string,
    passwordHash: string,
  ): Promise<{ username: string; password_hash: string }>;
}

export interface ConsoleUser {
  id: string;
  username: string;
  role: "admin" | "member";
  scopes?: UserScope[];
  allowed_instances?: string[] | null;
  instance_scopes?: Record<string, UserScope[]> | null;
  disabled?: boolean;
}

export type UserRecord = ConsoleUser & { password_hash: string };

export interface Users {
  listUsers(): Promise<ConsoleUser[]>;
  findUser(value: string, byName: boolean): Promise<UserRecord | undefined>;
  createUser(user: UserRecord): Promise<void>;
  updateUser(
    id: string,
    patch: Omit<UserPatch, "password"> & { password_hash?: string },
  ): Promise<ConsoleUser>;
  deleteUser(id: string): Promise<void>;
}
