"use server";

import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import {
  cancelTicket,
  getEntry,
  issueTicket,
  login,
  logout,
  markOrderRefunded,
  saveAdminEvent,
  saveVenue,
  scanTicket,
  SessionExpired,
  undoCheckIn,
} from "@/lib/admin-api";
import type { EntryState, ScannedTicket, ScanResultKind } from "@/lib/admin-types";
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
  return { error: null, issued: { email: result.ticket.email, tierName: result.ticket.tierName, created: result.created, cancelled: result.ticket.status === "cancelled" } };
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
