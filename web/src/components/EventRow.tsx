import Link from "next/link";
import {
  dateParts,
  formatTime,
  isPast,
  nightPlan,
  priceLabel,
  startsInLabel,
} from "@/lib/event-logic";
import type { PartyEvent } from "@/lib/events";

/** One line of the listing: date, name, line-up, hours and price. */
export function EventRow({ event, now }: { event: PartyEvent; now: Date }) {
  const date = dateParts(event.startsAt);
  const past = isPast(event, now);
  const artists = nightPlan(event).sets.map((set) => set.artist);

  return (
    <Link
      href={`/events/${event.slug}`}
      className="group grid grid-cols-[4.5rem_1fr] items-center gap-x-4 gap-y-2 rounded-2xl py-4 transition-colors duration-150 hover:bg-surface sm:-mx-4 sm:grid-cols-[5.5rem_1fr_12rem] sm:gap-x-6 sm:px-4"
    >
      <p
        data-tone={past ? undefined : event.tone}
        className={`row-span-2 flex aspect-square flex-col items-center justify-center self-start rounded-2xl leading-none sm:row-span-1 ${past ? "bg-surface text-muted group-hover:bg-bg" : ""}`}
      >
        <span className="wide text-3xl font-extrabold tabular-nums sm:text-4xl">{date.day}</span>
        <span className="mt-1 text-sm font-medium">{date.month}</span>
      </p>

      <div className="flex min-w-0 flex-col gap-1">
        <h3 className="text-xl sm:text-2xl">{event.title}</h3>
        <p className="text-sm tabular-nums text-muted">
          {date.weekday}, {formatTime(event.startsAt)}–{formatTime(event.endsAt)}, {event.venue.name},{" "}
          {event.minAge}+
        </p>
        <p className="text-sm">
          {event.genres.join(", ")}
          {artists.length > 0 && <span className="text-muted">: {artists.join(", ")}</span>}
        </p>
      </div>

      <div className="col-start-2 flex flex-wrap items-baseline gap-x-3 sm:col-start-3 sm:flex-col sm:items-end sm:text-right">
        <p className="font-semibold">{priceLabel(event, now)}</p>
        {!past && <p className="text-sm text-muted">{startsInLabel(event, now)}</p>}
      </div>
    </Link>
  );
}
