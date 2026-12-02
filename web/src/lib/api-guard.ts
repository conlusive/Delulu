import { headers } from "next/headers";
import { internalKeyHeader } from "./internal-key.ts";


/**
 * Headers for an API call that changes something: the shared secret plus the visitor's address,
 * which the API uses to rate-limit each visitor separately. Needs a request, so it belongs in
 * server actions and route handlers, not in cached or prerendered reads.
 */
export async function mutationHeaders(): Promise<Record<string, string>> {
  const incoming = await headers();
  const forwarded = incoming.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = incoming.get("x-real-ip") ?? forwarded;
  return { ...internalKeyHeader(), ...(ip ? { "X-Client-IP": ip } : {}) };
}
