import type { ScanResultKind } from "./admin-types.ts";

/** Ticket codes are URL-safe tokens; anything else cannot be ours. */
const CODE = /^[A-Za-z0-9_-]{1,64}$/;

/** Returns the code without surrounding whitespace, or null when it cannot be a ticket code. */
export function cleanCode(raw: string): string | null {
  const code = raw.trim();
  return CODE.test(code) ? code : null;
}

export type LastRead = { code: string; seenAt: number };

/**
 * A camera sees the same QR in many frames. Handle a code once, then again only after it has been
 * out of sight for `quietMs`, so a guest holding the phone still does not flip green to red.
 */
export function shouldHandleRead(previous: LastRead | null, code: string, now: number, quietMs = 2000): boolean {
  return previous === null || previous.code !== code || now - previous.seenAt > quietMs;
}

export type Verdict = { title: string; tone: "ok" | "warn" | "stop" };

/** `not_in_list` exists only offline: the code is not in the list downloaded to the device. */
export type JudgedKind = ScanResultKind | "not_in_list";

export function verdict(result: JudgedKind): Verdict {
  switch (result) {
    case "ok":
      return { title: "Можна заходити", tone: "ok" };
    case "already_used":
      return { title: "Квиток уже використано", tone: "warn" };
    case "cancelled":
      return { title: "Квиток скасовано", tone: "stop" };
    case "wrong_event":
      return { title: "Квиток на іншу подію", tone: "stop" };
    case "unknown":
      return { title: "Невідомий код", tone: "stop" };
    case "not_in_list":
      return { title: "Немає в списку: перевірте онлайн", tone: "warn" };
  }
}
