import type { ReactNode } from "react";
import { formatLongDate, formatTime, priceLabel, startsInLabel } from "@/lib/event-logic";
import type { PartyEvent } from "@/lib/events";

type Props = {
  event: PartyEvent;
  now: Date;
  titleAs: "h1" | "h2";
  /** Buttons under the facts. */
  actions: ReactNode;
  children?: ReactNode;
};

/** The event in its own colour: what, when, where and how much. */
export function EventPoster({ event, now, titleAs: Title, actions, children }: Props) {
  const facts = [
    { term: "Дата", value: formatLongDate(event.startsAt) },
    { term: "Час", value: `${formatTime(event.startsAt)}–${formatTime(event.endsAt)}` },
    { term: "Місце", value: event.venue.name },
    { term: "Квитки", value: priceLabel(event, now) },
  ];

  return (
    <div data-tone={event.tone} className="flex flex-col gap-8 rounded-3xl p-5 sm:gap-10 sm:p-10">
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm font-semibold">
        <p className="rounded-full border border-line px-3 py-1">Маршрут {event.routeNumber}</p>
        <p>{startsInLabel(event, now)}</p>
      </div>

      <div className="flex flex-col gap-4">
        <Title className="text-[clamp(2.5rem,8.5vw,7rem)] font-extrabold leading-[0.95]">
          {event.title}
        </Title>
        <p className="max-w-xl text-lg">{event.summary}</p>
        <ul aria-label="Жанри" className="flex flex-wrap gap-2">
          {event.genres.map((genre) => (
            <li key={genre} className="rounded-full bg-surface px-3 py-1 text-sm">
              {genre}
            </li>
          ))}
        </ul>
      </div>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-t border-line pt-5 lg:grid-cols-4">
        {facts.map(({ term, value }) => (
          <div key={term}>
            <dt className="text-sm text-muted">{term}</dt>
            <dd className="text-lg font-semibold">{value}</dd>
          </div>
        ))}
      </dl>

      {children}

      <div className="flex flex-wrap gap-3">{actions}</div>
    </div>
  );
}
