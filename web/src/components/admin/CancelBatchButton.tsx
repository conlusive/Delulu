"use client";

import { useState, useTransition } from "react";
import { cancelBatchAction } from "@/app/admin/actions";

/** Two steps instead of a browser dialog: the first click asks, the second cancels the unused tickets. */
export function CancelBatchButton({ eventId, batchId }: { eventId: number; batchId: number }) {
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState<{ text: string; failed: boolean } | null>(null);
  const [pending, startTransition] = useTransition();

  function cancel() {
    startTransition(async () => {
      const result = await cancelBatchAction(eventId, batchId);
      setAsking(false);
      setNote(
        result.error
          ? { text: result.error, failed: true }
          : { text: `Скасовано квитків: ${result.cancelled}.`, failed: false },
      );
    });
  }

  return (
    <span className="flex flex-col items-start gap-1">
      {asking ? (
        <span className="flex gap-2">
          <button type="button" disabled={pending} onClick={cancel} className="btn btn-primary disabled:opacity-60">
            {pending ? "Скасовуємо…" : "Так, скасувати невикористані"}
          </button>
          <button type="button" disabled={pending} onClick={() => setAsking(false)} className="btn btn-quiet">
            Ні
          </button>
        </span>
      ) : (
        <button type="button" onClick={() => setAsking(true)} className="btn btn-quiet">
          Скасувати невикористані
        </button>
      )}
      {note && (
        <span role={note.failed ? "alert" : "status"} className={`text-sm ${note.failed ? "text-bad" : "text-muted"}`}>
          {note.text}
        </span>
      )}
    </span>
  );
}
