import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { CancelTicketButton } from "@/components/admin/CancelTicketButton";
import { MarkRefundedButton } from "@/components/admin/MarkRefundedButton";
import { IssueTicketForm } from "@/components/admin/IssueTicketForm";
import { UndoCheckInButton } from "@/components/admin/UndoCheckInButton";
import { getEventOrders, getEventTickets, SessionExpired } from "@/lib/admin-api";
import { LOGIN_PATH, requireSessionToken } from "@/lib/admin-session";
import type { OrderState } from "@/lib/admin-types";
import { formatLongDate, formatTime } from "@/lib/event-logic";

const ORDER_LABELS: Record<OrderState, string> = {
  pending: "чекає оплати",
  paid: "оплачено",
  expired: "час вийшов",
  declined: "відхилено",
  refund_needed: "потрібне повернення",
  refunded: "повернуто",
};

export default function EventTicketsPage({ params }: PageProps<"/admin/events/[id]/tickets">) {
  return (
    <div className="flex max-w-4xl flex-col gap-8">
      <Suspense fallback={<p role="status" className="text-muted">Завантажуємо квитки…</p>}>
        <EventTickets params={params} />
      </Suspense>
    </div>
  );
}

async function EventTickets({ params }: Pick<PageProps<"/admin/events/[id]/tickets">, "params">) {
  const { id: rawId } = await params;
  if (!/^[1-9]\d{0,9}$/.test(rawId)) notFound();
  const eventId = Number(rawId);

  const token = await requireSessionToken();
  let data;
  let orders;
  try {
    [data, orders] = await Promise.all([getEventTickets(token, eventId), getEventOrders(token, eventId)]);
  } catch (error) {
    if (error instanceof SessionExpired) redirect(LOGIN_PATH);
    throw error;
  }
  if (data === null || orders === null) notFound();

  return (
    <>
      <div className="flex flex-col gap-2">
        <Link href={`/admin/events/${eventId}`} className="text-sm text-muted underline">
          Редагувати подію
        </Link>
        <h1 className="text-4xl">Квитки: {data.title}</h1>
        <Link href={`/admin/events/${eventId}/scan`} className="btn btn-primary mt-2 self-start">
          Сканер на вході
        </Link>
      </div>

      <section className="flex flex-col gap-3" aria-labelledby="sales">
        <h2 id="sales" className="text-xl font-semibold">
          Продано
        </h2>
        {data.tiers.length === 0 ? (
          <p className="text-muted">Типів квитків ще немає.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line border-y border-line">
            {data.tiers.map((tier) => (
              <li key={tier.name} className="flex flex-wrap justify-between gap-2 py-3">
                <span className="font-medium">{tier.name}</span>
                <span className="text-muted">
                  {tier.sold} {tier.capacity === null ? "(без ліміту)" : `з ${tier.capacity}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="issue">
        <h2 id="issue" className="text-xl font-semibold">
          Видати квиток
        </h2>
        <IssueTicketForm eventId={eventId} tierNames={data.tiers.map((tier) => tier.name)} />
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="orders">
        <h2 id="orders" className="text-xl font-semibold">
          Замовлення онлайн
        </h2>
        {orders.length === 0 ? (
          <p className="text-muted">Онлайн-замовлень ще не було.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line border-y border-line">
            {orders.map((order) => (
              <li key={order.id} className="grid gap-3 py-3 sm:grid-cols-[1fr_auto] sm:items-center">
                <span className="flex flex-col">
                  <span className="break-all font-medium">{order.email}</span>
                  <span className="text-sm text-muted">
                    {order.tierName} × {order.quantity} · {order.amountUah} ₴ · {ORDER_LABELS[order.status]}
                    {order.providerStatus && ` (${order.providerStatus})`} · {formatLongDate(order.createdAt)},{" "}
                    {formatTime(order.createdAt)}
                  </span>
                  {order.status === "refund_needed" && (
                    <span className="text-sm">Гроші списано, а квитків немає: поверніть їх у кабінеті WayForPay.</span>
                  )}
                </span>
                {(order.status === "paid" || order.status === "refund_needed") && (
                  <MarkRefundedButton eventId={eventId} orderId={order.id} />
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="issued">
        <h2 id="issued" className="text-xl font-semibold">
          Видані квитки
        </h2>
        {data.tickets.length === 0 ? (
          <p className="text-muted">Квитків ще не видавали.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line border-y border-line">
            {data.tickets.map((ticket) => (
              <li key={ticket.id} className="grid gap-3 py-3 sm:grid-cols-[1fr_auto] sm:items-center">
                <span className="flex flex-col">
                  <span className="break-all font-medium">{ticket.email}</span>
                  <span className="text-sm text-muted">
                    {ticket.tierName} · {ticket.priceUah} ₴ · видано {formatLongDate(ticket.createdAt)},{" "}
                    {formatTime(ticket.createdAt)}
                    {ticket.status === "cancelled" && " · скасовано"}
                    {ticket.checkedInAt && ` · зайшов о ${formatTime(ticket.checkedInAt)}`}
                  </span>
                </span>
                {ticket.status === "valid" &&
                  (ticket.checkedInAt ? (
                    <UndoCheckInButton eventId={eventId} ticketId={ticket.id} />
                  ) : (
                    <CancelTicketButton eventId={eventId} ticketId={ticket.id} />
                  ))}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
