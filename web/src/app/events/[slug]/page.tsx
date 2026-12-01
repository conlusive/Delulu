import type { Metadata } from "next";
import { cacheLife } from "next/cache";
import { notFound } from "next/navigation";
import { ShareButton } from "@/components/ShareButton";
import {
  formatDate,
  formatTime,
  priceLabel,
  saleState,
  TICKET_STATUS_LABEL,
  tierStatus,
} from "@/lib/event-logic";
import { EVENTS, findEvent, type PartyEvent } from "@/lib/events";
import { eventJsonLd } from "@/lib/json-ld";
import { SCHEDULE_CACHE } from "@/lib/queries";
import { SITE } from "@/lib/site";

export function generateStaticParams() {
  return EVENTS.map((event) => ({ slug: event.slug }));
}

export async function generateMetadata({ params }: PageProps<"/events/[slug]">): Promise<Metadata> {
  const event = findEvent((await params).slug);
  if (!event) return { title: "Подію не знайдено" };
  return { title: event.title, description: event.summary };
}

export default async function EventPage({ params }: PageProps<"/events/[slug]">) {
  const event = findEvent((await params).slug);
  if (!event) notFound();
  return <EventDetails event={event} />;
}

async function EventDetails({ event }: { event: PartyEvent }) {
  "use cache";
  cacheLife(SCHEDULE_CACHE);
  const now = new Date();
  const state = saleState(event, now);
  const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${event.venue.name}, ${event.venue.address}`)}`;
  const facts = [
    ["Вік", `${event.minAge}+`],
    ["Дрес-код", event.dressCode],
    ["Укриття", event.shelter],
  ];

  return (
    <article className="shell flex flex-col gap-12 pt-12">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: eventJsonLd(event, `${SITE.url}/events/${event.slug}`) }}
      />
      <header className="flex flex-col gap-5">
        <p className="font-bold text-signal">
          Маршрут {event.routeNumber} · {event.genres.join(" / ")}
        </p>
        <h1 className="text-[clamp(3.5rem,12vw,8rem)]">{event.title}</h1>
        <p className="text-lg">
          {formatDate(event.startsAt)}, {formatTime(event.startsAt)} – {formatTime(event.endsAt)}
        </p>
        <p className="max-w-2xl text-mute">{event.summary}</p>
        <div className="flex flex-wrap gap-3">
          {state === "past" ? (
            <p className="pill border-2 border-line text-mute">Подія відбулась</p>
          ) : (
            <>
              <a href="#tickets" className="pill pill-primary">
                Квитки
              </a>
              <a href={`/events/${event.slug}/calendar.ics`} className="pill pill-ghost">
                У календар
              </a>
            </>
          )}
          <ShareButton title={event.title} />
        </div>
      </header>

      <div className="grid gap-10 md:grid-cols-2">
        <section className="flex flex-col gap-4">
          <h2 className="text-4xl">Розклад ночі</h2>
          <ol className="ml-2 border-l-4 border-signal">
            {event.lineup.map((slot) => (
              <li key={`${slot.time}-${slot.artist}`} className="relative pb-6 pl-6 last:pb-0">
                <span aria-hidden className="absolute -left-2.5 top-1.5 size-4 rounded-full border-4 border-signal bg-ink" />
                <p className="font-display text-3xl font-black leading-none tabular-nums">{slot.time}</p>
                <p className="font-bold">{slot.artist}</p>
                <p className="text-sm text-mute">{slot.style}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="flex flex-col gap-4">
          <h2 className="text-4xl">Перед виходом</h2>
          <dl className="flex flex-col gap-3 rounded-2xl bg-panel p-5">
            <div>
              <dt className="text-sm text-mute">Локація</dt>
              <dd>
                {event.venue.name}, {event.venue.address}.{" "}
                <a href={mapUrl} target="_blank" rel="noreferrer" className="text-signal underline">
                  Відкрити карту
                </a>
              </dd>
            </div>
            {facts.map(([term, value]) => (
              <div key={term}>
                <dt className="text-sm text-mute">{term}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>

      {state !== "past" && (
        <section id="tickets" className="flex scroll-mt-6 flex-col gap-4">
          <h2 className="text-4xl">Квитки</h2>
          <ul className="flex flex-col gap-3">
            {event.tickets.map((tier) => (
              <li
                key={tier.name}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-panel p-5"
              >
                <div>
                  <p className={`font-bold ${tier.status === "soldOut" ? "line-through" : ""}`}>{tier.name}</p>
                  <p className="text-sm text-mute">
                    {TICKET_STATUS_LABEL[tierStatus(event, tier)]}
                    {tier.note ? `. ${tier.note}` : ""}
                  </p>
                </div>
                <p className="font-display text-4xl font-black">{tier.priceUah} ₴</p>
              </li>
            ))}
          </ul>
          {state === "onSale" && event.ticketUrl ? (
            <a href={event.ticketUrl} className="pill pill-primary" target="_blank" rel="noreferrer">
              Купити квиток
            </a>
          ) : (
            <p className="pill border-2 border-line text-mute">
              {state === "soldOut" ? "Квитки розпродані" : "Продаж скоро відкриється"}
            </p>
          )}
        </section>
      )}

      {state !== "past" && (
        <div className="sticky bottom-0 -mx-4 -mt-6 flex items-center justify-between gap-3 border-t border-line bg-ink px-4 py-3 md:hidden">
          <p className="font-display text-2xl font-black uppercase">{priceLabel(event, now)}</p>
          <a href="#tickets" className="pill pill-primary">
            Квитки
          </a>
        </div>
      )}
    </article>
  );
}
