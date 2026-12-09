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
  ): Promise<ConsoleUser>;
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
}

export type UserRecord = ConsoleUser & { password_hash: string };

export interface Users {
  listUsers(): Promise<ConsoleUser[]>;
  findUser(value: string, byName: boolean): Promise<UserRecord | undefined>;
  createUser(user: UserRecord): Promise<void>;
  deleteUser(id: string): Promise<void>;
}
