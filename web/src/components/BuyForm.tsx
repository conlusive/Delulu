"use client";

import { useActionState, useEffect, useRef } from "react";
import { buyAction, type BuyState } from "@/app/(site)/checkout/actions";
import type { TicketTier } from "@/lib/events";

const INITIAL: BuyState = { error: null };
const MAX_QUANTITY = 6;

/** Buying through our own checkout: the tickets are held for 15 minutes while the buyer pays. */
export function BuyForm({ slug, tickets }: { slug: string; tickets: TicketTier[] }) {
  const tiers = tickets.filter((tier) => tier.purchasable);
  const [state, action, pending] = useActionState(buyAction, INITIAL);
  // One key per attempt, so a double click returns the same order; any edit starts a new attempt.
  const key = useRef<string | null>(null);

  // Back from the checkout restores this form from the history: a finished attempt must not
  // be replayed with its old key, which would hand back the old, possibly expired order.
  useEffect(() => {
    const reset = (event: PageTransitionEvent) => {
      if (event.persisted) key.current = null;
    };
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);

  if (tiers.length === 0) return null;

  return (
    <form
      action={(formData) => {
        key.current ??= crypto.randomUUID();
        formData.set("requestKey", key.current);
        action(formData);
      }}
      onChange={() => {
        key.current = null;
      }}
      className="flex flex-col gap-4"
    >
      <input type="hidden" name="eventSlug" value={slug} />
      <label className="flex flex-col gap-2 text-sm font-medium">
        Квиток
        <select name="tierName" className="field" defaultValue={tiers[0].name}>
          {tiers.map((tier) => (
            <option key={tier.name} value={tier.name}>
              {tier.name} · {tier.priceUah} ₴
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-2 text-sm font-medium">
        Кількість
        <select name="quantity" className="field" defaultValue="1">
          {Array.from({ length: MAX_QUANTITY }, (_, index) => index + 1).map((count) => (
            <option key={count} value={count}>
              {count}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-2 text-sm font-medium">
        Email для квитків
        <input name="email" type="email" autoComplete="email" required maxLength={254} className="field" />
      </label>
      {state.error && (
        <p role="alert" className="text-sm font-medium">
          {state.error}
        </p>
      )}
      <button type="submit" disabled={pending} className="btn btn-primary disabled:opacity-60">
        {pending ? "Резервуємо…" : "Купити квиток"}
      </button>
      <p className="text-sm text-muted">Квитки утримуємо 15 хвилин, поки ви оплачуєте. Оплата через WayForPay.</p>
    </form>
  );
}
