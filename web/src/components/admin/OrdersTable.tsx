import Link from "next/link";
import { MarkRefundedButton } from "@/components/admin/MarkRefundedButton";
import { StatusBadge } from "@/components/admin/ui";
import { formatUah, ORDER_LABEL, orderKind, refundNote } from "@/lib/admin-logic";
import type { AdminOrder } from "@/lib/admin-types";
import { formatLongDate, formatTime } from "@/lib/event-logic";

const TH = "px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-muted";

/** Orders as a table: who, which event, what, how much, status, and the refund action when it applies. */
export function OrdersTable({ orders }: { orders: AdminOrder[] }) {
  return (
    <>
      <ul className="card divide-y divide-line xl:hidden">
        {orders.map((order) => {
          const note = refundNote(order);
          return (
            <li key={order.id} className="flex flex-col gap-2 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="break-all font-medium">{order.email}</p>
                  <p className="text-xs text-muted">
                    №{order.id} · {formatLongDate(order.createdAt)}, {formatTime(order.createdAt)}
                  </p>
                </div>
                <div className="shrink-0">
                  <StatusBadge kind={orderKind(order)}>{ORDER_LABEL[order.status]}</StatusBadge>
                </div>
              </div>
              <p className="text-sm">
                <Link href={`/admin/events/${order.eventId}/tickets`} className="hover:underline">
                  {order.eventTitle}
                </Link>
                <span className="text-muted">
                  {" "}
                  · {order.tierName} × {order.quantity}
                </span>
              </p>
              <p className="font-semibold tabular-nums">{formatUah(order.amountUah)}</p>
              {note && <p className="text-xs text-bad">{note}</p>}
              {(note || order.status === "paid") && (
                <div>
                  <MarkRefundedButton eventId={order.eventId} orderId={order.id} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <div className="card hidden overflow-x-auto xl:block">
        <table className="w-full min-w-[56rem] border-collapse text-sm">
          <thead className="border-b border-line">
            <tr>
              <th className={TH}>Клієнт</th>
              <th className={TH}>Подія</th>
              <th className={TH}>Квиток</th>
              <th className={`${TH} text-right`}>Сума</th>
              <th className={TH}>Статус</th>
              <th className={TH}>Створено</th>
              <th className={TH}>
                <span className="sr-only">Дії</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {orders.map((order) => {
              const note = refundNote(order);
              return (
                <tr key={order.id} className="align-top hover:bg-fg/[0.03]">
                  <td className="px-4 py-3">
                    <p className="break-all font-medium">{order.email}</p>
                    <p className="text-xs text-muted">№{order.id}</p>
                  </td>
                  <td className="px-4 py-3">
                    <Link href={`/admin/events/${order.eventId}/tickets`} className="hover:underline">
                      {order.eventTitle}
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-muted">
                    {order.tierName} × {order.quantity}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums">{formatUah(order.amountUah)}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-col items-start gap-1">
                      <StatusBadge kind={orderKind(order)}>{ORDER_LABEL[order.status]}</StatusBadge>
                      {note && <p className="max-w-52 text-xs text-bad">{note}</p>}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-muted">
                    {formatLongDate(order.createdAt)}, {formatTime(order.createdAt)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {(note || order.status === "paid") && (
                      <MarkRefundedButton eventId={order.eventId} orderId={order.id} />
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
