"use client";

import { useEffect, useState } from "react";
import { countdownParts } from "@/lib/event-logic";

/** Renders dashes on the server; the real time appears after hydration. */
export function Countdown({ target }: { target: string }) {
  const [msLeft, setMsLeft] = useState<number | null>(null);

  useEffect(() => {
    const tick = () => setMsLeft(Date.parse(target) - Date.now());
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [target]);

  if (msLeft !== null && msLeft <= 0) {
    return <p className="font-display text-3xl font-black uppercase text-signal">Вже в дорозі</p>;
  }

  const parts = msLeft === null ? null : countdownParts(msLeft);
  const cells = [
    ["днів", parts?.days],
    ["годин", parts?.hours],
    ["хвилин", parts?.minutes],
    ["секунд", parts?.seconds],
  ] as const;

  return (
    <div role="timer" aria-label="До початку" className="flex gap-4 tabular-nums">
      {cells.map(([label, value]) => (
        <div key={label} className="flex min-w-14 flex-col">
          <span className="font-display text-5xl font-black leading-none">
            {value === undefined ? "--" : String(value).padStart(2, "0")}
          </span>
          <span className="text-xs text-mute">{label}</span>
        </div>
      ))}
    </div>
  );
}
