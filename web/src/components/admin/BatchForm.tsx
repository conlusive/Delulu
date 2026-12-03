"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { createBatchAction } from "@/app/admin/actions";

type Props = { eventId: number; tierNames: string[] };

export function BatchForm({ eventId, tierNames }: Props) {
  const [tierName, setTierName] = useState(tierNames[0] ?? "");
  const [label, setLabel] = useState("");
  const [quantity, setQuantity] = useState("20");
  // One key per attempt: sending the same input again (a double click, a retry after a network
  // failure) returns the same batch. Changing the input starts a new attempt.
  const [createKey, setCreateKey] = useState(() => crypto.randomUUID());
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<{ batchId: number; label: string; quantity: number } | null>(null);
  const [pending, startTransition] = useTransition();

  function edit(change: () => void) {
    change();
    setCreateKey(crypto.randomUUID());
    setMade(null);
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setMade(null);
    const count = Number(quantity);
    startTransition(async () => {
      const result = await createBatchAction(eventId, { tierName, label, quantity: count, createKey });
      if (result.error || !result.made) {
        setError(result.error ?? "Не вдалося створити пакет.");
        return;
      }
      setMade(result.made);
      setLabel("");
      setCreateKey(crypto.randomUUID());
    });
  }

  if (tierNames.length === 0) {
    return <p className="text-muted">У події немає типів квитків. Додайте їх у редагуванні події.</p>;
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-[1fr_14rem_8rem_auto] sm:items-end">
        <label className="flex flex-col gap-2 text-sm font-medium">
          Для кого (підпис)
          <input
            className="field"
            maxLength={80}
            placeholder="Каса, Промоутер Олена…"
            autoComplete="off"
            value={label}
            onChange={(event) => edit(() => setLabel(event.target.value))}
          />
        </label>
        <label className="flex flex-col gap-2 text-sm font-medium">
          Тип квитка
          <select className="field" value={tierName} onChange={(event) => edit(() => setTierName(event.target.value))}>
            {tierNames.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-2 text-sm font-medium">
          Кількість
          <input
            className="field tabular-nums"
            inputMode="numeric"
            maxLength={3}
            value={quantity}
            onChange={(event) => edit(() => setQuantity(event.target.value.replace(/\D/g, "")))}
          />
        </label>
        <button type="submit" disabled={pending || !label.trim() || !quantity} className="btn btn-primary disabled:opacity-60">
          {pending ? "Створюємо…" : "Створити пакет"}
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-bad">
          {error}
        </p>
      )}
      {made && (
        <p role="status" className="text-sm">
          Пакет «{made.label}» на {made.quantity} квитків створено.{" "}
          <Link href={`/admin/batches/${made.batchId}/print`} className="underline underline-offset-4">
            Відкрити для друку
          </Link>
        </p>
      )}
    </form>
  );
}
