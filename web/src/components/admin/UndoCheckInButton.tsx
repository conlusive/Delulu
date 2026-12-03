"use client";

import { useState, useTransition } from "react";
import { undoCheckInAction } from "@/app/admin/actions";
import type { EntryState } from "@/lib/admin-types";

type Props = { eventId: number; ticketId: number; onDone?: (entry: EntryState | null) => void };

/** Two steps, like cancelling: an entry is only undone to fix an operator's mistake. */
export function UndoCheckInButton({ eventId, ticketId, onDone }: Props) {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function undo() {
    startTransition(async () => {
      const result = await undoCheckInAction(eventId, ticketId);
      setError(result.error);
      setAsking(false);
      if (!result.error) onDone?.(result.entry);
    });
  }

  return (
    <span className="flex flex-col items-start gap-1 sm:items-end">
      {asking ? (
        <span className="flex gap-2">
          <button type="button" disabled={pending} onClick={undo} className="btn btn-primary min-h-10 sm:min-h-9 px-4 text-sm disabled:opacity-60">
            {pending ? "Скасовуємо…" : "Так, не зайшов"}
          </button>
          <button type="button" disabled={pending} onClick={() => setAsking(false)} className="btn btn-quiet min-h-10 sm:min-h-9 px-4 text-sm">
            Ні
          </button>
        </span>
      ) : (
        <button type="button" onClick={() => setAsking(true)} className="btn btn-quiet min-h-10 sm:min-h-9 px-4 text-sm">
          Скасувати вхід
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
