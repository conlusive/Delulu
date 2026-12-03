import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { Icon, PageHeader, StatCard } from "@/components/admin/ui";
import { getReport, SessionExpired } from "@/lib/admin-api";
import { formatUah } from "@/lib/admin-logic";
import { LOGIN_PATH, requireSessionToken } from "@/lib/admin-session";
import { formatLongDate, formatTime } from "@/lib/event-logic";

export default function ReportPage({ params }: PageProps<"/admin/events/[id]/report">) {
  return (
    <Suspense fallback={<p role="status" className="text-muted">Рахуємо підсумок…</p>}>
      <Report params={params} />
    </Suspense>
  );
}

async function Report({ params }: Pick<PageProps<"/admin/events/[id]/report">, "params">) {
  const { id: rawId } = await params;
  if (!/^[1-9]\d{0,9}$/.test(rawId)) notFound();
  const eventId = Number(rawId);

  const token = await requireSessionToken();
  let report;
  try {
    report = await getReport(token, eventId);
  } catch (error) {
    if (error instanceof SessionExpired) redirect(LOGIN_PATH);
    throw error;
  }
  if (report === null) notFound();

  const peak = Math.max(1, ...report.entriesByHour.map((item) => item.count));
  const turnout = report.sold === 0 ? null : Math.round((report.entered / report.sold) * 100);

  return (
    <>
      <PageHeader
        title={`Підсумок: ${report.title}`}
        description={`${formatLongDate(report.startsAt)}, ${formatTime(report.startsAt)}`}
        action={
          <div className="flex flex-wrap gap-2">
            <Link href={`/admin/events/${eventId}/tickets`} className="btn btn-quiet">
              Квитки й замовлення
            </Link>
            <Link href={`/admin/scan/${eventId}`} className="btn btn-primary">
              Вхід
            </Link>
          </div>
        }
      />

      <dl className="grid grid-cols-2 gap-2.5 sm:gap-3 xl:grid-cols-4">
        <StatCard
          label="Продано"
          value={report.sold}
          hint={`Онлайн ${report.soldOnline}, вручну ${report.soldManual}, пакети ${report.soldBatch}`}
          kind="muted"
          icon={<Icon name="ticket" />}
        />
        <StatCard
          label="Зайшло"
          value={report.entered}
          hint={turnout === null ? "Квитків ще не було" : `${turnout}% від проданих`}
          kind="info"
          icon={<Icon name="door" />}
        />
        <StatCard
          label="Виручка онлайн"
          value={formatUah(report.revenueUah)}
          hint="Оплачено й не повернено"
          kind="ok"
          icon={<Icon name="money" />}
        />
        <StatCard
          label="Повернено"
          value={formatUah(report.refundedUah)}
          hint={`Скасованих квитків: ${report.cancelled}`}
          kind="warn"
          icon={<Icon name="undo" />}
        />
      </dl>

      <section className="flex flex-col gap-3" aria-labelledby="tiers">
        <h2 id="tiers" className="text-lg font-semibold">
          За типами квитків
        </h2>
        {report.tiers.length === 0 ? (
          <p className="card p-4 text-sm text-muted">Типів квитків немає.</p>
        ) : (
          <ul className="card divide-y divide-line">
            {report.tiers.map((tier) => (
              <li key={tier.name} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 p-4">
                <span className="font-semibold">{tier.name}</span>
                <span className="text-sm text-muted tabular-nums">
                  Продано {tier.soldOnline + tier.soldManual + tier.soldBatch}
                  {tier.capacity !== null && ` з ${tier.capacity}`} · зайшло {tier.entered} ·{" "}
                  <span className="text-fg">{formatUah(tier.revenueUah)}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="hours">
        <h2 id="hours" className="text-lg font-semibold">
          Коли заходили
        </h2>
        {report.entriesByHour.length === 0 ? (
          <p className="card p-4 text-sm text-muted">Поки ніхто не заходив.</p>
        ) : (
          <ul className="card flex flex-col gap-2 p-4">
            {report.entriesByHour.map((item) => (
              <li key={item.hour} className="grid grid-cols-[3.5rem_1fr_2.5rem] items-center gap-3 text-sm">
                <span className="tabular-nums text-muted">{formatTime(item.hour)}</span>
                <span aria-hidden className="h-2 overflow-hidden rounded-full bg-fg/10">
                  <span className="block h-full rounded-full bg-brand" style={{ width: `${(item.count / peak) * 100}%` }} />
                </span>
                <span className="text-right font-semibold tabular-nums">{item.count}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
