import { mutationHeaders } from "./api-guard";
import { cleanCode } from "./scan-logic.ts";

/** Server-side only: the browser never talks to the API directly. */
const API_URL = process.env.API_URL ?? "http://127.0.0.1:8000";

export type PublicTicket = {
  status: "valid" | "cancelled";
  tierName: string;
  priceUah: number;
  /** The guest has already entered with this ticket. */
  used: boolean;
  ended: boolean;
  event: {
    slug: string;
    title: string;
    tone: string;
    startsAt: string;
    endsAt: string;
    venueName: string;
    cancelled: boolean;
  };
};

export type TicketLookup = { kind: "found"; ticket: PublicTicket } | { kind: "missing" } | { kind: "busy" };

function isTicketShape(value: unknown): value is PublicTicket {
  if (typeof value !== "object" || value === null) return false;
  const ticket = value as Record<string, unknown>;
  const event = ticket.event as Record<string, unknown> | undefined;
  return (
    (ticket.status === "valid" || ticket.status === "cancelled") &&
    typeof ticket.tierName === "string" &&
    typeof ticket.used === "boolean" &&
    typeof event === "object" &&
    event !== null &&
    typeof event.slug === "string" &&
    typeof event.startsAt === "string"
  );
}

/** The ticket behind a link. The visitor's address goes along so the API can limit each visitor alone. */
export async function lookupTicket(code: string): Promise<TicketLookup> {
  // The same rule the door scanner applies: anything that cannot be one of our codes makes no request.
  if (cleanCode(code) !== code) return { kind: "missing" };
  let response: Response;
  try {
    response = await fetch(`${API_URL}/tickets/${code}`, {
      headers: await mutationHeaders(),
      cache: "no-store",
      signal: AbortSignal.timeout(6_000),
    });
  } catch (error) {
    throw new Error("API is unreachable (/tickets)", { cause: error });
  }
  if (response.status === 404) return { kind: "missing" };
  if (response.status === 429) return { kind: "busy" };
  if (!response.ok) throw new Error(`API answered ${response.status} for a ticket page`);
  const body: unknown = await response.json();
  if (!isTicketShape(body)) throw new Error("API returned a ticket in an unexpected shape");
  return { kind: "found", ticket: body };
}
