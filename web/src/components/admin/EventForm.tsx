"use client";

import { useState, useTransition, type ReactNode } from "react";
import { saveEventAction } from "@/app/admin/actions";
import { type EventFormValues, slugify, validateEventForm } from "@/lib/admin-form";
import { EVENT_STATUSES, STATUS_LABEL, TONE_LABEL, type AdminVenue } from "@/lib/admin-types";
import { TICKET_STATUS_LABEL } from "@/lib/event-logic";
import type { EventTone, TicketStatus } from "@/lib/events";

const TONES = Object.keys(TONE_LABEL) as EventTone[];
const TICKET_STATUSES = Object.keys(TICKET_STATUS_LABEL) as TicketStatus[];

type Props = { id: number | null; initial: EventFormValues; venues: AdminVenue[] };

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm font-medium">
      {label}
      {children}
      {hint && <span className="text-xs font-normal text-muted">{hint}</span>}
    </label>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="card flex flex-col gap-5 p-4 sm:p-5">
      <header className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold">{title}</h2>
        {hint && <p className="text-sm text-muted">{hint}</p>}
      </header>
      {children}
    </section>
  );
}

/** One choice out of a few, shown as buttons you can see all at once. */
function Choice<T extends string>({
  legend,
  hint,
  value,
  options,
  onChange,
  renderOption,
}: {
  legend: string;
  hint?: string;
  value: string;
  options: readonly T[];
  onChange: (value: T) => void;
  renderOption: (option: T, selected: boolean) => ReactNode;
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-sm font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => {
          const selected = option === value;
          return (
            <label
              key={option}
              className={`flex min-h-10 sm:min-h-9 cursor-pointer items-center gap-2 rounded-lg border px-4 text-sm font-medium transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand ${
                selected ? "border-brand bg-brand text-white" : "border-line hover:bg-surface"
              }`}
            >
              <input
                type="radio"
                name={legend}
                value={option}
                checked={selected}
                onChange={() => onChange(option)}
                className="sr-only"
              />
              {renderOption(option, selected)}
            </label>
          );
        })}
      </div>
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </fieldset>
  );
}

/** A repeated row (a set, a ticket tier) as its own card with a clear remove button. */
function Row({ title, onRemove, children }: { title: string; onRemove: () => void; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-line bg-bg/60 p-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-semibold text-muted">{title}</p>
        <button
          type="button"
          onClick={onRemove}
          className="min-h-9 rounded-lg px-3 text-sm text-muted hover:bg-surface hover:text-fg"
        >
          Прибрати
        </button>
      </div>
      {children}
    </div>
  );
}

export function EventForm({ id, initial, venues }: Props) {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<string[]>([]);
  const [pending, startTransition] = useTransition();
  // A new event follows its title for the page address until the address is edited by hand.
  const [slugTouched, setSlugTouched] = useState(id !== null);

  const set = <K extends keyof EventFormValues>(key: K, value: EventFormValues[K]) =>
    setValues((current) => ({ ...current, [key]: value }));
  const text = (key: Exclude<keyof EventFormValues, "lineup" | "tickets">) => ({
    value: values[key],
    onChange: (event: { target: { value: string } }) => set(key, event.target.value),
  });

  function changeTitle(title: string) {
    setValues((current) => ({
      ...current,
      title,
      slug: slugTouched ? current.slug : slugify(title),
    }));
  }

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
    return (
      <p className="text-muted">
        Спершу потрібен майданчик.{" "}
        <a href="/admin/venues" className="font-semibold text-fg underline underline-offset-4">
          Додати майданчик
        </a>
      </p>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-6">
      <Section title="Про подію" hint="Назва, опис і колір афіші: з них складається сторінка події.">
        <Field label="Назва">
          <input
            className="field"
            maxLength={120}
            placeholder="Наприклад: Вайлд вест"
            value={values.title}
            onChange={(event) => changeTitle(event.target.value)}
          />
        </Field>
        <Field
          label="Опис"
          hint="Показується на сторінці події в розділі «Про вечірку», можна кілька абзаців. На головній видно перші три рядки."
        >
          <textarea
            className="field min-h-40"
            rows={7}
            maxLength={4000}
            placeholder="Про що ця вечірка, яка музика й атмосфера, що варто знати гостям"
            {...text("summary")}
          />
        </Field>
        <Choice
          legend="Колір афіші"
          value={values.tone}
          options={TONES}
          onChange={(tone) => set("tone", tone)}
          renderOption={(tone, selected) => (
            <>
              <span
                aria-hidden
                data-tone={tone}
                className={`size-4 rounded-lg bg-[var(--tone)] ${selected ? "ring-2 ring-bg" : ""}`}
              />
              {TONE_LABEL[tone]}
            </>
          )}
        />
        <Choice
          legend="Статус"
          hint="Лише опубліковані події видно на сайті."
          value={values.status}
          options={EVENT_STATUSES}
          onChange={(status) => set("status", status)}
          renderOption={(status) => STATUS_LABEL[status]}
        />
      </Section>

      <Section title="Коли і де">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Початок" hint="За київським часом.">
            <input type="datetime-local" className="field" {...text("startsAt")} />
          </Field>
          <Field label="Кінець" hint="Не пізніше ніж за добу від початку.">
            <input type="datetime-local" className="field" {...text("endsAt")} />
          </Field>
        </div>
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
      </Section>

      <Section title="Деталі для гостей">
        <div className="grid gap-5 sm:grid-cols-[1fr_8rem]">
          <Field label="Жанри" hint="Через кому: house, techno.">
            <input className="field" placeholder="house, techno" {...text("genres")} />
          </Field>
          <Field label="Вік від">
            <input className="field" inputMode="numeric" {...text("minAge")} />
          </Field>
        </div>
        <Field label="Дрес-код">
          <input className="field" maxLength={1000} placeholder="Наприклад: ковбойські капелюхи" {...text("dressCode")} />
        </Field>
      </Section>

      <Section title="Лайнап" hint="Хто й о котрій грає. Виступ триває до початку наступного.">
        {values.lineup.map((slot, index) => (
          <Row key={index} title={`Виступ ${index + 1}`} onRemove={() => removeRow("lineup", index)}>
            <div className="grid gap-3 sm:grid-cols-[8rem_1fr_1fr]">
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
            </div>
          </Row>
        ))}
        <button
          type="button"
          className="btn btn-quiet self-start"
          onClick={() => set("lineup", [...values.lineup, { time: "", artist: "", style: "" }])}
        >
          + Додати виступ
        </button>
      </Section>

      <Section title="Квитки" hint="Типи квитків із ціною. Без кількості квиток не продається онлайн.">
        {values.tickets.map((tier, index) => (
          <Row
            key={index}
            title={tier.name.trim() || `Тип ${index + 1}`}
            onRemove={() => removeRow("tickets", index)}
          >
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_7rem_8rem_10rem]">
              <Field label="Назва">
                <input
                  className="field"
                  placeholder="Стандарт"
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
            </div>
            <Field label="Примітка">
              <input
                className="field"
                placeholder="Наприклад: діє до 22:00"
                value={tier.note}
                onChange={(event) => updateRow("tickets", index, { note: event.target.value })}
              />
            </Field>
          </Row>
        ))}
        <button
          type="button"
          className="btn btn-quiet self-start"
          onClick={() =>
            set("tickets", [...values.tickets, { name: "", priceUah: "", status: "soon", note: "", capacity: "" }])
          }
        >
          + Додати квиток
        </button>
        <Field label="Посилання на квитки" hint="Лише https. Якщо квитки продаються в іншому сервісі. Без посилання показується «Скоро».">
          <input type="url" className="field" maxLength={500} placeholder="https://" {...text("ticketUrl")} />
        </Field>
      </Section>

      <details className="card px-4 py-3 sm:px-5">
        <summary className="min-h-9 cursor-pointer text-sm font-semibold">Службове</summary>
        <div className="mt-4 grid gap-5 sm:grid-cols-2">
          <Field label="Адреса сторінки" hint={`Для нових подій складається з назви. Малі латинські літери, цифри, дефіси.`}>
            <input
              className="field"
              maxLength={80}
              value={values.slug}
              onChange={(event) => {
                setSlugTouched(true);
                set("slug", event.target.value);
              }}
            />
          </Field>
          <Field label="Номер у списку" hint="Унікальний, на сайті не показується.">
            <input className="field" inputMode="numeric" {...text("routeNumber")} />
          </Field>
        </div>
      </details>

      {errors.length > 0 && (
        <ul role="alert" className="flex list-disc flex-col gap-1 rounded-lg border border-line bg-surface p-4 pl-8 text-sm">
          {errors.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      )}

      <div className="sticky bottom-3 z-10 flex flex-wrap gap-3 rounded-2xl border border-line bg-bg/95 p-3 shadow-lg">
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
