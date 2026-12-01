import { CLOSED_ACTION_LABEL, saleState, TICKET_STATUS_LABEL, tierStatus } from "@/lib/event-logic";
import { BuyForm } from "@/components/BuyForm";
import type { PartyEvent } from "@/lib/events";

/** Ticket tiers with their state and the single way to buy. */
export function TicketPanel({ event, now }: { event: PartyEvent; now: Date }) {
  const state = saleState(event, now);

  return (
    <section
      id="tickets"
      data-accent={event.tone}
      className="flex scroll-mt-24 flex-col gap-4 rounded-2xl border border-line bg-[linear-gradient(160deg,color-mix(in_srgb,var(--tone)_24%,transparent),transparent_65%)] p-5 sm:p-6 lg:sticky lg:top-24"
    >
      <h2 className="display text-2xl">Квитки</h2>
      <ul className="divide-y divide-line">
        {event.tickets.map((tier, index) => {
          const status = tierStatus(event, tier);
          const soldOut = status === "soldOut";
          return (
            <li key={index} className="flex items-start justify-between gap-4 py-3">
              <div>
                <p className={`font-semibold ${soldOut ? "text-muted line-through" : ""}`}>
                  {tier.name}
                </p>
                <p className="text-sm text-muted">{TICKET_STATUS_LABEL[status]}</p>
                {tier.note && <p className="text-sm text-muted">{tier.note}</p>}
              </div>
              <p
                className={`wide whitespace-nowrap text-xl font-bold tabular-nums ${soldOut ? "text-muted" : ""}`}
              >
                {tier.priceUah} ₴
              </p>
            </li>
          );
        })}
      </ul>
      {state === "onSale" && !event.ticketUrl && event.tickets.some((tier) => tier.purchasable) ? (
        <BuyForm slug={event.slug} tickets={event.tickets} />
      ) : state === "onSale" && event.ticketUrl ? (
        <a href={event.ticketUrl} className="btn btn-primary" target="_blank" rel="noreferrer">
          Купити квиток<span className="sr-only"> (відкриється в новій вкладці)</span>
        </a>
      ) : (
        <p className="btn btn-off">{CLOSED_ACTION_LABEL[state === "onSale" ? "soon" : state]}</p>
      )}
    </section>
  );
}
