import { mutationHeaders } from "./api-guard.ts";
import { internalKeyHeader } from "./internal-key.ts";
import type {
  AdminRole,
  BatchItem,
  BatchOutcome,
  DoorEvent,
  EventReport,
  Guest,
  Manifest,
  AdminEvent,
  AdminEventSummary,
  AdminTicket,
  AdminVenue,
  TicketBatch,
  TicketBatchDetail,
  EventInput,
  EntryState,
  EventTickets,
  ScanOutcome,
} from "./admin-types.ts";
import { SCAN_RESULTS } from "./admin-types.ts";
import type { AdminOrder, OrderList, OrderState, Overview, VenueInput } from "./admin-types.ts";

/** Server-side only. The session token never reaches the browser's JavaScript. */
const API_URL = process.env.API_URL ?? "http://127.0.0.1:8000";

/** The API refused the session: it expired, was ended, or never existed. */
export class SessionExpired extends Error {
  constructor() {
    super("Admin session is not valid");
  }
}

type Options = { token?: string; method?: string; body?: unknown };

async function request(path: string, { token, method = "GET", body }: Options = {}): Promise<Response> {
  const headers: Record<string, string> =
    method === "GET" ? internalKeyHeader() : await mutationHeaders();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
  } catch (error) {
    throw new Error(`API is unreachable (${path})`, { cause: error });
  }
  if (token && response.status === 401) throw new SessionExpired();
  return response;
}

async function json(response: Response, what: string): Promise<unknown> {
  if (!response.ok) throw new Error(`API answered ${response.status} for ${what}`);
  return response.json();
}

function list<T>(value: unknown, what: string): T[] {
  if (!Array.isArray(value)) throw new Error(`API returned ${what} in an unexpected shape`);
  return value as T[];
}

export type LoginResult =
  | { ok: true; token: string; expiresAt: string }
  | { ok: false; reason: "invalid" | "locked" };

export async function login(email: string, password: string): Promise<LoginResult> {
  const response = await request("/admin/login", { method: "POST", body: { email, password } });
  if (response.status === 401) return { ok: false, reason: "invalid" };
  if (response.status === 429) return { ok: false, reason: "locked" };
  const body = (await json(response, "/admin/login")) as { token?: unknown; expiresAt?: unknown };
  if (typeof body.token !== "string" || typeof body.expiresAt !== "string") {
    throw new Error("API returned a session in an unexpected shape");
  }
  return { ok: true, token: body.token, expiresAt: body.expiresAt };
}

/** Ending a session that is already gone is fine. */
export async function logout(token: string): Promise<void> {
  try {
    await request("/admin/logout", { token, method: "POST" });
  } catch (error) {
    if (!(error instanceof SessionExpired)) throw error;
  }
}

export async function listAdminEvents(token: string): Promise<AdminEventSummary[]> {
  return list(await json(await request("/admin/events", { token }), "/admin/events"), "events");
}

export async function listVenues(token: string): Promise<AdminVenue[]> {
  return list(await json(await request("/admin/venues", { token }), "/admin/venues"), "venues");
}

/** Returns null when the event does not exist. */
export async function getAdminEvent(token: string, id: number): Promise<AdminEvent | null> {
  const response = await request(`/admin/events/${id}`, { token });
  if (response.status === 404) return null;
  const body = await json(response, `/admin/events/${id}`);
  if (typeof body !== "object" || body === null || !("lineup" in body)) {
    throw new Error("API returned an event in an unexpected shape");
  }
  return body as AdminEvent;
}

export type SaveResult = { ok: true; id: number } | { ok: false; message: string };

/** Creates the event when `id` is null, replaces it otherwise. */
export async function saveAdminEvent(token: string, id: number | null, input: EventInput): Promise<SaveResult> {
  const response = await request(id === null ? "/admin/events" : `/admin/events/${id}`, {
    token,
    method: id === null ? "POST" : "PUT",
    body: input,
  });
  if (response.status === 409) {
    const body = (await response.json()) as { detail?: unknown };
    return { ok: false, message: conflictMessage(body.detail) };
  }
  if (response.status === 422) {
    return { ok: false, message: "Сервер відхилив дані. Перевірте поля й спробуйте ще раз." };
  }
  if (response.status === 404) return { ok: false, message: "Події вже немає. Оновіть сторінку." };
  const body = (await json(response, "save event")) as { id?: unknown };
  if (typeof body.id !== "number") throw new Error("API returned an event in an unexpected shape");
  return { ok: true, id: body.id };
}

function conflictMessage(detail: unknown): string {
  if (typeof detail === "string" && detail.includes("slug")) return "Подія з такою адресою вже є.";
  if (typeof detail === "string" && detail.includes("route number")) return "Цей номер маршруту вже зайнятий.";
  if (typeof detail === "string" && detail.startsWith("Tickets were already issued")) {
    return "На типи квитків, які ви прибираєте або перейменовуєте, вже видані квитки. Скасуйте їх або залиште тип.";
  }
  if (typeof detail === "string" && detail.startsWith("The capacity is below")) {
    return "Кількість квитків не може бути меншою за вже видані. Скасуйте зайві квитки або збільште ліміт.";
  }
  return "Подія конфліктує з іншою. Оновіть сторінку й спробуйте ще раз.";
}

/** Returns null when the event does not exist. */
export async function getEventTickets(token: string, eventId: number): Promise<EventTickets | null> {
  const path = `/admin/events/${eventId}/tickets`;
  const response = await request(path, { token });
  if (response.status === 404) return null;
  const body = (await json(response, path)) as Partial<EventTickets>;
  if (typeof body.title !== "string" || !Array.isArray(body.tiers) || !Array.isArray(body.tickets)) {
    throw new Error("API returned tickets in an unexpected shape");
  }
  return body as EventTickets;
}

export type IssueResult =
  | { ok: true; ticket: AdminTicket; created: boolean }
  | { ok: false; message: string };

/** `issueKey` makes a repeated submit return the same ticket instead of issuing a second one. */
export async function issueTicket(
  token: string,
  eventId: number,
  input: { email: string; tierName: string; issueKey: string },
): Promise<IssueResult> {
  const path = `/admin/events/${eventId}/tickets`;
  const response = await request(path, { token, method: "POST", body: input });
  if (response.status === 404) return { ok: false, message: "Події вже немає. Оновіть сторінку." };
  if (response.status === 422) {
    return { ok: false, message: "Перевірте email і тип квитка: сервер відхилив дані." };
  }
  if (response.status === 409) {
    const body = (await response.json()) as { detail?: unknown };
    return { ok: false, message: issueConflictMessage(body.detail) };
  }
  const ticket = (await json(response, path)) as AdminTicket;
  if (typeof ticket.id !== "number") throw new Error("API returned a ticket in an unexpected shape");
  return { ok: true, ticket, created: response.status === 201 };
}

function issueConflictMessage(detail: unknown): string {
  const text = typeof detail === "string" ? detail : "";
  if (text.includes("no tickets left")) return "Квитки цього типу закінчилися.";
  if (text.includes("not on sale")) return "Квитки можна видавати лише на опубліковану подію, яка ще не закінчилася.";
  return "Не вдалося видати квиток: конфлікт. Оновіть сторінку й спробуйте ще раз.";
}

export type CancelResult = "done" | "missing" | "checked_in";

/** Cancelling a ticket that is already cancelled is fine; one whose guest already entered is refused. */
export async function cancelTicket(token: string, ticketId: number): Promise<CancelResult> {
  const path = `/admin/tickets/${ticketId}/cancel`;
  const response = await request(path, { token, method: "POST" });
  if (response.status === 404) return "missing";
  if (response.status === 409) return "checked_in";
  await json(response, path);
  return "done";
}

/** Returns null when the event does not exist. */
export async function getEventOrders(token: string, eventId: number): Promise<AdminOrder[] | null> {
  const path = `/admin/events/${eventId}/orders`;
  const response = await request(path, { token });
  if (response.status === 404) return null;
  const body = (await json(response, path)) as { orders?: unknown };
  if (!Array.isArray(body.orders)) throw new Error("API returned orders in an unexpected shape");
  return body.orders as AdminOrder[];
}

export type RefundResult = "done" | "missing" | "not_paid" | "checked_in";

/** Records that the money was already returned in the provider's cabinet; the tickets get cancelled. */
export async function markOrderRefunded(token: string, orderId: number): Promise<RefundResult> {
  const path = `/admin/orders/${orderId}/refunded`;
  const response = await request(path, { token, method: "POST" });
  if (response.status === 404) return "missing";
  if (response.status === 409) {
    const body = (await response.json().catch(() => ({}))) as { detail?: unknown };
    return typeof body.detail === "string" && body.detail.includes("entered") ? "checked_in" : "not_paid";
  }
  await json(response, path);
  return "done";
}

/** Returns null when the event does not exist. */
export async function getEntry(token: string, eventId: number): Promise<EntryState | null> {
  const path = `/admin/events/${eventId}/entry`;
  const response = await request(path, { token });
  if (response.status === 404) return null;
  const body = (await json(response, path)) as Partial<EntryState>;
  if (
    typeof body.title !== "string" ||
    typeof body.checkedIn !== "number" ||
    typeof body.total !== "number" ||
    !Array.isArray(body.recent)
  ) {
    throw new Error("API returned the entry state in an unexpected shape");
  }
  return body as EntryState;
}

/** Marks the ticket as entered. Returns null when the event does not exist. */
export async function scanTicket(token: string, eventId: number, code: string): Promise<ScanOutcome | null> {
  const path = `/admin/events/${eventId}/scan`;
  const response = await request(path, { token, method: "POST", body: { code } });
  if (response.status === 404) return null;
  const body = (await json(response, path)) as Partial<ScanOutcome>;
  if (
    typeof body.result !== "string" ||
    !SCAN_RESULTS.includes(body.result) ||
    typeof body.checkedIn !== "number" ||
    typeof body.total !== "number"
  ) {
    throw new Error("API returned a scan result in an unexpected shape");
  }
  return { result: body.result, ticket: body.ticket ?? null, checkedIn: body.checkedIn, total: body.total };
}

/** Undoing an entry that is not marked is fine. Returns false when the ticket does not exist. */
export async function undoCheckIn(token: string, ticketId: number): Promise<boolean> {
  const path = `/admin/tickets/${ticketId}/undo-check-in`;
  const response = await request(path, { token, method: "POST" });
  if (response.status === 404) return false;
  await json(response, path);
  return true;
}

export async function getOverview(token: string): Promise<Overview> {
  const body = (await json(await request("/admin/overview", { token }), "/admin/overview")) as Partial<Overview>;
  if (typeof body.ticketsSold !== "number" || typeof body.refundNeeded !== "number") {
    throw new Error("API returned the overview in an unexpected shape");
  }
  return body as Overview;
}

export type OrderFilters = { status?: OrderState; q?: string; eventId?: number; refund?: boolean };

export async function listAllOrders(token: string, filters: OrderFilters = {}): Promise<OrderList> {
  const params = new URLSearchParams();
  if (filters.status) params.set("status", filters.status);
  if (filters.q) params.set("q", filters.q);
  if (filters.eventId) params.set("event_id", String(filters.eventId));
  if (filters.refund) params.set("refund", "true");
  const path = `/admin/orders${params.size > 0 ? `?${params}` : ""}`;
  const body = (await json(await request(path, { token }), "/admin/orders")) as Partial<OrderList>;
  if (!Array.isArray(body.orders) || typeof body.counts !== "object" || body.counts === null) {
    throw new Error("API returned orders in an unexpected shape");
  }
  return {
    orders: body.orders,
    counts: body.counts,
    needsRefund: typeof body.needsRefund === "number" ? body.needsRefund : 0,
    truncated: body.truncated === true,
  };
}

export type VenueResult = { ok: true } | { ok: false; message: string };

/** Creates the venue when `id` is null, replaces it otherwise. */
export async function saveVenue(token: string, id: number | null, input: VenueInput): Promise<VenueResult> {
  const response = await request(id === null ? "/admin/venues" : `/admin/venues/${id}`, {
    token,
    method: id === null ? "POST" : "PUT",
    body: input,
  });
  if (response.status === 409) return { ok: false, message: "Майданчик із такою назвою вже є." };
  if (response.status === 422) return { ok: false, message: "Заповніть назву й адресу." };
  if (response.status === 404) return { ok: false, message: "Майданчика вже немає. Оновіть сторінку." };
  await json(response, "save venue");
  return { ok: true };
}

/** Who is signed in. A scanner account may only use the door pages. */
export async function getMe(token: string): Promise<{ email: string; role: AdminRole }> {
  const body = (await json(await request("/admin/me", { token }), "/admin/me")) as Record<string, unknown>;
  if (typeof body.email !== "string") throw new Error("API returned the account in an unexpected shape");
  return { email: body.email, role: body.role === "scanner" ? "scanner" : "admin" };
}

export async function listDoorEvents(token: string): Promise<DoorEvent[]> {
  const path = "/admin/entry/events";
  return list<DoorEvent>(await json(await request(path, { token }), path), "the door events");
}

/** Hashed codes of one event, for judging tickets with no connection. Null when the event is gone. */
export async function getManifest(token: string, eventId: number): Promise<Manifest | null> {
  const path = `/admin/events/${eventId}/manifest`;
  const response = await request(path, { token });
  if (response.status === 404) return null;
  const body = (await json(response, path)) as Partial<Manifest>;
  if (typeof body.generatedAt !== "string" || !Array.isArray(body.tickets)) {
    throw new Error("API returned the manifest in an unexpected shape");
  }
  return body as Manifest;
}

/** Applies scans that were made offline. Null when the event is gone. */
export async function scanBatch(token: string, eventId: number, items: BatchItem[]): Promise<BatchOutcome | null> {
  const path = `/admin/events/${eventId}/scan-batch`;
  const response = await request(path, { token, method: "POST", body: { items } });
  if (response.status === 404) return null;
  const body = (await json(response, path)) as Partial<BatchOutcome>;
  if (!Array.isArray(body.results) || typeof body.checkedIn !== "number" || typeof body.total !== "number") {
    throw new Error("API returned the batch result in an unexpected shape");
  }
  return body as BatchOutcome;
}

export async function searchGuests(token: string, eventId: number, query: string): Promise<Guest[]> {
  const path = `/admin/events/${eventId}/guests?q=${encodeURIComponent(query)}`;
  const response = await request(path, { token });
  if (response.status === 404 || response.status === 422) return [];
  return list<Guest>(await json(response, path), "the guests");
}

/** Checks a guest in by ticket without a code. Null when the ticket is not of this event. */
export async function checkInGuest(token: string, eventId: number, ticketId: number): Promise<ScanOutcome | null> {
  const path = `/admin/events/${eventId}/tickets/${ticketId}/check-in`;
  const response = await request(path, { token, method: "POST" });
  if (response.status === 404) return null;
  const body = (await json(response, path)) as Partial<ScanOutcome>;
  if (typeof body.result !== "string" || !SCAN_RESULTS.includes(body.result)) {
    throw new Error("API returned a check-in result in an unexpected shape");
  }
  return { result: body.result, ticket: body.ticket ?? null, checkedIn: body.checkedIn ?? 0, total: body.total ?? 0 };
}

export type SendResult = "sent" | "cancelled" | "mail_down" | "gone";

/** Emails the ticket link to the ticket's holder. */
export async function sendTicketEmail(token: string, ticketId: number): Promise<SendResult> {
  const path = `/admin/tickets/${ticketId}/send`;
  const response = await request(path, { token, method: "POST" });
  if (response.status === 204) return "sent";
  if (response.status === 404) return "gone";
  if (response.status === 409) return "cancelled";
  if (response.status === 502 || response.status === 503) return "mail_down";
  await json(response, path);
  return "sent";
}

/** Returns null when the event does not exist. */
export async function getReport(token: string, eventId: number): Promise<EventReport | null> {
  const path = `/admin/events/${eventId}/report`;
  const response = await request(path, { token });
  if (response.status === 404) return null;
  const body = (await json(response, path)) as Partial<EventReport>;
  if (typeof body.sold !== "number" || !Array.isArray(body.tiers) || !Array.isArray(body.entriesByHour)) {
    throw new Error("API returned the report in an unexpected shape");
  }
  return body as EventReport;
}

/** Returns null when the event does not exist. */
export async function listBatches(token: string, eventId: number): Promise<TicketBatch[] | null> {
  const path = `/admin/events/${eventId}/batches`;
  const response = await request(path, { token });
  if (response.status === 404) return null;
  const body = await json(response, path);
  if (!Array.isArray(body)) throw new Error("API returned batches in an unexpected shape");
  return body as TicketBatch[];
}

export type MakeBatchResult = { ok: true; batch: TicketBatchDetail } | { ok: false; message: string };

/** `createKey` makes a repeated submit return the same batch instead of making a second one. */
export async function createBatch(
  token: string,
  eventId: number,
  input: { tierName: string; label: string; quantity: number; createKey: string },
): Promise<MakeBatchResult> {
  const path = `/admin/events/${eventId}/batches`;
  const response = await request(path, { token, method: "POST", body: input });
  if (response.status === 404) return { ok: false, message: "Події вже немає. Оновіть сторінку." };
  if (response.status === 422) return { ok: false, message: "Перевірте тип квитка, підпис і кількість." };
  if (response.status === 409) {
    const body = (await response.json()) as { detail?: unknown };
    const text = typeof body.detail === "string" ? body.detail : "";
    if (text.includes("places left")) return { ok: false, message: "У цьому типі немає стільки вільних місць." };
    if (text.includes("over")) return { ok: false, message: "Подію скасовано або вона вже закінчилась." };
    return { ok: false, message: "Конфлікт: оновіть сторінку й спробуйте ще раз." };
  }
  const batch = (await json(response, path)) as TicketBatchDetail;
  if (typeof batch.id !== "number" || !Array.isArray(batch.tickets)) {
    throw new Error("API returned a batch in an unexpected shape");
  }
  return { ok: true, batch };
}

/** Returns null when the batch does not exist. The codes in it are secrets: show them to managers only. */
export async function getBatch(token: string, batchId: number): Promise<TicketBatchDetail | null> {
  const path = `/admin/batches/${batchId}`;
  const response = await request(path, { token });
  if (response.status === 404) return null;
  const batch = (await json(response, path)) as TicketBatchDetail;
  if (typeof batch.id !== "number" || !Array.isArray(batch.tickets)) {
    throw new Error("API returned a batch in an unexpected shape");
  }
  return batch;
}

/** How many tickets it cancelled, or null when the batch does not exist. */
export async function cancelBatch(token: string, batchId: number): Promise<number | null> {
  const path = `/admin/batches/${batchId}/cancel`;
  const response = await request(path, { token, method: "POST" });
  if (response.status === 404) return null;
  const body = (await json(response, path)) as { cancelled?: unknown };
  if (typeof body.cancelled !== "number") throw new Error("API returned a cancellation in an unexpected shape");
  return body.cancelled;
}
