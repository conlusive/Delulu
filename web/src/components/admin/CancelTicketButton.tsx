"use client";

import { useState, useTransition } from "react";
import { cancelTicketAction } from "@/app/admin/actions";

type Props = { eventId: number; ticketId: number };

/** Two steps instead of a browser dialog: the first click asks, the second cancels. */
export function CancelTicketButton({ eventId, ticketId }: Props) {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function cancel() {
    startTransition(async () => {
      const result = await cancelTicketAction(eventId, ticketId);
      setError(result.error);
      if (result.error) setAsking(false);
    });
  }

  return (
    <span className="flex flex-col items-start gap-1 sm:items-end">
      {asking ? (
        <span className="flex gap-2">
          <button type="button" disabled={pending} onClick={cancel} className="btn btn-primary min-h-10 sm:min-h-9 px-4 text-sm disabled:opacity-60">
            {pending ? "Скасовуємо…" : "Так, скасувати"}
          </button>
          <button type="button" disabled={pending} onClick={() => setAsking(false)} className="btn btn-quiet min-h-10 sm:min-h-9 px-4 text-sm">
            Ні
          </button>
        </span>
      ) : (
        <button type="button" onClick={() => setAsking(true)} className="btn btn-quiet min-h-10 sm:min-h-9 px-4 text-sm">
          Скасувати квиток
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
