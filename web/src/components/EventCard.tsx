import Link from "next/link";
import { dateParts, formatTime, isPast, priceLabel } from "@/lib/event-logic";
import type { PartyEvent } from "@/lib/events";
import { PosterArt } from "./PosterArt";

/** A poster with the facts under it: the unit of every listing. */
export function EventCard({ event, now }: { event: PartyEvent; now: Date }) {
  const date = dateParts(event.startsAt);
  const past = isPast(event, now);

  return (
    <Link href={`/events/${event.slug}`} data-accent={event.tone} className="group flex flex-col gap-3">
      <div className="unveil">
        <div
          className={`overflow-hidden rounded-xl transition-[transform,box-shadow] duration-300 ease-out group-hover:-translate-y-2 group-hover:rotate-[-0.6deg] group-hover:shadow-[0_30px_60px_-24px_var(--tone)] ${past ? "opacity-60 grayscale" : ""}`}
        >
          <PosterArt event={event} />
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <h3 className="text-lg font-bold leading-tight">{event.title}</h3>
        <p className="text-sm text-muted">{event.venue.name}</p>
        <p className="flex flex-wrap gap-x-3 text-sm font-semibold tabular-nums">
          <span className={past ? "text-muted" : "text-accent"}>
            {date.weekday}, {date.day} {date.month} · {formatTime(event.startsAt)}
          </span>
          <span>{priceLabel(event, now)}</span>
        </p>
      </div>
      <ul aria-label="Жанри" className="flex flex-wrap gap-1.5">
        {event.genres.slice(0, 3).map((genre) => (
          <li key={genre} className="rounded-full border border-line px-2.5 py-0.5 text-xs text-muted">
            {genre}
          </li>
        ))}
      </ul>
    </Link>
  );
}
