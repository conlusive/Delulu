import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { OrdersTable } from "@/components/admin/OrdersTable";
import { Icon, PageHeader, StatCard, StatusBadge } from "@/components/admin/ui";
import { getOverview, listAdminEvents, listAllOrders, SessionExpired } from "@/lib/admin-api";
import { EVENT_STATUS_KIND, filterEvents, formatUah, soldLabel } from "@/lib/admin-logic";
import { LOGIN_PATH, requireSessionToken } from "@/lib/admin-session";
import { STATUS_LABEL } from "@/lib/admin-types";
import { formatLongDate, formatTime } from "@/lib/event-logic";

export default function AdminHomePage() {
  return (
    <>
      <PageHeader
        title="Огляд"
        description="Що потребує уваги й як ідуть продажі."
        action={
          <Link href="/admin/events/new" className="btn btn-primary">
            Нова подія
          </Link>
        }
      />
      <Suspense fallback={<p role="status" className="text-muted">Завантажуємо…</p>}>
        <Dashboard />
      </Suspense>
    </>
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
  const allClear = refunds.length === 0 && overview.draftEvents === 0;

  return (
    <>
      <section aria-labelledby="attention" className="flex flex-col gap-3">
        <h2 id="attention" className="text-lg font-semibold">
          Потребує уваги
        </h2>
        {allClear && (
          <p className="card flex items-center gap-3 border-ok/40 p-4 text-sm">
            <StatusBadge kind="ok">Усе гаразд</StatusBadge>
            Повернень немає, чернеток немає.
          </p>
        )}
        {refunds.length > 0 && (
          <div className="flex flex-col gap-3 rounded-2xl border border-bad/50 bg-bad/5 p-4">
            <div className="flex flex-wrap items-center gap-3">
              <StatusBadge kind="bad">Повернути гроші: {refunds.length}</StatusBadge>
              <p className="text-sm text-muted">
                Гість попросив повернення або заплатив, але квиток видати не вдалося. Поверніть гроші в кабінеті
                WayForPay і натисніть «Позначити як повернене».
              </p>
            </div>
            <OrdersTable orders={refunds} />
          </div>
        )}
        {overview.draftEvents > 0 && (
          <p className="flex flex-wrap items-center gap-3 rounded-2xl border border-warn/40 bg-warn/5 p-4 text-sm">
            <StatusBadge kind="warn">Чернеток: {overview.draftEvents}</StatusBadge>
            Гості їх не бачать.
            <Link href="/admin/events?show=draft" className="font-semibold text-brand hover:underline">
              Відкрити
            </Link>
          </p>
        )}
      </section>

      <section aria-labelledby="totals" className="flex flex-col gap-3">
        <h2 id="totals" className="text-lg font-semibold">
          Підсумки
        </h2>
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            label="Дійсних квитків"
            value={overview.ticketsSold}
            hint="Онлайн і видані вручну"
            kind="muted"
            icon={<Icon name="ticket" />}
          />
          <StatCard
            label="Виручка онлайн"
            value={formatUah(overview.revenueUah)}
            hint="Оплачені замовлення"
            kind="ok"
            icon={<Icon name="money" />}
          />
          <StatCard
            label="Повернено"
            value={formatUah(overview.refundedUah)}
            hint="Уже відправлено гостям"
            kind="warn"
            icon={<Icon name="undo" />}
          />
          <StatCard
            label="Зайшло"
            value={overview.checkedIn}
            hint={`З ${overview.ticketsSold} квитків`}
            kind="info"
            icon={<Icon name="door" />}
          />
        </dl>
        {overview.openReservations > 0 && (
          <p className="text-sm text-muted">
            Зараз {overview.openReservations} замовлень чекають оплати: місця тримаються до 15 хвилин.
          </p>
        )}
      </section>

      <section aria-labelledby="upcoming" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="upcoming" className="text-lg font-semibold">
            Найближчі події
          </h2>
          <Link href="/admin/events" className="text-sm font-semibold text-brand hover:underline">
            Усі події
          </Link>
        </div>
        {upcoming.length === 0 ? (
          <p className="card p-5 text-sm text-muted">Майбутніх подій немає. Створіть нову.</p>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {upcoming.map((event) => {
              const share = event.capacity ? Math.min(100, (event.sold / event.capacity) * 100) : 0;
              return (
                <li key={event.id} className="card flex flex-col gap-3 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <Link href={`/admin/events/${event.id}`} className="flex min-w-0 flex-col gap-0.5 hover:underline">
                      <span className="truncate text-base font-semibold">{event.title}</span>
                      <span className="text-sm text-muted">
                        {formatLongDate(event.startsAt)}, {formatTime(event.startsAt)} · {event.venueName}
                      </span>
                    </Link>
                    <StatusBadge kind={EVENT_STATUS_KIND[event.status]}>{STATUS_LABEL[event.status]}</StatusBadge>
                  </div>
                  <div>
                    <p className="flex justify-between text-sm">
                      <span>Продано {soldLabel(event)}</span>
                      <span className="font-semibold tabular-nums text-ok">{formatUah(event.revenueUah)}</span>
                    </p>
                    {event.capacity ? (
                      <div aria-hidden className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-fg/10">
                        <div className="h-full rounded-full bg-brand" style={{ width: `${share}%` }} />
                      </div>
                    ) : null}
                  </div>
                  <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm font-semibold text-brand">
                    <Link href={`/admin/events/${event.id}/tickets`} className="hover:underline">
                      Квитки
                    </Link>
                    <Link href={`/admin/events/${event.id}/scan`} className="hover:underline">
                      Вхід
                    </Link>
                    <Link href={`/admin/orders?event=${event.id}`} className="hover:underline">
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
