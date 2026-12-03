import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { Suspense } from "react";
import { formatLongDate, formatTime } from "@/lib/event-logic";
import { lookupTicket, type PublicTicket } from "@/lib/ticket-api";

export const metadata: Metadata = {
  title: "Квиток",
  // The address is a secret of its holder: it must never reach a search engine.
  robots: { index: false, follow: false },
};

export default function TicketPage({ params }: PageProps<"/t/[code]">) {
  return (
    <div className="shell flex flex-col gap-8 py-12 sm:py-20">
      <Suspense fallback={<p role="status" className="text-muted">Завантажуємо квиток…</p>}>
        <Ticket params={params} />
      </Suspense>
    </div>
  );
}

/** Why a ticket cannot be used, or null when it can. */
function inactiveReason(ticket: PublicTicket): string | null {
  if (ticket.status === "cancelled") return "Квиток скасовано";
  if (ticket.event.cancelled) return "Подію скасовано";
  if (ticket.used) return "Квиток уже використано на вході";
  if (ticket.ended) return "Подія відбулася";
  return null;
}

async function Ticket({ params }: Pick<PageProps<"/t/[code]">, "params">) {
  const { code } = await params;
  const lookup = await lookupTicket(code);
  if (lookup.kind === "missing") notFound();
  if (lookup.kind === "busy") {
    return <p role="alert">Забагато запитів. Спробуйте за кілька хвилин.</p>;
  }
  const { ticket } = lookup;
  const { event } = ticket;
  const reason = inactiveReason(ticket);
  // Black on white with a quiet margin: scanners need the contrast whatever the page theme is.
  const qr = reason ? null : await QRCode.toDataURL(code, { margin: 2, width: 560, errorCorrectionLevel: "M" });

  return (
    <article data-accent={event.tone} className="mx-auto flex w-full max-w-md flex-col gap-6">
      <header className="flex flex-col gap-2">
        {reason && (
          <p role="status" className="w-fit rounded-md bg-fg/10 px-2.5 py-1 text-sm font-semibold">
            {reason}
          </p>
        )}
        <h1 className="display text-3xl sm:text-4xl">{event.title}</h1>
        <p className={reason ? "text-muted" : ""}>
          {formatLongDate(event.startsAt)}, {formatTime(event.startsAt)} · {event.venueName}
        </p>
        <p className={reason ? "text-muted" : ""}>
          {ticket.tierName} · {ticket.priceUah === 0 ? "безкоштовно" : `${ticket.priceUah} ₴`}
        </p>
      </header>

      {qr && (
        <div className="flex flex-col items-center gap-3">
          {/* A data URL generated on the server: there is nothing for the image optimizer to do. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} alt="QR-код квитка" width={280} height={280} className="w-full max-w-72 rounded-xl" />
          <p className="text-center text-sm text-muted">
            Покажіть цей QR-код на вході. Підніміть яскравість екрана й збережіть сторінку або зробіть знімок екрана
            на випадок поганого зв’язку.
          </p>
        </div>
      )}

      <div className="flex flex-col gap-1">
        <span className="text-sm text-muted">{qr ? "Якщо QR не читається, назвіть код" : "Код квитка"}</span>
        <code className="break-all font-mono text-base select-all">{code}</code>
      </div>

      <nav className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
        <Link href={`/events/${event.slug}`} className="underline underline-offset-4">
          Про вечірку
        </Link>
        {!reason && (
          <a href={`/events/${event.slug}/calendar.ics`} className="underline underline-offset-4">
            Додати в календар
          </a>
        )}
        <Link href="/account" className="underline underline-offset-4">
          Усі мої квитки
        </Link>
      </nav>
    </article>
  );
}
