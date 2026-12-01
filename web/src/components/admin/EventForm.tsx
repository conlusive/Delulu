"use client";

import { useState, useTransition, type ReactNode } from "react";
import { saveEventAction } from "@/app/admin/actions";
import { type EventFormValues, validateEventForm } from "@/lib/admin-form";
import { EVENT_STATUSES, STATUS_LABEL, TONE_LABEL, type AdminVenue } from "@/lib/admin-types";
import { TICKET_STATUS_LABEL } from "@/lib/event-logic";
import type { EventTone, TicketStatus } from "@/lib/events";

const TONES = Object.keys(TONE_LABEL) as EventTone[];
const TICKET_STATUSES = Object.keys(TICKET_STATUS_LABEL) as TicketStatus[];

type Props = { id: number | null; initial: EventFormValues; venues: AdminVenue[] };

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-2 text-sm font-medium">
      {label}
      {children}
      {hint && <span className="font-normal text-muted">{hint}</span>}
    </label>
  );
}

export function EventForm({ id, initial, venues }: Props) {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<string[]>([]);
  const [pending, startTransition] = useTransition();

  const set = <K extends keyof EventFormValues>(key: K, value: EventFormValues[K]) =>
    setValues((current) => ({ ...current, [key]: value }));
  const text = (key: Exclude<keyof EventFormValues, "lineup" | "tickets">) => ({
    value: values[key],
    onChange: (event: { target: { value: string } }) => set(key, event.target.value),
  });

  function updateRow<K extends "lineup" | "tickets">(key: K, index: number, patch: Partial<EventFormValues[K][number]>) {
    setValues((current) => ({
      ...current,
      [key]: current[key].map((row, position) => (position === index ? { ...row, ...patch } : row)),
    }));
  }
  function removeRow(key: "lineup" | "tickets", index: number) {
    setValues((current) => ({ ...current, [key]: current[key].filter((_, position) => position !== index) }));
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const checked = validateEventForm(values);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    setErrors([]);
    startTransition(async () => {
      // On success the action redirects; it only returns when something is wrong.
      const result = await saveEventAction(id, values);
      setErrors(result.errors);
    });
  }

  if (venues.length === 0) {
    return <p className="text-muted">Спершу потрібен майданчик. Додайте його в базі: розділ майданчиків з’явиться на наступному етапі.</p>;
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-10">
      <section className="grid gap-5 sm:grid-cols-2">
        <Field label="Назва">
          <input className="field" maxLength={120} {...text("title")} />
        </Field>
        <Field label="Адреса сторінки" hint="Малі латинські літери, цифри, дефіси.">
          <input className="field" maxLength={80} {...text("slug")} />
        </Field>
        <div className="sm:col-span-2">
          <Field label="Опис">
            <textarea className="field" maxLength={4000} {...text("summary")} />
          </Field>
        </div>
        <Field label="Номер маршруту">
          <input className="field" inputMode="numeric" {...text("routeNumber")} />
        </Field>
        <Field label="Колір">
          <select className="field" {...text("tone")}>
            {TONES.map((tone) => (
              <option key={tone} value={tone}>
                {TONE_LABEL[tone]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Початок" hint="За київським часом.">
          <input type="datetime-local" className="field" {...text("startsAt")} />
        </Field>
        <Field label="Кінець" hint="Не пізніше ніж за добу від початку.">
          <input type="datetime-local" className="field" {...text("endsAt")} />
        </Field>
        <Field label="Майданчик">
          <select className="field" {...text("venueId")}>
            <option value="">Оберіть…</option>
            {venues.map((venue) => (
              <option key={venue.id} value={venue.id}>
                {venue.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Жанри" hint="Через кому.">
          <input className="field" {...text("genres")} />
        </Field>
        <Field label="Вік від">
          <input className="field" inputMode="numeric" {...text("minAge")} />
        </Field>
        <Field label="Дрес-код">
          <input className="field" maxLength={1000} {...text("dressCode")} />
        </Field>
        <div className="sm:col-span-2">
          <Field label="Посилання на квитки" hint="Лише https. Без посилання квитки показуються як «Скоро».">
            <input type="url" className="field" maxLength={500} {...text("ticketUrl")} />
          </Field>
        </div>
        <Field label="Статус" hint="Лише опубліковані події видно на сайті.">
          <select className="field" {...text("status")}>
            {EVENT_STATUSES.map((status) => (
              <option key={status} value={status}>
                {STATUS_LABEL[status]}
              </option>
            ))}
          </select>
        </Field>
      </section>

      <fieldset className="flex flex-col gap-4">
        <legend className="mb-2 text-xl font-semibold">Лайнап</legend>
        {values.lineup.map((slot, index) => (
          <div key={index} className="grid gap-3 sm:grid-cols-[8rem_1fr_1fr_auto] sm:items-end">
            <Field label="Час">
              <input
                type="time"
                className="field"
                value={slot.time}
                onChange={(event) => updateRow("lineup", index, { time: event.target.value })}
              />
            </Field>
            <Field label="Артист">
              <input
                className="field"
                value={slot.artist}
                onChange={(event) => updateRow("lineup", index, { artist: event.target.value })}
              />
            </Field>
            <Field label="Стиль">
              <input
                className="field"
                value={slot.style}
                onChange={(event) => updateRow("lineup", index, { style: event.target.value })}
              />
            </Field>
            <button type="button" className="btn btn-quiet" onClick={() => removeRow("lineup", index)}>
              Прибрати
            </button>
          </div>
        ))}
        <button
          type="button"
          className="btn btn-quiet self-start"
          onClick={() => set("lineup", [...values.lineup, { time: "", artist: "", style: "" }])}
        >
          Додати виступ
        </button>
      </fieldset>

      <fieldset className="flex flex-col gap-4">
        <legend className="mb-2 text-xl font-semibold">Квитки</legend>
        {values.tickets.map((tier, index) => (
          <div key={index} className="grid gap-3 sm:grid-cols-[1fr_6rem_6rem_9rem_1fr_auto] sm:items-end">
            <Field label="Назва">
              <input
                className="field"
                value={tier.name}
                onChange={(event) => updateRow("tickets", index, { name: event.target.value })}
              />
            </Field>
            <Field label="Ціна, ₴">
              <input
                className="field"
                inputMode="numeric"
                value={tier.priceUah}
                onChange={(event) => updateRow("tickets", index, { priceUah: event.target.value })}
              />
            </Field>
            <Field label="Кількість" hint="Порожньо — без ліміту.">
              <input
                className="field"
                inputMode="numeric"
                value={tier.capacity}
                onChange={(event) => updateRow("tickets", index, { capacity: event.target.value })}
              />
            </Field>
            <Field label="Статус">
              <select
                className="field"
                value={tier.status}
                onChange={(event) => updateRow("tickets", index, { status: event.target.value })}
              >
                {TICKET_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {TICKET_STATUS_LABEL[status]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Примітка">
              <input
                className="field"
                value={tier.note}
                onChange={(event) => updateRow("tickets", index, { note: event.target.value })}
              />
            </Field>
            <button type="button" className="btn btn-quiet" onClick={() => removeRow("tickets", index)}>
              Прибрати
            </button>
          </div>
        ))}
        <button
          type="button"
          className="btn btn-quiet self-start"
          onClick={() =>
            set("tickets", [...values.tickets, { name: "", priceUah: "", status: "soon", note: "", capacity: "" }])
          }
        >
          Додати квиток
        </button>
      </fieldset>

      {errors.length > 0 && (
        <ul role="alert" className="flex list-disc flex-col gap-1 rounded-xl border border-line bg-surface p-4 pl-8 text-sm">
          {errors.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={pending} className="btn btn-primary disabled:opacity-60">
          {pending ? "Зберігаємо…" : "Зберегти"}
        </button>
        <a href="/admin" className="btn btn-quiet">
          Скасувати
        </a>
      </div>
    </form>
  );
}
