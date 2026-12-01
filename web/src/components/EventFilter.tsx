"use client";

import { useState, type ReactNode } from "react";

type Item = { key: string; genres: string[]; month: string; node: ReactNode };

/** Cards are rendered on the server; this only chooses which ones to show. */
export function EventFilter({ items }: { items: Item[] }) {
  const [selected, setGenre] = useState<string | null>(null);
  const genres = [...new Set(items.flatMap((item) => item.genres))].sort();
  // The chosen genre can disappear when the schedule is refreshed.
  const genre = selected !== null && genres.includes(selected) ? selected : null;
  const visible = items.filter((item) => genre === null || item.genres.includes(genre));
  const months = [...new Set(visible.map((item) => item.month))];

  return (
    <div className="flex flex-col gap-10">
      <div role="group" aria-label="Жанр" className="flex flex-wrap gap-2">
        {[null, ...genres].map((value) => (
          <button
            key={value ?? "all"}
            type="button"
            aria-pressed={genre === value}
            onClick={() => setGenre(value)}
            className="min-h-11 cursor-pointer rounded-full border border-line px-5 text-sm font-semibold transition-colors duration-150 hover:bg-surface aria-pressed:border-fg aria-pressed:bg-fg aria-pressed:text-bg"
          >
            {value ?? "Усі жанри"}
          </button>
        ))}
      </div>
      {months.map((month) => (
        <section key={month} className="flex flex-col gap-5">
          <h2 className="text-lg capitalize text-muted">{month}</h2>
          <ul className="grid grid-cols-1 gap-x-5 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
            {visible
              .filter((item) => item.month === month)
              .map((item) => (
                <li key={item.key} className="reveal">{item.node}</li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
