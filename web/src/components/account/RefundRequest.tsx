"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { requestRefundAction } from "@/app/(site)/account/actions";

/** A guest asks for the money back; the organizer returns it by hand and the ticket is cancelled then. */
export function RefundRequest({ code }: { code: string }) {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function send() {
    startTransition(async () => {
      const result = await requestRefundAction(code);
      setError(result.error);
      if (result.error) setAsking(false);
    });
  }

  if (!asking) {
    return (
      <div className="flex flex-col items-start gap-1 border-t border-line pt-3">
        <button type="button" onClick={() => setAsking(true)} className="text-sm underline underline-offset-4">
          Повернути квиток
        </button>
        {error && (
          <p role="alert" className="text-sm text-muted">
            {error}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 border-t border-line pt-3">
      <p className="text-sm">
        Надіслати запит на повернення? Усі квитки цього замовлення буде скасовано, а гроші повернуться на картку, якою
        платили.{" "}
        <Link href="/legal/refund" className="underline underline-offset-4">
          Умови
        </Link>
      </p>
      <div className="flex gap-2">
        <button type="button" disabled={pending} onClick={send} className="btn btn-primary min-h-11 px-4 text-sm disabled:opacity-60">
          {pending ? "Надсилаємо…" : "Так, повернути"}
        </button>
        <button type="button" disabled={pending} onClick={() => setAsking(false)} className="btn btn-quiet min-h-11 px-4 text-sm">
          Ні
        </button>
      </div>
    </div>
  );
}
