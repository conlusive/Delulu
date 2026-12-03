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
      <Suspense
        fallback={
          <p role="status" className="text-muted">
            Завантажуємо події…
          </p>
        }
      >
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
        <nav
          aria-label="Які події показати"
          className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 [&::-webkit-scrollbar]:hidden"
        >
          {EVENT_SHOWS.map((item) => (
            <Link
              key={item}
              href={`/admin/events?show=${item}${query ? `&q=${encodeURIComponent(query)}` : ""}`}
              aria-current={item === show ? "page" : undefined}
              className={`flex min-h-9 shrink-0 items-center whitespace-nowrap rounded-lg border px-3 text-sm font-medium ${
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
          <button type="submit" className="btn btn-quiet min-h-10 sm:min-h-9 px-4 text-sm">
            Знайти
          </button>
        </form>
      </div>

      {shown.length === 0 ? (
        <p className="text-muted">
          {events.length === 0 ? "Подій ще немає. Створіть першу." : "За цим фільтром подій немає."}
        </p>
      ) : (
        <>
          <ul className="card divide-y divide-line xl:hidden">
            {shown.map((event) => {
              const share = event.capacity ? Math.min(100, (event.sold / event.capacity) * 100) : 0;
              return (
                <li key={event.id} className="flex flex-col gap-2 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link href={`/admin/events/${event.id}`} className="font-semibold hover:underline">
                        {event.title}
                      </Link>
                      <p className="text-xs text-muted">
                        {event.venueName} · {formatLongDate(event.startsAt)}, {formatTime(event.startsAt)}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <StatusBadge kind={EVENT_STATUS_KIND[event.status]}>{STATUS_LABEL[event.status]}</StatusBadge>
                      {event.refundNeeded > 0 && <StatusBadge kind="bad">Повернень: {event.refundNeeded}</StatusBadge>}
                    </div>
                  </div>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="tabular-nums text-muted">
                      Продано: <span className="text-fg">{soldLabel(event)}</span>
                    </span>
                    <span className="font-semibold tabular-nums">{formatUah(event.revenueUah)}</span>
                  </div>
                  {event.capacity ? (
                    <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-fg/10">
                      <div className="h-full rounded-full bg-brand" style={{ width: `${share}%` }} />
                    </div>
                  ) : null}
                  <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1 text-sm font-medium text-brand">
                    <Link href={`/admin/events/${event.id}/tickets`}>Квитки</Link>
                    <Link href={`/admin/scan/${event.id}`}>Вхід</Link>
                    <Link href={`/admin/events/${event.id}/report`}>Підсумок</Link>
                    <Link href={`/admin/orders?event=${event.id}`}>Замовлення</Link>
                    <Link href={`/admin/events/new?from=${event.id}`}>Дублювати</Link>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="card hidden overflow-x-auto xl:block">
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
                          <Link href={`/admin/scan/${event.id}`} className="hover:underline">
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
        </>
      )}
    </>
  );
}
