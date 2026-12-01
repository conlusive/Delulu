import type { EventTone, LineupSlot, TicketTier } from "./events.ts";

export const EVENT_STATUSES = ["draft", "published", "cancelled"] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

export const STATUS_LABEL: Record<EventStatus, string> = {
  draft: "Чернетка",
  published: "Опублікована",
  cancelled: "Скасована",
};

export const TONE_LABEL: Record<EventTone, string> = {
  cobalt: "Кобальт",
  ember: "Жар",
  lime: "Лайм",
  pink: "Рожевий",
};

/** What the admin API accepts and returns for one event (same shape as `EventIn` in the API). */
export type EventInput = {
  slug: string;
  title: string;
  summary: string;
  tone: EventTone;
  routeNumber: number;
  genres: string[];
  /** ISO 8601 with a UTC offset. */
  startsAt: string;
  endsAt: string;
  venueId: number;
  minAge: number;
  dressCode: string;
  ticketUrl: string | null;
  status: EventStatus;
  lineup: LineupSlot[];
  tickets: TicketTier[];
};

export type AdminEvent = EventInput & { id: number };

export type AdminEventSummary = {
  id: number;
  slug: string;
  title: string;
  tone: EventTone;
  routeNumber: number;
  status: EventStatus;
  startsAt: string;
  venueName: string;
};

export type AdminVenue = { id: number; name: string; address: string };
