// Sending a command and reading a device's command history (phase 5).
import { useQuery } from "@tanstack/react-query";
import { INTERVALS } from "../api/queries";
import { useSession, useSessionStore } from "../session/SessionProvider";
import type { CommandState } from "./lifecycle";

export interface CommandOut {
  id: string;
  name: string;
  params: Record<string, unknown>;
  status: "pending" | "dispatched" | "rejected";
  retryable: boolean | null;
  error: { message?: string } | null;
  createdAt: string;
  issuedByUserId: string | null;
  scheduleId: string | null;
}

/** A command in words: "Set the setpoint to -21", "Start a defrost", "Reboot". */
export function commandWords(name: string, params: Record<string, unknown> = {}): string {
  if (name === "set_setpoint") return typeof params.value === "number" ? `Set the setpoint to ${params.value}` : "Set the setpoint";
  if (name === "start_defrost") return "Start a defrost";
  const words = name.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function toState(c: CommandOut): CommandState {
  return { name: c.name, params: c.params, status: c.status, createdAt: c.createdAt, error: c.error, retryable: c.retryable };
}

/** The device's commands, newest first. */
export function useCommands(deviceId: string) {
  const api = useSessionStore().api;
  const tenant = useSession().tenant?.slug ?? "unknown";
  return useQuery({
    queryKey: ["commands", tenant, deviceId],
    queryFn: () => api.get<{ items: CommandOut[]; nextCursor: string | null }>("/api/v1/commands", { deviceId, limit: 50 }),
    refetchInterval: INTERVALS.list,
  });
}
