// A write's refusal in the words of its cause (§3.16).
import { ApiError } from "../api/client";

export function refusal(e: unknown, fallback: string): string {
  if (!(e instanceof ApiError)) return fallback;
  if (e.status === 0) return "Could not reach the server. Try again.";
  if (e.status === 403) return "You do not have permission to change this device.";
  if (e.status === 404) return "It is no longer there; someone may have changed it. The page will refresh.";
  if (e.status === 400 && e.code === "site_mismatch") return "That site is behind another gateway's project; choose a site in this project.";
  if (e.status === 422) return "The details were not accepted. Check them and try again.";
  return fallback;
}
