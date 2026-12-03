"use client";

import { useState, useTransition } from "react";
import { markRefundedAction } from "@/app/admin/actions";

type Props = { eventId: number; orderId: number };

/** The money is returned in the provider's cabinet; this only records it and cancels the tickets. */
export function MarkRefundedButton({ eventId, orderId }: Props) {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function mark() {
    startTransition(async () => {
      const result = await markRefundedAction(eventId, orderId);
      setError(result.error);
      if (result.error) setAsking(false);
    });
  }

  return (
    <span className="flex flex-col items-start gap-1 sm:items-end">
      {asking ? (
        <>
          <span className="max-w-64 text-sm text-muted sm:text-right">
            Гроші вже повернуто в кабінеті WayForPay? Квитки замовлення буде скасовано.
          </span>
          <span className="flex gap-2">
            <button type="button" disabled={pending} onClick={mark} className="btn btn-primary min-h-10 sm:min-h-9 px-4 text-sm disabled:opacity-60">
              {pending ? "Зберігаємо…" : "Так, повернуто"}
            </button>
            <button type="button" disabled={pending} onClick={() => setAsking(false)} className="btn btn-quiet min-h-10 sm:min-h-9 px-4 text-sm">
              Ні
            </button>
          </span>
        </>
      ) : (
        <button type="button" onClick={() => setAsking(true)} className="btn btn-quiet min-h-10 sm:min-h-9 px-4 text-sm">
          Позначити як повернене
        </button>
      )}
      {error && (
        <span role="alert" className="text-sm text-muted">
          {error}
        </span>
      )}
    </span>
  );
}
