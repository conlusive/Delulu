import { mutationHeaders } from "./api-guard.ts";
import { internalKeyHeader } from "./internal-key.ts";

/** Server-side only. The guest session token never reaches the browser's JavaScript. */
const API_URL = process.env.API_URL ?? "http://127.0.0.1:8000";

/** The API refused the session: it expired, was ended, or never existed. */
export class SessionExpired extends Error {
  constructor() {
    super("Account session is not valid");
  }
}

type Options = { token?: string; body?: unknown };

async function post(path: string, { token, body }: Options = {}): Promise<Response> {
  return request(path, "POST", { token, body });
}

async function request(path: string, method: string, { token, body }: Options): Promise<Response> {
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
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    throw new Error(`API is unreachable (${path})`, { cause: error });
  }
  if (token && response.status === 401) throw new SessionExpired();
  return response;
}

/** Whether guests must prove their email with a code (off while mail is not set up). */
export async function getEmailVerification(): Promise<boolean> {
  const response = await request("/account/config", "GET", {});
  if (!response.ok) throw new Error(`API answered ${response.status} for /account/config`);
  const body = (await response.json()) as { emailVerification?: unknown };
  if (typeof body.emailVerification !== "boolean") {
    throw new Error("API returned the account config in an unexpected shape");
  }
  return body.emailVerification;
}

export type RequestCodeResult = { ok: true } | { ok: false; reason: "invalid" | "limited" };

export async function requestCode(email: string): Promise<RequestCodeResult> {
  const response = await post("/account/request-code", { body: { email } });
  if (response.status === 204) return { ok: true };
  if (response.status === 422) return { ok: false, reason: "invalid" };
  if (response.status === 429) return { ok: false, reason: "limited" };
  throw new Error(`API answered ${response.status} for /account/request-code`);
}

export type VerifyResult = { ok: true; token: string; expiresAt: string } | { ok: false };

export async function verifyCode(email: string, code: string): Promise<VerifyResult> {
  const response = await post("/account/verify", { body: { email, code } });
  if (response.status === 401 || response.status === 422) return { ok: false };
  if (!response.ok) throw new Error(`API answered ${response.status} for /account/verify`);
  const body = (await response.json()) as { token?: unknown; expiresAt?: unknown };
  if (typeof body.token !== "string" || typeof body.expiresAt !== "string") {
    throw new Error("API returned a session in an unexpected shape");
  }
  return { ok: true, token: body.token, expiresAt: body.expiresAt };
}

type SessionBody = { token?: unknown; expiresAt?: unknown };

/** Both sign-in calls answer with the same session shape. */
function readSession(body: SessionBody): { token: string; expiresAt: string } {
  if (typeof body.token !== "string" || typeof body.expiresAt !== "string") {
    throw new Error("API returned a session in an unexpected shape");
  }
  return { token: body.token, expiresAt: body.expiresAt };
}

export type PasswordLoginResult =
  | { ok: true; token: string; expiresAt: string }
  | { ok: false; reason: "wrong" | "limited" };

export async function passwordLogin(email: string, password: string): Promise<PasswordLoginResult> {
  const response = await post("/account/login", { body: { email, password } });
  if (response.status === 401 || response.status === 422) return { ok: false, reason: "wrong" };
  if (response.status === 429) return { ok: false, reason: "limited" };
  if (!response.ok) throw new Error(`API answered ${response.status} for /account/login`);
  return { ok: true, ...readSession((await response.json()) as SessionBody) };
}

export type SetPasswordResult =
  | { ok: true; token: string; expiresAt: string }
  | { ok: false; reason: "code" | "invalid" };

/** Registration and password reset: the emailed code proves the address. */
export async function setPassword(
  email: string,
  code: string,
  password: string,
): Promise<SetPasswordResult> {
  const response = await post("/account/set-password", { body: { email, code, password } });
  if (response.status === 401) return { ok: false, reason: "code" };
  if (response.status === 422) return { ok: false, reason: "invalid" };
  if (!response.ok) throw new Error(`API answered ${response.status} for /account/set-password`);
  return { ok: true, ...readSession((await response.json()) as SessionBody) };
}

export type RegisterResult =
  | { ok: true; token: string; expiresAt: string }
  | { ok: false; reason: "taken" | "invalid" };

/** Registration by email and password alone; the API offers it only while verification is off. */
export async function registerAccount(email: string, password: string): Promise<RegisterResult> {
  const response = await post("/account/register", { body: { email, password } });
  if (response.status === 409) return { ok: false, reason: "taken" };
  if (response.status === 422) return { ok: false, reason: "invalid" };
  if (!response.ok) throw new Error(`API answered ${response.status} for /account/register`);
  return { ok: true, ...readSession((await response.json()) as SessionBody) };
}

export type ChangePasswordResult = "done" | "wrong" | "limited" | "invalid";

export async function changePassword(
  token: string,
  currentPassword: string,
  newPassword: string,
): Promise<ChangePasswordResult> {
  const response = await post("/account/change-password", { token, body: { currentPassword, newPassword } });
  if (response.status === 204) return "done";
  if (response.status === 403) return "wrong";
  if (response.status === 429) return "limited";
  if (response.status === 422) return "invalid";
  throw new Error(`API answered ${response.status} for /account/change-password`);
}

export async function getAccount(token: string): Promise<{ email: string; hasPassword: boolean }> {
  const response = await request("/account/me", "GET", { token });
  if (!response.ok) throw new Error(`API answered ${response.status} for /account/me`);
  const body = (await response.json()) as { email?: unknown; hasPassword?: unknown };
  if (typeof body.email !== "string") throw new Error("API returned the account in an unexpected shape");
  // An older API answers without the flag; assume a password then, the safer default for the form.
  return { email: body.email, hasPassword: body.hasPassword !== false };
}

/** Ending a session that is already gone is fine. */
export async function logout(token: string): Promise<void> {
  try {
    await post("/account/logout", { token });
  } catch (error) {
    if (!(error instanceof SessionExpired)) throw error;
  }
}

export type MyTicket = {
  code: string;
  status: "valid" | "cancelled";
  tierName: string;
  priceUah: number;
  /** True once the event is over; the server decides, so no page depends on the current time. */
  ended: boolean;
  /** none: nothing to do; can_request: the guest may ask; requested: waiting for the organizer. */
  refund: "none" | "can_request" | "requested";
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

export type RefundRequestResult = "done" | "refused" | "missing";

/** Asks the organizer to return the money for the order of this ticket. */
export async function requestRefund(token: string, code: string): Promise<RefundRequestResult> {
  const response = await post(`/account/tickets/${encodeURIComponent(code)}/refund-request`, { token });
  if (response.status === 204) return "done";
  if (response.status === 404) return "missing";
  if (response.status === 409) return "refused";
  throw new Error(`API answered ${response.status} for the refund request`);
}

export async function getTickets(token: string): Promise<MyTicket[]> {
  const response = await request("/account/tickets", "GET", { token });
  if (!response.ok) throw new Error(`API answered ${response.status} for /account/tickets`);
  const body: unknown = await response.json();
  if (!Array.isArray(body)) throw new Error("API returned tickets in an unexpected shape");
  return body as MyTicket[];
}
