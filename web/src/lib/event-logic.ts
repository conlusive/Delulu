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

/** Without a ticket link or an own checkout nothing can be bought, so open tiers show as coming soon. */
export function tierStatus(event: PartyEvent, tier: TicketTier): TicketStatus {
  return event.ticketUrl === null && !tier.purchasable && isOnSale(tier) ? "soon" : tier.status;
}

export function saleState(event: PartyEvent, now: Date): SaleState {
  if (isPast(event, now)) return "past";
  if (event.tickets.some((tier) => isOnSale({ ...tier, status: tierStatus(event, tier) }))) {
    return "onSale";
  }
  const allSold = event.tickets.length > 0 && event.tickets.every((t) => t.status === "soldOut");
  return allSold ? "soldOut" : "soon";
}

function formatKyiv(iso: string | Date, options: Intl.DateTimeFormatOptions, locale = "uk-UA"): string {
  return new Intl.DateTimeFormat(locale, { timeZone: TIME_ZONE, ...options }).format(new Date(iso));
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function formatLongDate(iso: string): string {
  return capitalize(formatKyiv(iso, { weekday: "long", day: "numeric", month: "long" }));
}

/** "20 лютого": the date without the weekday. */
export function formatDayMonth(iso: string): string {
  return formatKyiv(iso, { day: "numeric", month: "long" });
}

export function formatTime(iso: string | Date): string {
  return formatKyiv(iso, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

export function formatMonth(iso: string): string {
  const month = formatKyiv(iso, { month: "long" });
  return `${capitalize(month)} ${formatKyiv(iso, { year: "numeric" })}`;
}

export function dateParts(iso: string) {
  return {
    day: formatKyiv(iso, { day: "numeric" }),
    month: formatKyiv(iso, { month: "short" }).replace(".", ""),
    weekday: formatKyiv(iso, { weekday: "short" }),
  };
}

export function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours > 0 ? `${hours} год` : "", rest > 0 ? `${rest} хв` : ""].filter(Boolean).join(" ");
}

/** Whole days since the epoch for the calendar date in Kyiv. */
function dayNumber(date: string | Date): number {
  return Date.parse(formatKyiv(date, {}, "en-CA")) / 86_400_000;
}

/** How soon the party is, in calendar days. */
export function startsInLabel(event: PartyEvent, now: Date): string {
  if (isPast(event, now)) return "Відбулась";
  if (Date.parse(event.startsAt) <= now.getTime()) return "Зараз триває";
  const days = dayNumber(event.startsAt) - dayNumber(now);
  return capitalize(new Intl.RelativeTimeFormat("uk", { numeric: "auto" }).format(days, "day"));
}

function clockMinutes(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

/** Minutes from one clock time to the next occurrence of another. */
function minutesAfter(from: string, to: string): number {
  return (clockMinutes(to) - clockMinutes(from) + 1440) % 1440;
}

export type NightSet = {
  artist: string;
  style: string;
  from: string;
  to: string;
  /** Minutes after the doors open. */
  offset: number;
  minutes: number;
};

/**
 * Lays the lineup over the night: a set lasts until the next one starts.
 * Uses wall clock time, so parties may cross midnight; they must last between a minute and a day.
 * Sets that start outside the party hours are left out.
 */
export function nightPlan(event: PartyEvent): { totalMinutes: number; sets: NightSet[] } {
  const opens = formatTime(event.startsAt);
  const closes = formatTime(event.endsAt);
  const totalMinutes = minutesAfter(opens, closes);
  const slots = event.lineup
    .map((slot) => ({ ...slot, offset: minutesAfter(opens, slot.time) }))
    .filter((slot) => slot.offset < totalMinutes)
    .sort((a, b) => a.offset - b.offset);
  const sets = slots.map(({ time, artist, style, offset }, index) => {
    const next = slots[index + 1];
    return {
      artist,
      style,
      from: time,
      to: next?.time ?? closes,
      offset,
      minutes: (next?.offset ?? totalMinutes) - offset,
    };
  });
  return { totalMinutes, sets };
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

/** What the buy button says when nothing can be bought. */
export const CLOSED_ACTION_LABEL: Record<Exclude<SaleState, "onSale">, string> = {
  past: "Вечірка відбулась",
  soldOut: "Квитки розпродані",
  soon: "Продаж скоро відкриється",
};

/** One-line sale summary: the lowest price, or why nothing can be bought. */
export function priceLabel(event: PartyEvent, now: Date): string {
  const state = saleState(event, now);
  return state === "onSale" ? `від ${minPrice(event)} ₴` : CLOSED_LABEL[state];
}
