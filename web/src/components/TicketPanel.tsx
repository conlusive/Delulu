import {
  CLOSED_ACTION_LABEL,
  saleState,
  TICKET_STATUS_LABEL,
  tierStatus,
} from "@/lib/event-logic";
import { PageSection } from "@/components/PageSection";
import { BuyForm } from "@/components/BuyForm";
import type { PartyEvent } from "@/lib/events";

/** Ticket tiers with their state and the single way to buy. */
export function TicketPanel({
  event,
  now,
  className,
}: {
  event: PartyEvent;
  now: Date;
  className?: string;
}) {
  const state = saleState(event, now);

  return (
    <PageSection id="tickets" title="Квитки" className={className}>
      {event.tickets.length > 0 && (
        <ul className="divide-y divide-line">
          {event.tickets.map((tier, index) => {
            const status = tierStatus(event, tier);
            const soldOut = status === "soldOut";
            return (
              <li
                key={index}
                className="flex items-start justify-between gap-4 py-3 first:pt-0"
              >
                <div>
                  <p
                    className={`font-semibold ${soldOut ? "text-muted line-through" : ""}`}
                  >
                    {tier.name}
                  </p>
                  <p className="text-sm text-muted">
                    {TICKET_STATUS_LABEL[status]}
                  </p>
                  {tier.note && (
                    <p className="text-sm text-muted">{tier.note}</p>
                  )}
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
      )}
      {state === "onSale" &&
      !event.ticketUrl &&
      event.tickets.some((tier) => tier.purchasable) ? (
        <BuyForm slug={event.slug} tickets={event.tickets} />
      ) : state === "onSale" && event.ticketUrl ? (
        <a
          href={event.ticketUrl}
          className="btn btn-primary"
          target="_blank"
          rel="noreferrer"
        >
          Купити квиток
          <span className="sr-only"> (відкриється в новій вкладці)</span>
        </a>
      ) : (
        <p className="btn btn-off">
          {CLOSED_ACTION_LABEL[state === "onSale" ? "soon" : state]}
        </p>
      )}
    </PageSection>
  );
}
