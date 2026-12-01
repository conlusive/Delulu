"use client";

import { useState, type ReactNode } from "react";

type Item = { key: string; genres: string[]; node: ReactNode };

/** Cards are rendered on the server; this only chooses which ones to show. */
export function EventFilter({ items }: { items: Item[] }) {
  const [selected, setGenre] = useState<string | null>(null);
  const genres = [...new Set(items.flatMap((item) => item.genres))].sort();
  // The chosen genre can disappear when the schedule is refreshed.
  const genre = selected !== null && genres.includes(selected) ? selected : null;
  const visible = items.filter((item) => genre === null || item.genres.includes(genre));

  return (
    <div className="flex flex-col gap-6">
      <div role="group" aria-label="Жанр" className="flex flex-wrap gap-2">
        {[null, ...genres].map((value) => (
          <button
            key={value ?? "all"}
            type="button"
            aria-pressed={genre === value}
            onClick={() => setGenre(value)}
            className="cursor-pointer rounded-full border-2 border-line px-4 py-1.5 text-sm font-medium aria-pressed:border-signal aria-pressed:bg-signal aria-pressed:text-ink"
          >
            {value ?? "усі"}
          </button>
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {visible.map((item) => (
          <div key={item.key} className="grid">
            {item.node}
          </div>
        ))}
      </div>
    </div>
  );
}
