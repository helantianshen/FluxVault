import { useQuery } from "@tanstack/react-query";
import { ApiError } from "../../api/client";
import type { components } from "../../api/schema";
import { useAuth } from "./auth";

export type ConsoleUser = components["schemas"]["ConsoleUser"] & {
  legacy?: boolean;
};

export function useConsoleUser() {
  const { client } = useAuth();
  return useQuery({
    queryKey: ["console-user"],
    queryFn: async ({ signal }): Promise<ConsoleUser> => {
      try {
        return await client.request<ConsoleUser>("/auth/me", { signal });
      } catch (error) {
        if (error instanceof ApiError && error.code === "not_found")
          return {
            id: "root",
            username: "管理员",
            role: "admin",
            legacy: true,
          };
        throw error;
      }
    },
  });
}
