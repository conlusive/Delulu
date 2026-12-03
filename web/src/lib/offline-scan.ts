import type { BatchResult, Manifest, ManifestTicket, ScanResultKind } from "./admin-types.ts";

/**
 * The door must keep working when the venue has no signal. A scanner downloads the hashed codes of
 * the event, judges tickets against them, and queues each admission to send once it is online.
 * Everything here is plain data in, plain data out; the browser parts (storage, fetch) live elsewhere.
 */

export type QueueItem = { code: string; hash: string; scannedAt: string; ticketId: number };

/** A scan made offline that the server refused on sync: someone must look at it. */
export type Conflict = { code: string; result: ScanResultKind; scannedAt: string; usedAt: string | null };

export type OfflineState = { manifest: Manifest | null; queue: QueueItem[]; conflicts: Conflict[] };

export const EMPTY_STATE: OfflineState = { manifest: null, queue: [], conflicts: [] };

export type OfflineVerdict =
  | { result: "ok"; ticketId: number; tier: string }
  | { result: "already_used"; ticketId: number; tier: string; usedAt: string }
  | { result: "cancelled"; ticketId: number; tier: string }
  /** Not in the downloaded list: it may have been sold after the download, or be a foreign code. */
  | { result: "not_in_list" };

export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

const indexes = new WeakMap<Manifest, Map<string, ManifestTicket>>();

function indexOf(manifest: Manifest): Map<string, ManifestTicket> {
  let index = indexes.get(manifest);
  if (!index) {
    index = new Map(manifest.tickets.map((ticket) => [ticket.h, ticket]));
    indexes.set(manifest, index);
  }
  return index;
}

/** Judges one ticket without changing anything. */
export function judge(state: OfflineState, hash: string): OfflineVerdict {
  const ticket = state.manifest ? indexOf(state.manifest).get(hash) : undefined;
  if (!ticket) return { result: "not_in_list" };
  if (ticket.state === "cancelled") return { result: "cancelled", ticketId: ticket.id, tier: ticket.tier };
  const queued = state.queue.find((item) => item.hash === hash);
  const usedAt = queued?.scannedAt ?? ticket.usedAt;
  if (usedAt) return { result: "already_used", ticketId: ticket.id, tier: ticket.tier, usedAt };
  return { result: "ok", ticketId: ticket.id, tier: ticket.tier };
}

/** Remembers an admission that has to reach the server. */
export function recordScan(state: OfflineState, item: QueueItem): OfflineState {
  if (state.queue.some((queued) => queued.hash === item.hash)) return state;
  return { ...state, queue: [...state.queue, item] };
}

/** A fresh download replaces the list; scans still waiting in the queue are kept. */
export function withManifest(state: OfflineState, manifest: Manifest): OfflineState {
  return { ...state, manifest };
}

/** The server has answered for `sent`: drop them from the queue and keep what it refused. */
export function applySync(state: OfflineState, sent: QueueItem[], results: BatchResult[]): OfflineState {
  const gone = new Set(sent.map((item) => `${item.hash}|${item.scannedAt}`));
  const queue = state.queue.filter((item) => !gone.has(`${item.hash}|${item.scannedAt}`));
  const conflicts = [...state.conflicts];
  sent.forEach((item, index) => {
    const outcome = results[index];
    if (outcome && outcome.result !== "ok") {
      conflicts.push({
        code: item.code,
        result: outcome.result,
        scannedAt: item.scannedAt,
        usedAt: outcome.ticket?.checkedInAt ?? null,
      });
    }
  });
  return { ...state, queue, conflicts };
}

export function dismissConflicts(state: OfflineState): OfflineState {
  return { ...state, conflicts: [] };
}

type Store = Pick<Storage, "getItem" | "setItem">;

const KEY = (eventId: number) => `delulu.door.${eventId}`;

function isState(value: unknown): value is OfflineState {
  if (typeof value !== "object" || value === null) return false;
  const state = value as Record<string, unknown>;
  const manifest = state.manifest as Manifest | null;
  return (
    Array.isArray(state.queue) &&
    Array.isArray(state.conflicts) &&
    (manifest === null || (typeof manifest === "object" && Array.isArray(manifest.tickets)))
  );
}

/** A damaged or missing record is an empty state: the next download fills it again. */
export function loadState(store: Store, eventId: number): OfflineState {
  try {
    const raw = store.getItem(KEY(eventId));
    if (!raw) return EMPTY_STATE;
    const parsed: unknown = JSON.parse(raw);
    return isState(parsed) ? parsed : EMPTY_STATE;
  } catch {
    return EMPTY_STATE;
  }
}

/** Returns false when the browser refused to keep it (private mode, full storage). */
export function saveState(store: Store, eventId: number, state: OfflineState): boolean {
  try {
    store.setItem(KEY(eventId), JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}
