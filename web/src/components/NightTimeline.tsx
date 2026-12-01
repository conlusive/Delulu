import { formatDuration, formatTime, nightPlan } from "@/lib/event-logic";
import type { PartyEvent } from "@/lib/events";

const EMPTY = "Лайнап скоро оголосимо.";

/** The whole night at a glance: on wide screens each set is as long as it plays. */
export function NightStrip({ event }: { event: PartyEvent }) {
  const { sets } = nightPlan(event);
  if (sets.length === 0) return <p className="text-muted">{EMPTY}</p>;
  const doorsGap = sets[0].offset;

  return (
    <div className="flex flex-col gap-2">
      <ol aria-label="Лайнап" className="flex flex-col gap-3 sm:flex-row sm:gap-1">
        {doorsGap > 0 && <li aria-hidden className="hidden basis-0 sm:block" style={{ flexGrow: doorsGap }} />}
        {sets.map((set, index) => (
          <li
            key={index}
            className="flex min-w-0 gap-3 sm:min-w-24 sm:basis-0 sm:flex-col sm:gap-2"
            style={{ flexGrow: set.minutes }}
          >
            <span aria-hidden className="w-1.5 shrink-0 rounded-full bg-accent sm:h-1.5 sm:w-full" />
            <span className="flex min-w-0 flex-col">
              <span className="text-sm tabular-nums text-muted">{set.from}</span>
              <span className="font-semibold">{set.artist}</span>
              <span className="text-sm text-muted">{set.style}</span>
            </span>
          </li>
        ))}
      </ol>
      <p className="text-sm tabular-nums text-muted sm:text-right">Фініш о {formatTime(event.endsAt)}</p>
    </div>
  );
}

/** Set by set, with a bar showing where each one falls within the night. */
export function NightSchedule({ event }: { event: PartyEvent }) {
  const { sets, totalMinutes } = nightPlan(event);
  if (sets.length === 0) return <p className="text-muted">{EMPTY}</p>;

  return (
    <ol className="divide-y divide-line border-y border-line">
      {sets.map((set, index) => (
        <li key={index} className="grid gap-x-6 gap-y-2 py-4 sm:grid-cols-[8.5rem_1fr]">
          <p className="font-semibold tabular-nums">
            {set.from}–{set.to}
          </p>
          <div className="flex flex-col gap-2">
            <p>
              <span className="font-semibold">{set.artist}</span>
              <span className="block text-sm text-muted">
                {[set.style, formatDuration(set.minutes)].filter(Boolean).join(", ")}
              </span>
            </p>
            <div aria-hidden className="relative h-2 overflow-hidden rounded-full bg-surface">
              <span
                data-tone={event.tone}
                className="absolute inset-y-0 rounded-full"
                style={{
                  left: `${(set.offset / totalMinutes) * 100}%`,
                  width: `${(set.minutes / totalMinutes) * 100}%`,
                }}
              />
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}
