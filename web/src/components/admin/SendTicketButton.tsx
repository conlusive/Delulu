"use client";

import { useState, useTransition } from "react";
import { sendTicketAction } from "@/app/admin/actions";

/** Emails the ticket link to its holder again; the answer stays next to the button. */
export function SendTicketButton({ ticketId }: { ticketId: number }) {
  const [note, setNote] = useState<{ text: string; failed: boolean } | null>(null);
  const [pending, startTransition] = useTransition();

  function send() {
    startTransition(async () => {
      const result = await sendTicketAction(ticketId);
      setNote(result.sent ? { text: "Лист надіслано.", failed: false } : { text: result.error ?? "Не вдалося.", failed: true });
    });
  }

  return (
    <span className="flex flex-col items-start gap-1 sm:items-end">
      <button type="button" disabled={pending} onClick={send} className="btn btn-quiet disabled:opacity-60">
        {pending ? "Надсилаємо…" : "Надіслати на пошту"}
      </button>
      {note && (
        <span role={note.failed ? "alert" : "status"} className={`text-sm ${note.failed ? "text-bad" : "text-muted"}`}>
          {note.text}
        </span>
      )}
    </span>
  );
}
