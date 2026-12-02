import { internalKeyHeader } from "./internal-key.ts";
import type { PartyEvent } from "./events.ts";

/** Server-side only: the browser never talks to the API directly. */
const API_URL = process.env.API_URL ?? "http://127.0.0.1:8000";

async function request(path: string): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      headers: internalKeyHeader(),
      signal: AbortSignal.timeout(5_000),
    });
  } catch (error) {
    throw new Error(`API is unreachable (${path})`, { cause: error });
  }
  return response;
}

/** Same rule as the `slug_format` check in the database. */
export function isEventSlug(slug: string): boolean {
  return slug.length <= 80 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug);
}

function isEventShape(value: unknown): value is PartyEvent {
  if (typeof value !== "object" || value === null) return false;
  const event = value as Record<string, unknown>;
  return (
    typeof event.slug === "string" &&
    typeof event.startsAt === "string" &&
    typeof event.endsAt === "string" &&
    Array.isArray(event.lineup) &&
    Array.isArray(event.tickets)
  );
}

export async function fetchEvents(): Promise<PartyEvent[]> {
  const response = await request("/events");
  if (!response.ok) throw new Error(`API answered ${response.status} for /events`);
  const body: unknown = await response.json();
  if (!Array.isArray(body) || !body.every(isEventShape)) {
    throw new Error("API returned events in an unexpected shape");
  }
  return body;
}

/** Returns null for an unknown or unpublished event. */
export async function fetchEvent(slug: string): Promise<PartyEvent | null> {
  if (!isEventSlug(slug)) return null;
  const response = await request(`/events/${slug}`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`API answered ${response.status} for /events/${slug}`);
  const body: unknown = await response.json();
  if (!isEventShape(body)) throw new Error("API returned an event in an unexpected shape");
  return body;
}
