import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { OrderRow } from "@/components/admin/OrderRow";
import { listAdminEvents, listAllOrders, getOverview, SessionExpired } from "@/lib/admin-api";
import { LOGIN_PATH, requireSessionToken } from "@/lib/admin-session";
import { filterEvents, formatUah, soldLabel } from "@/lib/admin-logic";
import { formatLongDate, formatTime } from "@/lib/event-logic";

export default function AdminHomePage() {
  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-4xl">Огляд</h1>
        <Link href="/admin/events/new" className="btn btn-primary">
          Нова подія
        </Link>
      </div>
      <Suspense fallback={<p role="status" className="text-muted">Завантажуємо…</p>}>
        <Dashboard />
      </Suspense>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-2xl border border-line bg-surface/40 p-4">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="text-2xl font-bold tabular-nums">{value}</dd>
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  );
}

async function Dashboard() {
  const token = await requireSessionToken();
  let data;
  try {
    const [overview, events, refunds] = await Promise.all([
      getOverview(token),
      listAdminEvents(token),
      listAllOrders(token, { refund: true }),
    ]);
    data = { overview, events, refunds: refunds.orders };
  } catch (error) {
    if (error instanceof SessionExpired) redirect(LOGIN_PATH);
    throw error;
  }
  const { overview, events, refunds } = data;
  const upcoming = filterEvents(events, "upcoming", "", new Date()).slice(0, 4);

  return (
    <>
      <section aria-labelledby="attention" className="flex flex-col gap-4">
        <h2 id="attention" className="text-xl font-semibold">
          Потребує уваги
        </h2>
        {refunds.length === 0 && overview.draftEvents === 0 ? (
          <p className="rounded-2xl border border-line p-5 text-muted">Усе гаразд: повернень немає.</p>
        ) : (
          <>
            {refunds.length > 0 && (
              <div className="rounded-2xl border border-fg p-5">
                <p className="font-semibold">Повернути гроші: {refunds.length}</p>
                <p className="mt-1 text-sm text-muted">
                  Гість попросив повернення або заплатив, але квиток видати не вдалося. Поверніть гроші в кабінеті
                  WayForPay і натисніть «Позначити як повернене»: квитки замовлення скасуються.
                </p>
                <ul className="mt-2 divide-y divide-line">
                  {refunds.map((order) => (
                    <OrderRow key={order.id} order={order} />
                  ))}
                </ul>
              </div>
            )}
            {overview.draftEvents > 0 && (
              <p className="rounded-2xl border border-line p-5">
                Чернеток подій: {overview.draftEvents}. Гості їх не бачать.{" "}
                <Link href="/admin/events?show=draft" className="font-semibold underline underline-offset-4">
                  Відкрити
                </Link>
              </p>
            )}
          </>
        )}
      </section>

      <section aria-labelledby="totals" className="flex flex-col gap-4">
        <h2 id="totals" className="text-xl font-semibold">
          Підсумки
        </h2>
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Дійсних квитків" value={overview.ticketsSold} hint="Онлайн і видані вручну" />
          <Stat label="Виручка онлайн" value={formatUah(overview.revenueUah)} hint="Оплачені замовлення" />
          <Stat label="Повернено" value={formatUah(overview.refundedUah)} />
          <Stat label="Зайшло" value={overview.checkedIn} hint={`З ${overview.ticketsSold} квитків`} />
        </dl>
        {overview.openReservations > 0 && (
          <p className="text-sm text-muted">
            Зараз {overview.openReservations} замовлень чекають оплати: місця тримаються до 15 хвилин.
          </p>
        )}
      </section>

      <section aria-labelledby="upcoming" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="upcoming" className="text-xl font-semibold">
            Найближчі події
          </h2>
          <Link href="/admin/events" className="text-sm font-semibold underline underline-offset-4">
            Усі події
          </Link>
        </div>
        {upcoming.length === 0 ? (
          <p className="text-muted">Майбутніх подій немає. Створіть нову.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {upcoming.map((event) => {
              const share = event.capacity ? Math.min(100, (event.sold / event.capacity) * 100) : 0;
              return (
                <li key={event.id} className="flex flex-col gap-3 rounded-2xl border border-line p-5">
                  <Link href={`/admin/events/${event.id}`} className="flex flex-col gap-0.5">
                    <span className="text-lg font-semibold">{event.title}</span>
                    <span className="text-sm text-muted">
                      {formatLongDate(event.startsAt)}, {formatTime(event.startsAt)} · {event.venueName}
                    </span>
                  </Link>
                  <div>
                    <p className="flex justify-between text-sm">
                      <span>Продано {soldLabel(event)}</span>
                      <span className="text-muted">{formatUah(event.revenueUah)}</span>
                    </p>
                    {event.capacity ? (
                      <div aria-hidden className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface">
                        <div className="h-full bg-fg" style={{ width: `${share}%` }} />
                      </div>
                    ) : null}
                  </div>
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
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}
