import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { BatchForm } from "@/components/admin/BatchForm";
import { CancelBatchButton } from "@/components/admin/CancelBatchButton";
import { CancelTicketButton } from "@/components/admin/CancelTicketButton";
import { OrdersTable } from "@/components/admin/OrdersTable";
import { PageHeader, StatusBadge } from "@/components/admin/ui";
import { IssueTicketForm } from "@/components/admin/IssueTicketForm";
import { SendTicketButton } from "@/components/admin/SendTicketButton";
import { UndoCheckInButton } from "@/components/admin/UndoCheckInButton";
import { getEventOrders, getEventTickets, listBatches, SessionExpired } from "@/lib/admin-api";
import { LOGIN_PATH, requireSessionToken } from "@/lib/admin-session";
import { formatLongDate, formatTime } from "@/lib/event-logic";

export default function EventTicketsPage({ params }: PageProps<"/admin/events/[id]/tickets">) {
  return (
    <Suspense
      fallback={
        <p role="status" className="text-muted">
          Завантажуємо квитки…
        </p>
      }
    >
      <EventTickets params={params} />
    </Suspense>
  );
}

const TH = "px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-muted";

async function EventTickets({ params }: Pick<PageProps<"/admin/events/[id]/tickets">, "params">) {
  const { id: rawId } = await params;
  if (!/^[1-9]\d{0,9}$/.test(rawId)) notFound();
  const eventId = Number(rawId);

  const token = await requireSessionToken();
  let data;
  let orders;
  let batches;
  try {
    [data, orders, batches] = await Promise.all([
      getEventTickets(token, eventId),
      getEventOrders(token, eventId),
      listBatches(token, eventId),
    ]);
  } catch (error) {
    if (error instanceof SessionExpired) redirect(LOGIN_PATH);
    throw error;
  }
  if (data === null || orders === null || batches === null) notFound();

  return (
    <>
      <PageHeader
        title={data.title}
        description="Квитки й замовлення цієї події."
        action={
          <div className="flex flex-wrap gap-2">
            <Link href={`/admin/events/${eventId}`} className="btn btn-quiet min-h-10 sm:min-h-9 px-4 text-sm">
              Редагувати подію
            </Link>
            <Link href={`/admin/events/${eventId}/report`} className="btn btn-quiet">
              Підсумок
            </Link>
            <Link href={`/admin/scan/${eventId}`} className="btn btn-primary min-h-10 sm:min-h-9 px-4 text-sm">
              Сканер на вході
            </Link>
          </div>
        }
      />

      <section className="flex flex-col gap-3" aria-labelledby="sales">
        <h2 id="sales" className="text-lg font-semibold">
          Продано
        </h2>
        {data.tiers.length === 0 ? (
          <p className="card p-5 text-sm text-muted">Типів квитків ще немає.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {data.tiers.map((tier) => {
              const share = tier.capacity ? Math.min(100, (tier.sold / tier.capacity) * 100) : 0;
              return (
                <li key={tier.name} className="card flex flex-col gap-2 p-4">
                  <p className="flex items-baseline justify-between gap-2">
                    <span className="font-semibold">{tier.name}</span>
                    <span className="tabular-nums text-muted">
                      {tier.sold} {tier.capacity === null ? "(без ліміту)" : `з ${tier.capacity}`}
                    </span>
                  </p>
                  {tier.capacity ? (
                    <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-fg/10">
                      <div className="h-full rounded-full bg-brand" style={{ width: `${share}%` }} />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="card flex flex-col gap-3 p-5" aria-labelledby="issue">
        <h2 id="issue" className="text-lg font-semibold">
          Видати квиток вручну
        </h2>
        <IssueTicketForm eventId={eventId} tierNames={data.tiers.map((tier) => tier.name)} />
      </section>

      <section className="card flex flex-col gap-4 p-5" aria-labelledby="batches">
        <div className="flex flex-col gap-1">
          <h2 id="batches" className="text-lg font-semibold">
            Пакети квитків
          </h2>
          <p className="text-sm text-muted">
            Квитки, зроблені наперед для каси чи промоутера: кожен має свій QR, працює один раз і займає місце в ліміті
            типу. У виручку онлайн не входять.
          </p>
        </div>
        <BatchForm eventId={eventId} tierNames={data.tiers.map((tier) => tier.name)} />
        {batches.length > 0 && (
          <ul className="flex flex-col divide-y divide-line border-t border-line">
            {batches.map((batch) => (
              <li key={batch.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="font-semibold">
                    {batch.label} <span className="font-normal text-muted">· {batch.tierName}</span>
                  </p>
                  <p className="text-sm tabular-nums text-muted">
                    Зроблено {batch.quantity} · дійсних {batch.valid} · зайшло {batch.entered}
                    {batch.cancelled > 0 && ` · скасовано ${batch.cancelled}`}
                  </p>
                </div>
                <div className="flex flex-wrap items-start gap-2">
                  {batch.valid > 0 && (
                    <>
                      <Link href={`/admin/batches/${batch.id}/print`} className="btn btn-quiet">
                        Друк
                      </Link>
                      <a href={`/admin/batches/${batch.id}/export`} className="btn btn-quiet">
                        CSV
                      </a>
                    </>
                  )}
                  {batch.valid > batch.entered && <CancelBatchButton eventId={eventId} batchId={batch.id} />}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="orders">
        <h2 id="orders" className="text-lg font-semibold">
          Замовлення онлайн
        </h2>
        {orders.length === 0 ? (
          <p className="card p-5 text-sm text-muted">Онлайн-замовлень ще не було.</p>
        ) : (
          <OrdersTable orders={orders} />
        )}
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="issued">
        <h2 id="issued" className="text-lg font-semibold">
          Видані квитки
        </h2>
        {data.tickets.length === 0 ? (
          <p className="card p-5 text-sm text-muted">Квитків ще не видавали.</p>
        ) : (
          <>
            <ul className="card divide-y divide-line xl:hidden">
              {data.tickets.map((ticket) => (
                <li key={ticket.id} className="flex flex-col gap-2 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="break-all font-medium">{ticket.email}</p>
                      <p className="text-xs text-muted">
                        {ticket.tierName} · {ticket.priceUah} ₴ · {formatLongDate(ticket.createdAt)},{" "}
                        {formatTime(ticket.createdAt)}
                      </p>
                    </div>
                    <div className="shrink-0">
                      {ticket.status === "cancelled" ? (
                        <StatusBadge kind="muted">Скасований</StatusBadge>
                      ) : ticket.checkedInAt ? (
                        <StatusBadge kind="info">Зайшов о {formatTime(ticket.checkedInAt)}</StatusBadge>
                      ) : (
                        <StatusBadge kind="ok">Дійсний</StatusBadge>
                      )}
                    </div>
                  </div>
                  {ticket.status === "valid" && (
                    <div className="flex flex-wrap gap-2">
                      {!ticket.checkedInAt && <SendTicketButton ticketId={ticket.id} />}
                      {ticket.checkedInAt ? (
                        <UndoCheckInButton eventId={eventId} ticketId={ticket.id} />
                      ) : (
                        <CancelTicketButton eventId={eventId} ticketId={ticket.id} />
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            <div className="card hidden overflow-x-auto xl:block">
              <table className="w-full min-w-[44rem] border-collapse text-sm">
                <thead className="border-b border-line">
                  <tr>
                    <th className={TH}>Гість</th>
                    <th className={TH}>Квиток</th>
                    <th className={TH}>Статус</th>
                    <th className={TH}>Видано</th>
                    <th className={TH}>
                      <span className="sr-only">Дії</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.tickets.map((ticket) => (
                    <tr key={ticket.id} className="align-top hover:bg-fg/[0.03]">
                      <td className="break-all px-4 py-3 font-medium">{ticket.email}</td>
                      <td className="px-4 py-3 text-muted">
                        {ticket.tierName} · {ticket.priceUah} ₴
                      </td>
                      <td className="px-4 py-3">
                        {ticket.status === "cancelled" ? (
                          <StatusBadge kind="muted">Скасований</StatusBadge>
                        ) : ticket.checkedInAt ? (
                          <StatusBadge kind="info">Зайшов о {formatTime(ticket.checkedInAt)}</StatusBadge>
                        ) : (
                          <StatusBadge kind="ok">Дійсний</StatusBadge>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-muted">
                        {formatLongDate(ticket.createdAt)}, {formatTime(ticket.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex flex-wrap justify-end gap-2">
                          {ticket.status === "valid" && !ticket.checkedInAt && (
                            <SendTicketButton ticketId={ticket.id} />
                          )}
                          {ticket.status === "valid" &&
                            (ticket.checkedInAt ? (
                              <UndoCheckInButton eventId={eventId} ticketId={ticket.id} />
                            ) : (
                              <CancelTicketButton eventId={eventId} ticketId={ticket.id} />
                            ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </>
  );
}
