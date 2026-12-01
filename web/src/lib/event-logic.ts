import type { PartyEvent, TicketStatus, TicketTier } from "./events.ts";

const TIME_ZONE = "Europe/Kyiv";

export const TICKET_STATUS_LABEL: Record<TicketStatus, string> = {
  available: "Є квитки",
  low: "Закінчуються",
  soldOut: "Розпродано",
  soon: "Скоро",
};

export function isPast(event: PartyEvent, now: Date): boolean {
  return Date.parse(event.endsAt) <= now.getTime();
}

/** Running and future events, nearest first. */
export function upcomingEvents(events: PartyEvent[], now: Date): PartyEvent[] {
  return events
    .filter((event) => !isPast(event, now))
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
}

/** Finished events, newest first. */
export function pastEvents(events: PartyEvent[], now: Date): PartyEvent[] {
  return events
    .filter((event) => isPast(event, now))
    .sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt));
}

function isOnSale(tier: TicketTier): boolean {
  return tier.status === "available" || tier.status === "low";
}

export function minPrice(event: PartyEvent): number | null {
  const prices = event.tickets.filter(isOnSale).map((tier) => tier.priceUah);
  return prices.length > 0 ? Math.min(...prices) : null;
}

export type SaleState = "past" | "soldOut" | "soon" | "onSale";

/** Without a ticket link nothing can be bought, so open tiers are shown as coming soon. */
export function tierStatus(event: PartyEvent, tier: TicketTier): TicketStatus {
  return event.ticketUrl === null && isOnSale(tier) ? "soon" : tier.status;
}

export function saleState(event: PartyEvent, now: Date): SaleState {
  if (isPast(event, now)) return "past";
  if (event.tickets.some((tier) => isOnSale({ ...tier, status: tierStatus(event, tier) }))) {
    return "onSale";
  }
  const allSold = event.tickets.length > 0 && event.tickets.every((t) => t.status === "soldOut");
  return allSold ? "soldOut" : "soon";
}

export function formatDate(iso: string): string {
  return new Intl.DateTimeFormat("uk-UA", {
    timeZone: TIME_ZONE,
    weekday: "short",
    day: "numeric",
    month: "long",
  }).format(new Date(iso));
}

export function formatTime(iso: string): string {
  return new Intl.DateTimeFormat("uk-UA", {
    timeZone: TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
}

export function countdownParts(msLeft: number) {
  const total = Math.max(0, Math.floor(msLeft / 1000));
  return {
    days: Math.floor(total / 86400),
    hours: Math.floor((total % 86400) / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
  };
}

function escapeIcs(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/([;,])/g, "\\$1");
}

/** RFC 5545 limits a line to 75 octets; Cyrillic takes two bytes per letter. */
function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  let result = "";
  let size = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (size + bytes > 75) {
      result += "\r\n ";
      size = 1;
    }
    result += char;
    size += bytes;
  }
  return result;
}

function icsDate(iso: string): string {
  return new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

export function buildIcs(event: PartyEvent, pageUrl: string): string {
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//party-site//events//UK",
    "BEGIN:VEVENT",
    `UID:${event.slug}@party-site`,
    `DTSTAMP:${icsDate(event.startsAt)}`,
    `DTSTART:${icsDate(event.startsAt)}`,
    `DTEND:${icsDate(event.endsAt)}`,
    `SUMMARY:${escapeIcs(event.title)}`,
    `LOCATION:${escapeIcs(`${event.venue.name}, ${event.venue.address}`)}`,
    `DESCRIPTION:${escapeIcs(event.summary)}`,
    `URL:${pageUrl}`,
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ]
    .map(foldIcsLine)
    .join("\r\n");
}

const CLOSED_LABEL: Record<Exclude<SaleState, "onSale">, string> = {
  past: "Відбулась",
  soldOut: "Розпродано",
  soon: "Скоро у продажу",
};

/** One-line sale summary: the lowest price, or why nothing can be bought. */
export function priceLabel(event: PartyEvent, now: Date): string {
  const state = saleState(event, now);
  return state === "onSale" ? `від ${minPrice(event)} ₴` : CLOSED_LABEL[state];
}
