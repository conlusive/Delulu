import Link from "next/link";
import { MarkRefundedButton } from "@/components/admin/MarkRefundedButton";
import { formatUah, ORDER_LABEL, refundNote } from "@/lib/admin-logic";
import type { AdminOrder } from "@/lib/admin-types";
import { formatLongDate, formatTime } from "@/lib/event-logic";

/** One order: who, what, how much, and the refund action when it applies. */
export function OrderRow({ order }: { order: AdminOrder }) {
  const note = refundNote(order);
  return (
    <li className="grid gap-x-6 gap-y-2 py-4 sm:grid-cols-[1fr_auto] sm:items-center">
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="break-words font-semibold">{order.email}</p>
        <p className="text-sm text-muted">
          <Link href={`/admin/events/${order.eventId}/tickets`} className="underline underline-offset-4">
            {order.eventTitle}
          </Link>{" "}
          · {order.tierName} × {order.quantity} · {formatUah(order.amountUah)}
        </p>
        <p className="text-sm text-muted">
          {ORDER_LABEL[order.status]} · {formatLongDate(order.createdAt)}, {formatTime(order.createdAt)} · №
          {order.id}
        </p>
        {note && <p className="text-sm font-semibold">{note}</p>}
      </div>
      {(note || order.status === "paid") && (
        <MarkRefundedButton eventId={order.eventId} orderId={order.id} />
      )}
    </li>
  );
}
