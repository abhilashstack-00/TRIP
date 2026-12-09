import "server-only";
import { createClient, type User } from "@supabase/supabase-js";

/**
 * The signed-in person behind an API request, from the `Authorization: Bearer <token>` header.
 * Our API routes call outside services, so only signed-in people may use them.
 */
export async function userFromRequest(request: Request): Promise<User | null> {
  const token = request.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!token) return null;
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!);
  const { data, error } = await sb.auth.getUser(token);
  return error ? null : data.user;
}

export const OUTSIDE_USER_AGENT = "KKSquad/0.1 (group trip planner, development)";

/** Reads a latitude/longitude pair from query parameters and checks it falls in a box around India. */
export function readPoint(params: URLSearchParams): { lat: number; lng: number } | null {
  const lat = Number(params.get("lat"));
  const lng = Number(params.get("lng"));
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < 6.4 || lat > 37.2 || lng < 68 || lng > 97.5) return null;
  return { lat, lng };
}
