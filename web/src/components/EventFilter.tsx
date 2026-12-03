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
    <div className="flex flex-col gap-8 sm:gap-10">
      <div
        role="group"
        aria-label="Жанр"
        className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0"
      >
        {[null, ...genres].map((value) => (
          <button
            key={value ?? "all"}
            type="button"
            aria-pressed={genre === value}
            onClick={() => setGenre(value)}
            className="min-h-11 shrink-0 cursor-pointer rounded-xl border border-line px-5 text-sm font-semibold transition-colors duration-150 hover:bg-surface aria-pressed:border-fg aria-pressed:bg-fg aria-pressed:text-bg"
          >
            {value ?? "Усі жанри"}
          </button>
        ))}
      </div>
      {months.map((month) => (
        <section key={month} className="flex flex-col gap-5">
          <h2 className="text-lg capitalize text-muted">{month}</h2>
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-x-5 sm:gap-y-10 lg:grid-cols-3">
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
