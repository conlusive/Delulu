import Link from "next/link";
import QRCode from "qrcode";
import type { MyTicket } from "@/lib/account-api";
import { formatLongDate, formatTime } from "@/lib/event-logic";
import { RefundRequest } from "./RefundRequest";

export function inactiveReason(ticket: MyTicket): string | null {
  if (ticket.status === "cancelled") return "Квиток скасовано";
  if (ticket.event.cancelled) return "Подію скасовано";
  if (ticket.ended) return "Подія відбулася";
  return null;
}

export async function TicketCard({ ticket }: { ticket: MyTicket }) {
  const reason = inactiveReason(ticket);
  // Black on white with a quiet margin: scanners need the contrast whatever the page theme is.
  const qr = reason
    ? null
    : await QRCode.toDataURL(ticket.code, { margin: 2, width: 288, errorCorrectionLevel: "M" });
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
        {qr && (
          // A data URL generated on the server: there is nothing for the image optimizer to do.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={qr} alt="QR-код квитка" width={144} height={144} className="mb-2 rounded-xl" />
        )}
        <span className="text-sm">Покажіть QR-код або код на вході</span>
        <code className="break-all font-mono text-base select-all">{ticket.code}</code>
      </div>
      {ticket.refund === "can_request" && <RefundRequest code={ticket.code} />}
      {ticket.refund === "requested" && (
        <p className="border-t border-line pt-3 text-sm text-muted">
          Запит на повернення надіслано. Квиток діє, доки ми не повернемо гроші.
        </p>
      )}
    </li>
  );
}
