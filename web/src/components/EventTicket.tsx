import Link from "next/link";
import { formatDate, formatTime, priceLabel } from "@/lib/event-logic";
import type { PartyEvent } from "@/lib/events";

/** An event drawn as a tram ticket: route number on the stub. */
export function EventTicket({ event, now }: { event: PartyEvent; now: Date }) {
  return (
    <Link
      href={`/events/${event.slug}`}
      className="group flex overflow-hidden rounded-2xl bg-paper text-ink transition-transform duration-150 hover:-translate-y-1"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-3 p-5">
        <p className="text-sm font-medium">
          {formatDate(event.startsAt)}, {formatTime(event.startsAt)}
        </p>
        <h3 className="text-4xl">{event.title}</h3>
        <p className="text-sm">{event.genres.join(" / ")}</p>
        <p className="mt-auto font-display text-2xl font-black uppercase">{priceLabel(event, now)}</p>
      </div>
      <div className="ticket-stub flex w-24 shrink-0 flex-col items-center justify-center bg-signal">
        <span className="text-xs font-bold uppercase tracking-widest">маршрут</span>
        <span className="font-display text-7xl font-black leading-none">{event.routeNumber}</span>
      </div>
    </Link>
  );
}
