import type { Metadata } from "next";
import { EventFilter } from "@/components/EventFilter";
import { EventTicket } from "@/components/EventTicket";
import { getSchedule } from "@/lib/queries";

export const metadata: Metadata = { title: "Афіша", description: "Усі вечірки: найближчі та минулі." };

export default async function EventsPage() {
  const { now, upcoming, past } = await getSchedule();

  return (
    <div className="shell flex flex-col gap-12 pt-12">
      <section className="flex flex-col gap-6">
        <h1 className="text-7xl">Афіша</h1>
        {upcoming.length > 0 ? (
          <EventFilter
            items={upcoming.map((event) => ({
              key: event.slug,
              genres: event.genres,
              node: <EventTicket event={event} now={now} />,
            }))}
          />
        ) : (
          <p className="text-mute">Поки що немає запланованих вечірок.</p>
        )}
      </section>
      {past.length > 0 && (
        <section className="flex flex-col gap-6">
          <h2 className="text-5xl">Пройдені маршрути</h2>
          <div className="grid gap-4 opacity-70 md:grid-cols-2">
            {past.map((event) => (
              <EventTicket key={event.slug} event={event} now={now} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
