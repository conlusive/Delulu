"use client";

import { useState, useTransition } from "react";
import { issueTicketAction } from "@/app/admin/actions";

type Props = { eventId: number; tierNames: string[] };

export function IssueTicketForm({ eventId, tierNames }: Props) {
  const [email, setEmail] = useState("");
  const [tierName, setTierName] = useState(tierNames[0] ?? "");
  // One key per attempt: sending the same input again (a double click, a retry after a network
  // failure) returns the same ticket. Changing the input starts a new attempt.
  const [issueKey, setIssueKey] = useState(() => crypto.randomUUID());
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function edit(change: () => void) {
    change();
    setIssueKey(crypto.randomUUID());
    setDone(null);
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setDone(null);
    startTransition(async () => {
      const result = await issueTicketAction(eventId, { email, tierName, issueKey });
      if (result.error || !result.issued) {
        setError(result.error ?? "Не вдалося видати квиток.");
        return;
      }
      const { issued } = result;
      setDone(
        issued.created
          ? `Квиток «${issued.tierName}» видано для ${issued.email}. Гість побачить його в акаунті після входу.`
          : issued.cancelled
            ? `Цей квиток для ${issued.email} уже був виданий і потім скасований. Щоб видати новий, надішліть форму ще раз.`
            : `Цей квиток уже був виданий для ${issued.email}.`,
      );
      setEmail("");
      setIssueKey(crypto.randomUUID());
    });
  }

  if (tierNames.length === 0) {
    return <p className="text-muted">У події немає типів квитків. Додайте їх у редагуванні події.</p>;
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-[1fr_14rem_auto] sm:items-end">
        <label className="flex flex-col gap-2 text-sm font-medium">
          Email гостя
          <input
            type="email"
            className="field"
            maxLength={254}
            autoComplete="off"
            value={email}
            onChange={(event) => edit(() => setEmail(event.target.value))}
          />
        </label>
        <label className="flex flex-col gap-2 text-sm font-medium">
          Тип квитка
          <select
            className="field"
            value={tierName}
            onChange={(event) => edit(() => setTierName(event.target.value))}
          >
            {tierNames.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" disabled={pending} className="btn btn-primary disabled:opacity-60">
          {pending ? "Видаємо…" : "Видати квиток"}
        </button>
      </div>
      {error && (
        <p role="alert" className="rounded-lg border border-line bg-surface p-4 text-sm">
          {error}
        </p>
      )}
      {done && (
        <p role="status" className="rounded-lg border border-line bg-surface p-4 text-sm">
          {done}
        </p>
      )}
    </form>
  );
}
