"use server";

import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import {
  cancelBatch,
  cancelTicket,
  createBatch,
  checkInGuest,
  getEntry,
  getManifest,
  issueTicket,
  login,
  logout,
  markOrderRefunded,
  saveAdminEvent,
  saveVenue,
  scanBatch,
  scanTicket,
  searchGuests,
  sendTicketEmail,
  SessionExpired,
  undoCheckIn,
} from "@/lib/admin-api";
import type {
  BatchItem,
  BatchOutcome,
  EntryState,
  Guest,
  Manifest,
  ScannedTicket,
  ScanResultKind,
} from "@/lib/admin-types";
import { cleanCode } from "@/lib/scan-logic";
import { validateEventForm, type EventFormValues } from "@/lib/admin-form";
import {
  clearSessionToken,
  getSessionToken,
  LOGIN_PATH,
  requireSessionToken,
  setSessionToken,
} from "@/lib/admin-session";
import { EVENTS_TAG } from "@/lib/queries";

export type LoginState = { error: string | null };
export type SaveState = { errors: string[] };

const MAX_FIELD = 1024;

export async function loginAction(_previous: LoginState, formData: FormData): Promise<LoginState> {
  const email = formData.get("email");
  const password = formData.get("password");
  if (typeof email !== "string" || typeof password !== "string" || !email.trim() || !password) {
    return { error: "Введіть email і пароль." };
  }
  if (email.length > MAX_FIELD || password.length > MAX_FIELD) {
    return { error: "Неправильний email або пароль." };
  }

  let result;
  try {
    result = await login(email, password);
  } catch (error) {
    console.error("Admin sign-in failed", error);
    return { error: "Сервер недоступний. Спробуйте за хвилину." };
  }
  if (!result.ok) {
    return {
      error:
        result.reason === "locked"
          ? "Забагато невдалих спроб. Спробуйте через 15 хвилин."
          : "Неправильний email або пароль.",
    };
  }
  await setSessionToken(result.token, result.expiresAt);
  redirect("/admin");
}

export async function logoutAction(): Promise<void> {
  const token = await getSessionToken();
  if (token) {
    try {
      await logout(token);
    } catch (error) {
      // The cookie is dropped either way; the session then just expires on its own.
      console.error("Admin sign-out failed", error);
    }
  }
  await clearSessionToken();
  redirect(LOGIN_PATH);
}

/** `id` is null for a new event. The server validates again: the browser form is only a convenience. */
export async function saveEventAction(id: number | null, values: EventFormValues): Promise<SaveState> {
  if (id !== null && !(Number.isSafeInteger(id) && id > 0)) return { errors: ["Невідома подія."] };
  // Session first: an anonymous caller must not reach the validation of arbitrary input.
  const token = await requireSessionToken();
  const checked = validateEventForm(values);
  if (!checked.ok) return { errors: checked.errors };

  let result;
  try {
    result = await saveAdminEvent(token, id, checked.input);
  } catch (error) {
    if (error instanceof SessionExpired) {
      await clearSessionToken();
      redirect(LOGIN_PATH);
    }
    console.error("Saving an event failed", error);
    return { errors: ["Не вдалося зберегти: сервер недоступний. Спробуйте ще раз."] };
  }
  if (!result.ok) return { errors: [result.message] };

  // Public pages read events through this tag; drop it so the change shows at once.
  updateTag(EVENTS_TAG);
  redirect("/admin");
}

export type IssueState = { error: string | null; issued: { email: string; tierName: string; created: boolean; cancelled: boolean } | null };

const ISSUE_KEY = /^[\w-]{8,64}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isId(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

/** Issues one ticket to an email. The same `issueKey` sent twice yields one ticket. */
export async function issueTicketAction(
  eventId: number,
  input: { email: string; tierName: string; issueKey: string },
): Promise<IssueState> {
  if (!isId(eventId)) return { error: "Невідома подія.", issued: null };
  const token = await requireSessionToken();
  const email = typeof input.email === "string" ? input.email.trim() : "";
  const tierName = typeof input.tierName === "string" ? input.tierName : "";
  if (email.length > 254 || !EMAIL.test(email)) return { error: "Введіть коректний email.", issued: null };
  if (!tierName || tierName.length > 80) return { error: "Оберіть тип квитка.", issued: null };
  if (typeof input.issueKey !== "string" || !ISSUE_KEY.test(input.issueKey)) {
    return { error: "Оновіть сторінку й спробуйте ще раз.", issued: null };
  }

  let result;
  try {
    result = await issueTicket(token, eventId, { email, tierName, issueKey: input.issueKey });
  } catch (error) {
    if (error instanceof SessionExpired) {
      await clearSessionToken();
      redirect(LOGIN_PATH);
    }
    console.error("Issuing a ticket failed", error);
    return { error: "Сервер недоступний. Спробуйте ще раз: повторне надсилання не створить дубль.", issued: null };
  }
  if (!result.ok) return { error: result.message, issued: null };

  // The public status of a tier depends on how many tickets are left.
  updateTag(EVENTS_TAG);
  revalidatePath(`/admin/events/${eventId}/tickets`);
  return { error: null, issued: { email: result.ticket.email ?? "", tierName: result.ticket.tierName, created: result.created, cancelled: result.ticket.status === "cancelled" } };
}

export async function cancelTicketAction(eventId: number, ticketId: number): Promise<{ error: string | null }> {
  if (!isId(eventId) || !isId(ticketId)) return { error: "Невідомий квиток." };
  const token = await requireSessionToken();
  let found;
  try {
    found = await cancelTicket(token, ticketId);
  } catch (error) {
    if (error instanceof SessionExpired) {
      await clearSessionToken();
      redirect(LOGIN_PATH);
    }
    console.error("Cancelling a ticket failed", error);
    return { error: "Не вдалося скасувати: сервер недоступний. Спробуйте ще раз." };
  }
  if (found === "missing") return { error: "Квитка вже немає. Оновіть сторінку." };
  if (found === "checked_in") return { error: "Гість уже зайшов. Спершу скасуйте відмітку про вхід." };
  updateTag(EVENTS_TAG);
  revalidatePath(`/admin/events/${eventId}/tickets`);
  return { error: null };
}

export async function markRefundedAction(eventId: number, orderId: number): Promise<{ error: string | null }> {
  if (!isId(eventId) || !isId(orderId)) return { error: "Невідоме замовлення." };
  const token = await requireSessionToken();
  let found;
  try {
    found = await markOrderRefunded(token, orderId);
  } catch (error) {
    if (error instanceof SessionExpired) {
      await clearSessionToken();
      redirect(LOGIN_PATH);
    }
    console.error("Marking an order as refunded failed", error);
    return { error: "Не вдалося позначити: сервер недоступний. Спробуйте ще раз." };
  }
  if (found === "missing") return { error: "Замовлення вже немає. Оновіть сторінку." };
  if (found === "not_paid") return { error: "Це замовлення не оплачене, повертати нічого." };
  if (found === "checked_in") return { error: "Гість уже зайшов. Спершу скасуйте відмітку про вхід." };
  updateTag(EVENTS_TAG);
  // The overview, the order list and the menu counter all change with a refund.
  revalidatePath("/admin", "layout");
  return { error: null };
}

export type ScanState = {
  error: string | null;
  result: ScanResultKind | null;
  ticket: ScannedTicket | null;
  /** Fresh counter and latest entries; null when they could not be loaded. */
  entry: EntryState | null;
};

async function loadEntry(token: string, eventId: number): Promise<EntryState | null> {
  try {
    return await getEntry(token, eventId);
  } catch (error) {
    if (error instanceof SessionExpired) throw error;
    // The scan itself succeeded; losing the counter must not hide its result.
    console.error("Loading the entry state failed", error);
    return null;
  }
}

/** Checks one scanned or typed code in at the door of one event. */
export async function scanAction(eventId: number, rawCode: string): Promise<ScanState> {
  if (!isId(eventId)) return { error: "Невідома подія.", result: null, ticket: null, entry: null };
  const token = await requireSessionToken();
  // Anything that cannot be one of our codes (a foreign QR, a typo) is refused without a request.
  const code = typeof rawCode === "string" ? cleanCode(rawCode) : null;
  if (code === null) return { error: null, result: "unknown", ticket: null, entry: null };

  let outcome;
  let entry;
  try {
    outcome = await scanTicket(token, eventId, code);
    entry = outcome ? await loadEntry(token, eventId) : null;
  } catch (error) {
    if (error instanceof SessionExpired) {
      await clearSessionToken();
      redirect(LOGIN_PATH);
    }
    console.error("Scanning a ticket failed", error);
    return { error: "Сервер недоступний. Спробуйте відсканувати ще раз.", result: null, ticket: null, entry: null };
  }
  if (!outcome) return { error: "Події вже немає. Оновіть сторінку.", result: null, ticket: null, entry: null };
  return { error: null, result: outcome.result, ticket: outcome.ticket, entry };
}

/** For an operator's mistake: lets the guest be scanned again and the ticket be cancelled. */
export async function undoCheckInAction(
  eventId: number,
  ticketId: number,
): Promise<{ error: string | null; entry: EntryState | null }> {
  if (!isId(eventId) || !isId(ticketId)) return { error: "Невідомий квиток.", entry: null };
  const token = await requireSessionToken();
  let found;
  let entry;
  try {
    found = await undoCheckIn(token, ticketId);
    entry = found ? await loadEntry(token, eventId) : null;
  } catch (error) {
    if (error instanceof SessionExpired) {
      await clearSessionToken();
      redirect(LOGIN_PATH);
    }
    console.error("Undoing a check-in failed", error);
    return { error: "Не вдалося скасувати відмітку: сервер недоступний. Спробуйте ще раз.", entry: null };
  }
  if (!found) return { error: "Квитка вже немає. Оновіть сторінку.", entry: null };
  revalidatePath(`/admin/events/${eventId}/tickets`);
  return { error: null, entry };
}

export type VenueState = { error: string | null; saved: boolean };

const VENUE_LIMITS = { name: 120, address: 240, shelter: 2000 } as const;

/** `id` is null for a new venue. The server validates again. */
export async function saveVenueAction(
  id: number | null,
  _previous: VenueState,
  formData: FormData,
): Promise<VenueState> {
  if (id !== null && !isId(id)) return { error: "Невідомий майданчик.", saved: false };
  const token = await requireSessionToken();
  const field = (name: keyof typeof VENUE_LIMITS) => {
    const value = formData.get(name);
    return typeof value === "string" ? value.trim() : "";
  };
  const input = { name: field("name"), address: field("address"), shelter: field("shelter") };
  if (!input.name || !input.address) return { error: "Заповніть назву й адресу.", saved: false };
  for (const [key, max] of Object.entries(VENUE_LIMITS)) {
    if (input[key as keyof typeof VENUE_LIMITS].length > max) {
      return { error: `Задовге значення: не більше ${max} символів.`, saved: false };
    }
  }

  let result;
  try {
    result = await saveVenue(token, id, input);
  } catch (error) {
    if (error instanceof SessionExpired) {
      await clearSessionToken();
      redirect(LOGIN_PATH);
    }
    console.error("Saving a venue failed", error);
    return { error: "Не вдалося зберегти: сервер недоступний. Спробуйте ще раз.", saved: false };
  }
  if (!result.ok) return { error: result.message, saved: false };
  // Venue names show on public pages and in the event form.
  updateTag(EVENTS_TAG);
  revalidatePath("/admin/venues");
  return { error: null, saved: true };
}

/** Runs a call with the session token; an ended session sends the user to the sign-in page. */
async function guarded<T>(what: string, work: (token: string) => Promise<T>): Promise<{ ok: true; value: T } | { ok: false }> {
  const token = await requireSessionToken();
  try {
    return { ok: true, value: await work(token) };
  } catch (error) {
    if (!(error instanceof SessionExpired)) {
      console.error(`${what} failed`, error);
      return { ok: false };
    }
  }
  await clearSessionToken();
  redirect(LOGIN_PATH);
}

/** The hashed codes of one event, for the scanner to keep on the device. */
export async function manifestAction(eventId: number): Promise<Manifest | null> {
  if (!isId(eventId)) return null;
  const result = await guarded("Loading the manifest", (token) => getManifest(token, eventId));
  return result.ok ? result.value : null;
}

const MAX_BATCH = 200;
const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:\d{2})$/;

export type SyncState = { outcome: BatchOutcome | null; error: string | null };

/** Sends admissions that were made offline. Anything malformed is refused before a request. */
export async function syncAction(eventId: number, items: BatchItem[]): Promise<SyncState> {
  if (!isId(eventId) || !Array.isArray(items) || items.length === 0 || items.length > MAX_BATCH) {
    return { outcome: null, error: "Некоректний запит." };
  }
  const clean: BatchItem[] = [];
  for (const item of items) {
    const code = typeof item?.code === "string" ? cleanCode(item.code) : null;
    const at = typeof item?.scannedAt === "string" ? item.scannedAt : "";
    if (code === null || !ISO_WITH_ZONE.test(at) || Number.isNaN(Date.parse(at))) {
      return { outcome: null, error: "Некоректний запит." };
    }
    clean.push({ code, scannedAt: at });
  }
  const result = await guarded("Syncing scans", (token) => scanBatch(token, eventId, clean));
  if (!result.ok) return { outcome: null, error: "Немає зв’язку з сервером." };
  if (result.value === null) return { outcome: null, error: "Події вже немає." };
  return { outcome: result.value, error: null };
}

export type GuestSearchState = { guests: Guest[]; error: string | null };

/** Finds a guest by part of the email (at least three characters). */
export async function searchGuestsAction(eventId: number, query: string): Promise<GuestSearchState> {
  const text = typeof query === "string" ? query.trim() : "";
  if (!isId(eventId) || text.length < 3 || text.length > 100) return { guests: [], error: null };
  const result = await guarded("Searching guests", (token) => searchGuests(token, eventId, text));
  return result.ok ? { guests: result.value, error: null } : { guests: [], error: "Немає зв’язку з сервером." };
}

/** Checks a found guest in by ticket, for someone who has no QR at hand. */
export async function checkInGuestAction(eventId: number, ticketId: number): Promise<ScanState> {
  if (!isId(eventId) || !isId(ticketId)) return { error: "Невідомий квиток.", result: null, ticket: null, entry: null };
  const result = await guarded("Checking a guest in", async (token) => {
    const outcome = await checkInGuest(token, eventId, ticketId);
    return { outcome, entry: outcome ? await loadEntry(token, eventId) : null };
  });
  if (!result.ok) return { error: "Сервер недоступний. Спробуйте ще раз.", result: null, ticket: null, entry: null };
  const { outcome, entry } = result.value;
  if (!outcome) return { error: "Квитка вже немає. Оновіть сторінку.", result: null, ticket: null, entry: null };
  return { error: null, result: outcome.result, ticket: outcome.ticket, entry };
}

export type SendState = { error: string | null; sent: boolean };

/** Emails the ticket link to the holder again. */
export async function sendTicketAction(ticketId: number): Promise<SendState> {
  if (!isId(ticketId)) return { error: "Невідомий квиток.", sent: false };
  const result = await guarded("Emailing a ticket", (token) => sendTicketEmail(token, ticketId));
  if (!result.ok) return { error: "Сервер недоступний. Спробуйте ще раз.", sent: false };
  switch (result.value) {
    case "sent":
      return { error: null, sent: true };
    case "cancelled":
      return { error: "Квиток скасовано, лист не надіслано.", sent: false };
    case "gone":
      return { error: "Квитка вже немає. Оновіть сторінку.", sent: false };
    case "mail_down":
      return { error: "Пошта поки не підключена або недоступна.", sent: false };
  }
}

export type BatchState = { error: string | null; made: { label: string; quantity: number; batchId: number } | null };

const MAX_BATCH_SIZE = 500;

/** Makes a batch of tickets. The same `createKey` sent twice yields one batch. */
export async function createBatchAction(
  eventId: number,
  input: { tierName: string; label: string; quantity: number; createKey: string },
): Promise<BatchState> {
  if (!isId(eventId)) return { error: "Невідома подія.", made: null };
  const tierName = typeof input.tierName === "string" ? input.tierName : "";
  const label = typeof input.label === "string" ? input.label.trim() : "";
  if (!tierName || tierName.length > 80) return { error: "Оберіть тип квитка.", made: null };
  if (!label || label.length > 80) return { error: "Додайте підпис до 80 символів, наприклад «Каса».", made: null };
  if (!Number.isInteger(input.quantity) || input.quantity < 1 || input.quantity > MAX_BATCH_SIZE) {
    return { error: `Кількість від 1 до ${MAX_BATCH_SIZE}.`, made: null };
  }
  if (typeof input.createKey !== "string" || !ISSUE_KEY.test(input.createKey)) {
    return { error: "Оновіть сторінку й спробуйте ще раз.", made: null };
  }
  const result = await guarded("Making a batch", (token) =>
    createBatch(token, eventId, { tierName, label, quantity: input.quantity, createKey: input.createKey }),
  );
  if (!result.ok) {
    return { error: "Сервер недоступний. Спробуйте ще раз: повторне надсилання не створить дубль.", made: null };
  }
  if (!result.value.ok) return { error: result.value.message, made: null };
  // The public status of a tier depends on how many places are left.
  updateTag(EVENTS_TAG);
  revalidatePath(`/admin/events/${eventId}/tickets`);
  const { batch } = result.value;
  return { error: null, made: { label: batch.label, quantity: batch.quantity, batchId: batch.id } };
}

/** Cancels the tickets of a batch that nobody has used. */
export async function cancelBatchAction(eventId: number, batchId: number): Promise<{ error: string | null; cancelled: number }> {
  if (!isId(eventId) || !isId(batchId)) return { error: "Невідомий пакет.", cancelled: 0 };
  const result = await guarded("Cancelling a batch", (token) => cancelBatch(token, batchId));
  if (!result.ok) return { error: "Сервер недоступний. Спробуйте ще раз.", cancelled: 0 };
  if (result.value === null) return { error: "Пакета вже немає. Оновіть сторінку.", cancelled: 0 };
  updateTag(EVENTS_TAG);
  revalidatePath(`/admin/events/${eventId}/tickets`);
  return { error: null, cancelled: result.value };
}
