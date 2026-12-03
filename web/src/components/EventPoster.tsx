import Link from "next/link";
import type { ReactNode } from "react";
import { formatDayMonth, formatTime, priceLabel } from "@/lib/event-logic";
import type { PartyEvent } from "@/lib/events";
import { PosterArt } from "./PosterArt";
import { Tilt } from "./Tilt";

type Props = {
  event: PartyEvent;
  now: Date;
  titleAs: "h1" | "h2";
  /** Where the poster itself leads; leave out on the event's own page. */
  posterHref?: string;
  /** Buttons under the facts. */
  actions?: ReactNode;
  /** The event page shows the full description in its own section instead. */
  showSummary?: boolean;
  children?: ReactNode;
};

/** The first screen of an event: its colour fills the page behind a huge title and a floating poster. */
export function EventPoster({ event, now, titleAs: Title, posterHref, actions, showSummary = true, children }: Props) {
  const facts = [
    { term: "Дата", value: formatDayMonth(event.startsAt) },
    { term: "Час", value: `${formatTime(event.startsAt)}–${formatTime(event.endsAt)}` },
    { term: "Місце", value: event.venue.name },
    { term: "Квитки", value: priceLabel(event, now) },
  ];

  return (
    <div data-accent={event.tone} className="relative isolate grid gap-8 pt-6 sm:pt-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-14 lg:pt-[clamp(2.5rem,8svh,6rem)]">
      <div aria-hidden className="ambient" />

      <div className="flex min-w-0 flex-col gap-7">
        <Title
          className="display rise text-[clamp(2.5rem,7.2vw,6.25rem)] leading-[0.95] [overflow-wrap:anywhere]"
          style={{ "--i": 1 } as React.CSSProperties}
        >
          {event.title}
        </Title>
        {showSummary && (
          <p className="rise line-clamp-3 max-w-xl text-lg text-muted" style={{ "--i": 2 } as React.CSSProperties}>
            {event.summary}
          </p>
        )}

        <dl
          className="rise grid grid-cols-2 gap-x-6 gap-y-5 border-t border-line pt-6 sm:grid-cols-4"
          style={{ "--i": 3 } as React.CSSProperties}
        >
          {facts.map(({ term, value }) => (
            <div key={term}>
              <dt className="text-sm text-muted">{term}</dt>
              <dd className="font-semibold">{value}</dd>
            </div>
          ))}
        </dl>

        {children && (
          <div className="rise" style={{ "--i": 4 } as React.CSSProperties}>
            {children}
          </div>
        )}

        {actions && (
          <div className="rise flex flex-wrap gap-3" style={{ "--i": 5 } as React.CSSProperties}>
            {actions}
          </div>
        )}
      </div>

      {/* On a phone the poster leads, sized so the title and the buttons still fit beside it. */}
      <div className="deal relative order-first mx-auto w-full max-w-[min(100%,calc(44svh*0.8))] lg:order-none lg:max-w-none">
        <Tilt className="motion-safe:[animation:float_7s_ease-in-out_infinite]">
          <div className="rounded-xl shadow-[0_40px_90px_-30px_var(--tone)]">
            {posterHref ? (
              <Link href={posterHref} aria-label={`${event.title}: деталі та квитки`} className="block">
                <PosterArt event={event} />
              </Link>
            ) : (
              <PosterArt event={event} />
            )}
          </div>
        </Tilt>
      </div>
    </div>
  );
}
