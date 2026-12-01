import { cacheLife } from "next/cache";
import { pastEvents, upcomingEvents } from "./event-logic.ts";
import { EVENTS } from "./events.ts";

/** For pages that depend on the current time: never serve a copy older than five minutes. */
export const SCHEDULE_CACHE = { stale: 300, revalidate: 60, expire: 300 };

/** Events split by the current time. */
export async function getSchedule() {
  "use cache";
  cacheLife(SCHEDULE_CACHE);
  const now = new Date();
  return { now, upcoming: upcomingEvents(EVENTS, now), past: pastEvents(EVENTS, now) };
}
