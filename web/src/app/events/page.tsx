import type { Metadata } from "next";
import { EventFilter } from "@/components/EventFilter";
import { EventRow } from "@/components/EventRow";
import { formatMonth } from "@/lib/event-logic";
import { getSchedule } from "@/lib/queries";

export const metadata: Metadata = { title: "Афіша", description: "Усі вечірки: найближчі та минулі." };

export default async function EventsPage() {
  const { now, upcoming, past } = await getSchedule();

  return (
    <div className="shell flex flex-col gap-20 pt-8">
      <div className="flex flex-col gap-6">
        <h1 className="text-5xl sm:text-7xl">Афіша</h1>
        {upcoming.length > 0 ? (
          <EventFilter
            items={upcoming.map((event) => ({
              key: event.slug,
              genres: event.genres,
              month: formatMonth(event.startsAt),
              node: <EventRow event={event} now={now} />,
            }))}
          />
        ) : (
          <p className="text-muted">Поки що немає запланованих вечірок.</p>
        )}
      </div>
      {past.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="border-b border-line pb-3 text-3xl">Минулі вечірки</h2>
          <ul className="divide-y divide-line">
            {past.map((event) => (
              <li key={event.slug}>
                <EventRow event={event} now={now} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
