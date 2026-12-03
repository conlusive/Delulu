import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EventPoster } from "@/components/EventPoster";
import { EventCard } from "@/components/EventCard";
import { NightSchedule } from "@/components/NightTimeline";
import { TicketPanel } from "@/components/TicketPanel";
import { formatTime, saleState } from "@/lib/event-logic";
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
  const facts = [
    { term: "Локація", value: `${event.venue.name}, ${event.venue.address}` },
    { term: "Відкриття", value: formatTime(event.startsAt) },
    { term: "Вік", value: event.minAge > 0 ? `${event.minAge}+` : "" },
    { term: "Дрес-код", value: event.dressCode },
  ].filter((fact) => fact.value.trim() !== "");

  return (
    <article className="shell flex flex-col gap-12 pt-3">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: eventJsonLd(event, `${SITE.url}/events/${event.slug}`) }}
      />
      <EventPoster
        event={event}
        now={now}
        titleAs="h1"
        showSummary={false}
        actions={
          past ? (
            <Link href="/events" className="btn btn-primary">
              Найближчі вечірки
            </Link>
          ) : null
        }
      />

      {/* A phone reads description, line-up, tickets; a desktop column reads line-up, tickets, description. */}
      <div className="flex flex-col gap-12 lg:max-w-3xl">
        <section className="flex min-w-0 flex-col gap-4 lg:order-3">
          <h2 className="display text-2xl sm:text-3xl">Про вечірку</h2>
          <p className="whitespace-pre-line leading-relaxed text-muted">{event.summary}</p>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-t border-line pt-5 sm:grid-cols-3">
            {facts.map(({ term, value }) => (
              <div key={term} className={term === "Локація" || term === "Дрес-код" ? "col-span-full" : ""}>
                <dt className="text-sm text-muted">{term}</dt>
                <dd className="font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="flex min-w-0 flex-col gap-4 lg:order-1">
          <h2 className="display text-2xl sm:text-3xl">Лайнап</h2>
          <NightSchedule event={event} />
        </section>

        {!past && (
          <div className="lg:order-2">
            <TicketPanel event={event} now={now} />
          </div>
        )}
      </div>

      {others.length > 0 && (
        <section className="flex flex-col gap-6">
          <h2 className="display text-2xl sm:text-3xl">Інші вечірки</h2>
          <ul className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 [scroll-padding-inline:1rem] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-x-5 sm:gap-y-10 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-3">
            {others.map((other) => (
              <li key={other.slug} className="w-[72vw] max-w-72 shrink-0 snap-start sm:w-auto sm:max-w-none">
                <EventCard event={other} now={now} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}
