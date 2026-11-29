// A write's refusal in the words of its cause (§3.16).
import { ApiError } from "../api/client";

export function refusal(e: unknown, fallback: string): string {
  if (!(e instanceof ApiError)) return fallback;
  if (e.status === 0) return "Could not reach the server. Try again.";
  if (e.status === 403) return "You do not have permission to change this device.";
  if (e.status === 404) return "The device is no longer there.";
  if (e.status === 409) return "Someone changed this device at the same time. Reload and try again.";
  if (e.status === 422) return "The details were not accepted. Check them and try again.";
  return fallback;
}
