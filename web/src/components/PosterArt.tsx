import { dateParts, formatTime, nightPlan } from "@/lib/event-logic";
import type { PartyEvent } from "@/lib/events";

const MAX_NAMES = 5;

/**
 * A generated flyer until events carry their own artwork. Everything is sized in container
 * units, so the same poster works as a small card and as a large hero.
 */
export function PosterArt({ event }: { event: PartyEvent }) {
  const date = dateParts(event.startsAt);
  const artists = nightPlan(event)
    .sets.map((set) => set.artist)
    .slice(0, MAX_NAMES);

  return (
    <div
      data-tone={event.tone}
      aria-hidden
      className="poster relative aspect-[4/5] w-full overflow-hidden rounded-xl [container-type:inline-size]"
    >
      <span className="display pointer-events-none absolute -bottom-[8cqw] -right-[4cqw] select-none text-[88cqw] leading-none opacity-[0.13]">
        {String(event.routeNumber).padStart(2, "0")}
      </span>
      <div className="relative z-10 flex h-full flex-col justify-between p-[7cqw]">
        <p className="wide flex justify-between gap-[3cqw] text-[3.6cqw] font-bold">
          <span>Маршрут {event.routeNumber}</span>
          <span className="tabular-nums">
            {date.day} {date.month}
          </span>
        </p>
        <p className="display text-[10.5cqw] leading-[0.92] [overflow-wrap:anywhere] [text-wrap:balance]">
          {event.title}
        </p>
        <div className="flex flex-col gap-[3cqw]">
          {artists.length > 0 && (
            <ul className="wide flex flex-col text-[4.2cqw] font-bold uppercase leading-[1.25]">
              {artists.map((artist) => (
                <li key={artist} className="truncate">
                  {artist}
                </li>
              ))}
            </ul>
          )}
          <p className="text-[3.4cqw] font-medium tabular-nums">
            {event.venue.name}, {formatTime(event.startsAt)}
          </p>
        </div>
      </div>
    </div>
  );
}
