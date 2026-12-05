import type { Principal } from "../modules/identity/model";
import type { ConsoleUser } from "../modules/auth/model";

export type HTTPEnv = {
  Variables: { principal: Principal; consoleUser: ConsoleUser };
};
