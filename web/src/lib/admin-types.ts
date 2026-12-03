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

/** A tier as the admin edits it: `capacity` is the number of tickets that can be issued, null for no limit. */
export type AdminTicketTier = TicketTier & { capacity: number | null };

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
  tickets: AdminTicketTier[];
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
  endsAt: string;
  venueName: string;
  /** Valid tickets, online and by hand. */
  sold: number;
  /** Null when a tier has no limit or there are no tiers. */
  capacity: number | null;
  checkedIn: number;
  /** Paid online orders only. */
  revenueUah: number;
  refundNeeded: number;
};

export type AdminVenue = { id: number; name: string; address: string; shelter: string };

export type VenueInput = { name: string; address: string; shelter: string };

export type Overview = {
  ticketsSold: number;
  checkedIn: number;
  revenueUah: number;
  refundedUah: number;
  openReservations: number;
  refundNeeded: number;
  draftEvents: number;
  upcomingEvents: number;
};

export type TicketState = "valid" | "cancelled";

export type AdminTicket = {
  id: number;
  /** Null for a ticket from a batch: it has no holder. */
  email: string | null;
  label: string | null;
  tierName: string;
  priceUah: number;
  status: TicketState;
  createdAt: string;
  cancelledAt: string | null;
  checkedInAt: string | null;
};

export type TierSales = { name: string; capacity: number | null; sold: number };

export type EventTickets = { title: string; tiers: TierSales[]; tickets: AdminTicket[] };

export type OrderState = "pending" | "paid" | "expired" | "declined" | "refund_needed" | "refunded";

export type AdminOrder = {
  id: number;
  eventId: number;
  eventTitle: string;
  reference: string;
  email: string;
  tierName: string;
  quantity: number;
  amountUah: number;
  status: OrderState;
  providerStatus: string | null;
  createdAt: string;
  paidAt: string | null;
  refundedAt: string | null;
  /** When the guest asked for the money back; the order is still paid until the admin marks it. */
  refundRequestedAt: string | null;
};

export type ScanResultKind = "ok" | "already_used" | "cancelled" | "wrong_event" | "unknown";
export const SCAN_RESULTS: readonly ScanResultKind[] = ["ok", "already_used", "cancelled", "wrong_event", "unknown"];

export type ScannedTicket = {
  id: number;
  email: string | null;
  /** Who a batch ticket was made for, e.g. "Каса". */
  label: string | null;
  tierName: string;
  checkedInAt: string | null;
};

export type ScanOutcome = {
  result: ScanResultKind;
  ticket: ScannedTicket | null;
  checkedIn: number;
  total: number;
};

/** What the door page shows: the counter and the latest check-ins. */
export type EntryState = { title: string; checkedIn: number; total: number; recent: ScannedTicket[] };

export type OrderList = {
  orders: AdminOrder[];
  /** Orders per status over the whole table, ignoring the filters. */
  counts: Record<OrderState, number>;
  /** Orders waiting for a manual refund: a failed issue or a guest's request. */
  needsRefund: number;
  truncated: boolean;
};

export type AdminRole = "admin" | "scanner";

/** An event on the door list: what a scanner chooses from. */
export type DoorEvent = { id: number; title: string; startsAt: string; venueName: string };

/** A ticket as an offline scanner knows it: `h` is the SHA-256 (hex) of its code. */
export type ManifestTicket = {
  h: string;
  id: number;
  tier: string;
  state: "valid" | "cancelled";
  usedAt: string | null;
};
export type Manifest = { generatedAt: string; tickets: ManifestTicket[] };

export type BatchItem = { code: string; scannedAt: string };
export type BatchResult = { result: ScanResultKind; ticket: ScannedTicket | null };
export type BatchOutcome = { results: BatchResult[]; checkedIn: number; total: number };

export type Guest = {
  id: number;
  email: string;
  tierName: string;
  status: TicketState;
  checkedInAt: string | null;
};

export type ReportTier = {
  name: string;
  capacity: number | null;
  soldOnline: number;
  soldManual: number;
  soldBatch: number;
  entered: number;
  revenueUah: number;
};

export type EventReport = {
  title: string;
  startsAt: string;
  endsAt: string;
  tiers: ReportTier[];
  soldOnline: number;
  soldManual: number;
  soldBatch: number;
  sold: number;
  entered: number;
  noShow: number;
  cancelled: number;
  revenueUah: number;
  refundedUah: number;
  entriesByHour: { hour: string; count: number }[];
};

/** Tickets made in advance for one tier, e.g. for the box office or a promoter. */
export type TicketBatch = {
  id: number;
  tierName: string;
  label: string;
  quantity: number;
  createdAt: string;
  valid: number;
  entered: number;
  cancelled: number;
};

export type BatchTicket = { id: number; code: string; status: TicketState; checkedInAt: string | null };

export type TicketBatchDetail = TicketBatch & { eventTitle: string; tickets: BatchTicket[] };
