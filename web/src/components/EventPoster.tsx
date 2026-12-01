import type { ReactNode } from "react";
import { formatLongDate, formatTime, priceLabel, startsInLabel } from "@/lib/event-logic";
import type { PartyEvent } from "@/lib/events";
import { PosterArt } from "./PosterArt";

type Props = {
  event: PartyEvent;
  now: Date;
  titleAs: "h1" | "h2";
  /** Buttons under the facts. */
  actions: ReactNode;
  children?: ReactNode;
};

/** The featured event: its poster next to what, when, where and how much. */
export function EventPoster({ event, now, titleAs: Title, actions, children }: Props) {
  const facts = [
    { term: "Дата", value: formatLongDate(event.startsAt) },
    { term: "Час", value: `${formatTime(event.startsAt)}–${formatTime(event.endsAt)}` },
    { term: "Місце", value: event.venue.name },
    { term: "Квитки", value: priceLabel(event, now) },
  ];

  return (
    <div
      data-accent={event.tone}
      className="relative grid gap-6 overflow-hidden rounded-2xl bg-surface p-4 sm:p-8 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:gap-10"
    >
      <div aria-hidden className="glow pointer-events-none absolute inset-0" />
      <div className="relative mx-auto w-full max-w-sm md:max-w-none">
        <PosterArt event={event} />
      </div>

      <div className="relative flex min-w-0 flex-col justify-center gap-6">
        <p className="text-sm font-semibold text-accent">{startsInLabel(event, now)}</p>
        <Title className="display text-[clamp(1.75rem,4.4vw,3.5rem)] leading-[1]">{event.title}</Title>
        <p className="max-w-xl text-lg text-muted">{event.summary}</p>
        <ul aria-label="Жанри" className="flex flex-wrap gap-1.5">
          {event.genres.map((genre) => (
            <li key={genre} className="rounded-full border border-line px-3 py-1 text-sm text-muted">
              {genre}
            </li>
          ))}
        </ul>

        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-t border-line pt-5">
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
    </div>
  );
}
