import type { Metadata } from "next";
import { EventCard } from "@/components/EventCard";
import { EventFilter } from "@/components/EventFilter";
import { formatMonth } from "@/lib/event-logic";
import { getSchedule } from "@/lib/queries";

export const metadata: Metadata = { title: "Афіша", description: "Усі вечірки: найближчі та минулі." };

export default async function EventsPage() {
  const { now, upcoming, past } = await getSchedule();

  return (
    <div className="shell flex flex-col gap-20 pt-8">
      <div data-accent={upcoming[0]?.tone ?? "cobalt"} className="relative isolate flex flex-col gap-8">
        <div aria-hidden className="ambient" />
        <h1 className="display text-4xl sm:text-6xl">Афіша</h1>
        {upcoming.length > 0 ? (
          <EventFilter
            items={upcoming.map((event) => ({
              key: event.slug,
              genres: event.genres,
              month: formatMonth(event.startsAt),
              node: <EventCard event={event} now={now} compact />,
            }))}
          />
        ) : (
          <p className="text-muted">Поки що немає запланованих вечірок.</p>
        )}
      </div>
      {past.length > 0 && (
        <section className="flex flex-col gap-6">
          <h2 className="display text-2xl sm:text-3xl">Минулі вечірки</h2>
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-x-5 sm:gap-y-10 lg:grid-cols-3">
            {past.map((event) => (
              <li key={event.slug} className="reveal">
                <EventCard event={event} now={now} compact />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
