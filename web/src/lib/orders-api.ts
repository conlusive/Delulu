import { mutationHeaders } from "./api-guard.ts";
import { internalKeyHeader } from "./internal-key.ts";

/** Server-side only: the browser never talks to the API directly. */
const API_URL = process.env.API_URL ?? "http://127.0.0.1:8000";

/** Same shape as the `Reference` path parameter of the API: 128 random bits in hex. */
export function isOrderReference(value: string): boolean {
  return /^[0-9a-f]{32}$/.test(value);
}

async function request(path: string, init: RequestInit = {}): Promise<Response> {
  const guard = init.method && init.method !== "GET" ? await mutationHeaders() : internalKeyHeader();
  try {
    return await fetch(`${API_URL}${path}`, {
      ...init,
      headers: { ...guard, ...init.headers },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    throw new Error(`API is unreachable (${path})`, { cause: error });
  }
}

export type CreateOrderInput = {
  eventSlug: string;
  tierName: string;
  quantity: number;
  email: string;
  requestKey: string;
};

export type CreateOrderResult =
  | { ok: true; reference: string }
  | { ok: false; reason: "closed" | "limited" | "invalid" | "unavailable" };

export async function createOrder(input: CreateOrderInput): Promise<CreateOrderResult> {
  const response = await request("/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (response.status === 201 || response.status === 200) {
    const body = (await response.json()) as { reference?: unknown };
    if (typeof body.reference !== "string" || !isOrderReference(body.reference)) {
      throw new Error("API returned an order in an unexpected shape");
    }
    return { ok: true, reference: body.reference };
  }
  // 404 unknown event, 409 sold out / not on sale / key reused: nothing the buyer can fix by retrying.
  if (response.status === 404 || response.status === 409) return { ok: false, reason: "closed" };
  if (response.status === 429) return { ok: false, reason: "limited" };
  if (response.status === 422) return { ok: false, reason: "invalid" };
  if (response.status === 503) return { ok: false, reason: "unavailable" };
  throw new Error(`API answered ${response.status} for /orders`);
}

export type OrderStatus = "pending" | "paid" | "expired" | "declined" | "refund_needed" | "refunded";

export type PublicOrder = {
  reference: string;
  status: OrderStatus;
  eventTitle: string;
  eventSlug: string;
  tierName: string;
  quantity: number;
  amountUah: number;
  expiresAt: string;
};

/** Returns null for an unknown reference. */
export async function getOrder(reference: string): Promise<PublicOrder | null> {
  if (!isOrderReference(reference)) return null;
  const response = await request(`/orders/${reference}`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`API answered ${response.status} for /orders/${reference}`);
  const body = (await response.json()) as Partial<PublicOrder>;
  if (typeof body.reference !== "string" || typeof body.status !== "string") {
    throw new Error("API returned an order in an unexpected shape");
  }
  return body as PublicOrder;
}

export type Checkout = { action: string; fields: { name: string; value: string }[] };

/** "closed" when the order can no longer be paid (expired or already settled). */
export async function getCheckout(reference: string): Promise<Checkout | "closed" | null> {
  if (!isOrderReference(reference)) return null;
  const response = await request(`/orders/${reference}/checkout`);
  if (response.status === 404) return null;
  if (response.status === 409) return "closed";
  if (!response.ok) throw new Error(`API answered ${response.status} for the checkout of ${reference}`);
  const body = (await response.json()) as Partial<Checkout>;
  if (typeof body.action !== "string" || !Array.isArray(body.fields)) {
    throw new Error("API returned a checkout in an unexpected shape");
  }
  return body as Checkout;
}
