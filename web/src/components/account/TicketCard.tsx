import Link from "next/link";
import type { MyTicket } from "@/lib/account-api";
import { formatLongDate, formatTime } from "@/lib/event-logic";

export function inactiveReason(ticket: MyTicket): string | null {
  if (ticket.status === "cancelled") return "Квиток скасовано";
  if (ticket.event.cancelled) return "Подію скасовано";
  if (ticket.ended) return "Подія відбулася";
  return null;
}

export function TicketCard({ ticket }: { ticket: MyTicket }) {
  const reason = inactiveReason(ticket);
  const { event } = ticket;
  return (
    <li
      data-tone={reason ? undefined : event.tone}
      className={`flex flex-col gap-4 rounded-2xl border border-line p-5 sm:p-6 ${reason ? "bg-surface" : ""}`}
    >
      <div className="flex flex-col gap-1">
        {reason && <p className="text-sm font-medium">{reason}</p>}
        <h2 className="text-2xl font-semibold">
          <Link href={`/events/${event.slug}`} className="underline-offset-4 hover:underline">
            {event.title}
          </Link>
        </h2>
        <p className={reason ? "text-muted" : ""}>
          {formatLongDate(event.startsAt)}, {formatTime(event.startsAt)} · {event.venueName}
        </p>
        <p className={reason ? "text-muted" : ""}>
          {ticket.tierName} · {ticket.priceUah === 0 ? "безкоштовно" : `${ticket.priceUah} ₴`}
        </p>
      </div>
      <div className="flex flex-col gap-1 border-t border-line pt-3">
        <span className="text-sm">Код квитка: покажіть його на вході</span>
        <code className="break-all font-mono text-base select-all">{ticket.code}</code>
      </div>
    </li>
  );
}
