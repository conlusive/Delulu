import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { listAdminEvents, SessionExpired } from "@/lib/admin-api";
import {
  EVENT_SHOW_LABEL,
  EVENT_SHOWS,
  filterEvents,
  formatUah,
  isEventShow,
  soldLabel,
  type EventShow,
} from "@/lib/admin-logic";
import { LOGIN_PATH, requireSessionToken } from "@/lib/admin-session";
import { STATUS_LABEL } from "@/lib/admin-types";
import { formatLongDate, formatTime } from "@/lib/event-logic";

export default function AdminEventsPage({ searchParams }: PageProps<"/admin/events">) {
  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-4xl">Події</h1>
        <Link href="/admin/events/new" className="btn btn-primary">
          Нова подія
        </Link>
      </div>
      <Suspense fallback={<p role="status" className="text-muted">Завантажуємо події…</p>}>
        <EventTable searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

async function EventTable({ searchParams }: Pick<PageProps<"/admin/events">, "searchParams">) {
  const params = await searchParams;
  const requested = first(params.show);
  const show: EventShow = isEventShow(requested) ? requested : "upcoming";
  const query = (first(params.q) ?? "").slice(0, 100);

  const token = await requireSessionToken();
  let events;
  try {
    events = await listAdminEvents(token);
  } catch (error) {
    if (error instanceof SessionExpired) redirect(LOGIN_PATH);
    throw error;
  }
  const shown = filterEvents(events, show, query, new Date());

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <nav aria-label="Які події показати" className="flex flex-wrap gap-2">
          {EVENT_SHOWS.map((item) => (
            <Link
              key={item}
              href={`/admin/events?show=${item}${query ? `&q=${encodeURIComponent(query)}` : ""}`}
              aria-current={item === show ? "page" : undefined}
              className={`flex min-h-11 items-center rounded-xl border px-4 text-sm font-semibold ${
                item === show ? "border-fg bg-fg text-bg" : "border-line hover:bg-surface"
              }`}
            >
              {EVENT_SHOW_LABEL[item]}
            </Link>
          ))}
        </nav>
        <form action="/admin/events" className="flex gap-2">
          <input type="hidden" name="show" value={show} />
          <input
            name="q"
            defaultValue={query}
            type="search"
            maxLength={100}
            placeholder="Назва або майданчик"
            aria-label="Пошук подій"
            className="field w-56"
          />
          <button type="submit" className="btn btn-quiet min-h-11 px-4 text-sm">
            Знайти
          </button>
        </form>
      </div>

      {shown.length === 0 ? (
        <p className="text-muted">
          {events.length === 0 ? "Подій ще немає. Створіть першу." : "За цим фільтром подій немає."}
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-line border-y border-line">
          {shown.map((event) => (
            <li key={event.id} className="grid gap-x-6 gap-y-3 py-4 md:grid-cols-[1fr_auto] md:items-center">
              <Link href={`/admin/events/${event.id}`} className="flex min-w-0 flex-col gap-0.5 hover:underline">
                <span className="font-semibold">{event.title}</span>
                <span className="text-sm text-muted">
                  {formatLongDate(event.startsAt)}, {formatTime(event.startsAt)} · {event.venueName}
                </span>
                <span className="text-sm text-muted">
                  {STATUS_LABEL[event.status]} · Продано {soldLabel(event)} · {formatUah(event.revenueUah)}
                  {event.refundNeeded > 0 && (
                    <span className="font-semibold text-fg"> · Повернень: {event.refundNeeded}</span>
                  )}
                </span>
              </Link>
              <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm font-semibold">
                <Link href={`/admin/events/${event.id}/tickets`} className="underline underline-offset-4">
                  Квитки
                </Link>
                <Link href={`/admin/events/${event.id}/scan`} className="underline underline-offset-4">
                  Вхід
                </Link>
                <Link href={`/admin/orders?event=${event.id}`} className="underline underline-offset-4">
                  Замовлення
                </Link>
                <Link href={`/admin/events/new?from=${event.id}`} className="underline underline-offset-4">
                  Дублювати
                </Link>
              </p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
