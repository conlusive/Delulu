import type { AdminEventSummary, AdminOrder, EventStatus, OrderState } from "./admin-types.ts";

export const ORDER_LABEL: Record<OrderState, string> = {
  pending: "Очікує оплати",
  paid: "Оплачено",
  expired: "Не оплачено",
  declined: "Відхилено",
  refund_needed: "Не вдалося видати квиток",
  refunded: "Повернено",
};

/** The order of the status tabs; "all" and "needs a refund" are not statuses. */
export const ORDER_TABS: readonly OrderState[] = [
  "paid",
  "pending",
  "refunded",
  "declined",
  "expired",
];

/** The line under an order that is waiting for a refund, or null. */
export function refundNote(order: AdminOrder): string | null {
  if (order.status === "refund_needed") return "Гість заплатив, але квитків не видано: поверніть гроші.";
  if (order.status === "paid" && order.refundRequestedAt) return "Гість просить повернути гроші.";
  return null;
}

export function isOrderState(value: string | undefined): value is OrderState {
  return value !== undefined && Object.hasOwn(ORDER_LABEL, value);
}

/** 12500 -> "12 500 ₴" (a regular space, so it also reads well in a CSV and a copy). */
export function formatUah(amount: number): string {
  return `${String(Math.round(amount)).replace(/\B(?=(\d{3})+(?!\d))/g, " ")} ₴`;
}

export const EVENT_SHOWS = ["upcoming", "past", "draft", "all"] as const;
export type EventShow = (typeof EVENT_SHOWS)[number];

export const EVENT_SHOW_LABEL: Record<EventShow, string> = {
  upcoming: "Майбутні",
  past: "Минулі",
  draft: "Чернетки",
  all: "Усі",
};

export function isEventShow(value: string | undefined): value is EventShow {
  return EVENT_SHOWS.includes(value as EventShow);
}

/** Upcoming first by date (soonest on top); the other views list the newest first. */
export function filterEvents(
  events: AdminEventSummary[],
  show: EventShow,
  query: string,
  now: Date,
): AdminEventSummary[] {
  const text = query.trim().toLowerCase();
  const matches = (event: AdminEventSummary) =>
    show === "all" ||
    (show === "draft" && event.status === "draft") ||
    (show === "upcoming" && event.status !== "cancelled" && new Date(event.endsAt) > now) ||
    (show === "past" && new Date(event.endsAt) <= now);
  const found = events.filter(
    (event) =>
      matches(event) &&
      (text === "" || `${event.title} ${event.venueName}`.toLowerCase().includes(text)),
  );
  const byStart = (a: AdminEventSummary, b: AdminEventSummary) =>
    new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime();
  return show === "upcoming" ? found.sort(byStart) : found.sort((a, b) => byStart(b, a));
}

/** Sold out of a known total, as "12 / 80"; just the number when the tier has no limit. */
export function soldLabel(event: Pick<AdminEventSummary, "sold" | "capacity">): string {
  return event.capacity === null ? String(event.sold) : `${event.sold} / ${event.capacity}`;
}

/**
 * A cell that starts with = + - @ (or a tab/CR) is run as a formula by Excel and Sheets, and
 * emails and event titles are typed by strangers: a leading apostrophe makes it plain text.
 */
export function csvCell(value: string | number): string {
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function ordersToCsv(orders: AdminOrder[], truncated = false): string {
  const header = [
    "Номер",
    "Створено",
    "Подія",
    "Email",
    "Квиток",
    "Кількість",
    "Сума, грн",
    "Статус",
    "Оплачено",
    "Повернено",
    "Референс",
  ];
  const rows = orders.map((order) => [
    order.id,
    order.createdAt,
    order.eventTitle,
    order.email,
    order.tierName,
    order.quantity,
    order.amountUah,
    ORDER_LABEL[order.status],
    order.paidAt ?? "",
    order.refundedAt ?? "",
    order.reference,
  ]);
  // A BOM lets Excel read the Ukrainian text as UTF-8.
  const note = truncated ? [["УВАГА: файл неповний, показано лише перші замовлення. Уточніть фільтр."]] : [];
  const table = [header, ...rows, ...note].map((row) => row.map(csvCell).join(",")).join("\r\n");
  return `\uFEFF${table}\r\n`;
}

/** A status colour: ok green, warn amber, bad red, info blue, muted grey. */
export type Kind = "ok" | "warn" | "bad" | "info" | "muted";

export const ORDER_KIND: Record<OrderState, Kind> = {
  paid: "ok",
  pending: "warn",
  refund_needed: "bad",
  refunded: "info",
  declined: "muted",
  expired: "muted",
};

export const EVENT_STATUS_KIND: Record<EventStatus, Kind> = {
  published: "ok",
  draft: "warn",
  cancelled: "bad",
};

/** An order that waits for the organizer to return money is red whatever its status says. */
export function orderKind(order: AdminOrder): Kind {
  return refundNote(order) ? "bad" : ORDER_KIND[order.status];
}
