import { cacheLife, cacheTag } from "next/cache";
import { fetchEvent, fetchEvents, isEventSlug } from "./api.ts";
import { pastEvents, upcomingEvents } from "./event-logic.ts";

/** For pages that depend on the current time: never serve a copy older than five minutes. */
export const SCHEDULE_CACHE = { stale: 300, revalidate: 60, expire: 300 };

/** Everything that comes from the events API shares this tag, so an admin save can drop it at once. */
export const EVENTS_TAG = "events";

/** Events split by the current time. */
export async function getSchedule() {
  "use cache";
  cacheLife(SCHEDULE_CACHE);
  cacheTag(EVENTS_TAG);
  const now = new Date();
  const events = await fetchEvents();
  return { now, upcoming: upcomingEvents(events, now), past: pastEvents(events, now) };
}

/** A malformed slug never reaches the cache or the API, so random URLs cannot fill the cache. */
export async function getEvent(slug: string) {
  return isEventSlug(slug) ? getEventBySlug(slug) : null;
}

async function getEventBySlug(slug: string) {
  "use cache";
  cacheLife(SCHEDULE_CACHE);
  cacheTag(EVENTS_TAG);
  return fetchEvent(slug);
}
