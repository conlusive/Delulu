import Link from "next/link";
import { formatDate } from "@/lib/event-logic";
import type { PartyEvent } from "@/lib/events";

/** The season drawn as a tram line: one stop per upcoming party, nearest first. */
export function RouteLine({ events }: { events: PartyEvent[] }) {
  return (
    <ol aria-label="Найближчі зупинки" className="flex flex-col">
      {events.map((event, index) => (
        <li key={event.slug} className="group relative pb-8 pl-10 last:pb-0">
          <span
            aria-hidden
            className="absolute bottom-0 left-2.5 top-6 w-1 bg-signal group-last:hidden"
          />
          <span
            aria-hidden
            className={`absolute left-0 top-0 size-6 rounded-full border-4 border-signal ${index === 0 ? "bg-signal" : "bg-ink"}`}
          />
          <Link href={`/events/${event.slug}`} className="flex flex-col gap-1 hover:text-signal">
            <span className="text-sm text-mute">{formatDate(event.startsAt)}</span>
            <span className="font-display text-3xl font-black uppercase leading-none">
              {event.title}
            </span>
          </Link>
        </li>
      ))}
    </ol>
  );
}
