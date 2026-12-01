import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EventPoster } from "@/components/EventPoster";
import { EventCard } from "@/components/EventCard";
import { NightSchedule } from "@/components/NightTimeline";
import { ShareButton } from "@/components/ShareButton";
import { TicketPanel } from "@/components/TicketPanel";
import { formatTime, priceLabel, saleState } from "@/lib/event-logic";
import type { PartyEvent } from "@/lib/events";
import { eventJsonLd } from "@/lib/json-ld";
import { getEvent, getSchedule } from "@/lib/queries";
import { SITE } from "@/lib/site";

export async function generateMetadata({ params }: PageProps<"/events/[slug]">): Promise<Metadata> {
  const event = await getEvent((await params).slug);
  if (!event) return { title: "Подію не знайдено" };
  return { title: event.title, description: event.summary };
}

export default async function EventPage({ params }: PageProps<"/events/[slug]">) {
  const event = await getEvent((await params).slug);
  if (!event) notFound();
  return <EventDetails event={event} />;
}

async function EventDetails({ event }: { event: PartyEvent }) {
  const { now, upcoming } = await getSchedule();
  const past = saleState(event, now) === "past";
  const others = upcoming
    .filter((other) => other.slug !== event.slug)
    .slice(0, 3);
  const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${event.venue.name}, ${event.venue.address}`)}`;
  const facts = [
    { term: "Двері", value: `Відчиняються о ${formatTime(event.startsAt)}` },
    { term: "Вік", value: `${event.minAge}+, візьміть документ` },
    { term: "Дрес-код", value: event.dressCode },
    { term: "Укриття", value: event.shelter },
  ];

  return (
    <article className="shell flex flex-col gap-16 pt-3">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: eventJsonLd(event, `${SITE.url}/events/${event.slug}`) }}
      />
      <EventPoster
        event={event}
        now={now}
        titleAs="h1"
        actions={
          <>
            {past ? (
              <Link href="/events" className="btn btn-primary">
                Найближчі вечірки
              </Link>
            ) : (
              <>
                <a href="#tickets" className="btn btn-primary">
                  Квитки
                </a>
                <a href={`/events/${event.slug}/calendar.ics`} className="btn btn-quiet">
                  Додати в календар
                </a>
              </>
            )}
            <ShareButton title={event.title} />
          </>
        }
      />

      <div className={`grid items-start gap-12 ${past ? "" : "lg:grid-cols-[1fr_22rem]"}`}>
        <div className="flex min-w-0 flex-col gap-16">
          <section className="flex flex-col gap-5">
            <h2 className="display text-2xl sm:text-3xl">Лайнап</h2>
            <NightSchedule event={event} />
          </section>

          <section className="flex flex-col gap-5">
            <h2 className="display text-2xl sm:text-3xl">Перед виходом</h2>
            <dl className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <dt className="text-sm text-muted">Адреса</dt>
                <dd className="font-medium">
                  {event.venue.name}, {event.venue.address}
                </dd>
                <dd className="pt-2">
                  <a href={mapUrl} target="_blank" rel="noreferrer" className="btn btn-quiet">
                    Відкрити на карті
                  </a>
                </dd>
              </div>
              {facts.map(({ term, value }) => (
                <div key={term}>
                  <dt className="text-sm text-muted">{term}</dt>
                  <dd className="font-medium">{value}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>

        {!past && <TicketPanel event={event} now={now} />}
      </div>

      {others.length > 0 && (
        <section className="flex flex-col gap-6">
          <h2 className="display text-2xl sm:text-3xl">Інші вечірки</h2>
          <ul className="grid grid-cols-1 gap-x-5 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
            {others.map((other) => (
              <li key={other.slug} className="reveal">
                <EventCard event={other} now={now} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {!past && (
        <div className="sticky bottom-0 -mx-4 -mt-8 flex items-center justify-between gap-3 border-t border-line bg-bg/80 px-4 py-3 backdrop-blur-md sm:-mx-6 sm:px-6 lg:hidden">
          <p className="wide text-lg font-bold">{priceLabel(event, now)}</p>
          <a href="#tickets" className="btn btn-primary">
            Квитки
          </a>
        </div>
      )}
    </article>
  );
}
