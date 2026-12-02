import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PageHeader, StatusBadge } from "@/components/admin/ui";
import { listAdminEvents, SessionExpired } from "@/lib/admin-api";
import {
  EVENT_SHOW_LABEL,
  EVENT_STATUS_KIND,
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
    <>
      <PageHeader
        title="Події"
        description="Усі вечірки: продажі, статус, вхід."
        action={
          <Link href="/admin/events/new" className="btn btn-primary">
            Нова подія
          </Link>
        }
      />
      <Suspense fallback={<p role="status" className="text-muted">Завантажуємо події…</p>}>
        <EventTable searchParams={searchParams} />
      </Suspense>
    </>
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
                item === show ? "border-brand bg-brand text-white" : "border-line hover:bg-surface"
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
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[56rem] border-collapse text-sm">
            <thead className="border-b border-line">
              <tr>
                {["Подія", "Дата", "Статус", "Продано", "Виручка", ""].map((heading, index) => (
                  <th
                    key={index}
                    className={`px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted ${
                      heading === "Виручка" ? "text-right" : "text-left"
                    }`}
                  >
                    {heading || <span className="sr-only">Дії</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {shown.map((event) => {
                const share = event.capacity ? Math.min(100, (event.sold / event.capacity) * 100) : 0;
                return (
                  <tr key={event.id} className="align-top hover:bg-fg/[0.03]">
                    <td className="px-4 py-3">
                      <Link href={`/admin/events/${event.id}`} className="font-semibold hover:underline">
                        {event.title}
                      </Link>
                      <p className="text-xs text-muted">{event.venueName}</p>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-muted">
                      {formatLongDate(event.startsAt)}, {formatTime(event.startsAt)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col items-start gap-1">
                        <StatusBadge kind={EVENT_STATUS_KIND[event.status]}>{STATUS_LABEL[event.status]}</StatusBadge>
                        {event.refundNeeded > 0 && (
                          <StatusBadge kind="bad">Повернень: {event.refundNeeded}</StatusBadge>
                        )}
                      </div>
                    </td>
                    <td className="min-w-32 px-4 py-3">
                      <p className="tabular-nums">{soldLabel(event)}</p>
                      {event.capacity ? (
                        <div aria-hidden className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-fg/10">
                          <div className="h-full rounded-full bg-brand" style={{ width: `${share}%` }} />
                        </div>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">{formatUah(event.revenueUah)}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap justify-end gap-x-3 gap-y-1 text-xs font-semibold text-brand">
                        <Link href={`/admin/events/${event.id}/tickets`} className="hover:underline">
                          Квитки
                        </Link>
                        <Link href={`/admin/events/${event.id}/scan`} className="hover:underline">
                          Вхід
                        </Link>
                        <Link href={`/admin/orders?event=${event.id}`} className="hover:underline">
                          Замовлення
                        </Link>
                        <Link href={`/admin/events/new?from=${event.id}`} className="hover:underline">
                          Дублювати
                        </Link>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
