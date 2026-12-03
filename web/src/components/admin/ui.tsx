import type { ReactNode } from "react";
import type { Kind } from "@/lib/admin-logic";

const KIND_CLASS: Record<Kind, string> = {
  ok: "bg-ok/15 text-ok",
  warn: "bg-warn/15 text-warn",
  bad: "bg-bad/15 text-bad",
  info: "bg-info/15 text-info",
  muted: "bg-fg/10 text-muted",
};

/** A coloured status label. The text always says the status: colour alone is not enough. */
export function StatusBadge({ kind, children }: { kind: Kind; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold ${KIND_CLASS[kind]}`}
    >
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {children}
    </span>
  );
}

/** The header every admin page starts with: title on the left, the one main action on the right. */
export function PageHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl sm:text-3xl">{title}</h1>
        {description && <p className="text-sm text-muted">{description}</p>}
      </div>
      {action}
    </header>
  );
}

const STAT_CLASS: Record<Kind, string> = {
  ok: "bg-ok/15 text-ok",
  warn: "bg-warn/15 text-warn",
  bad: "bg-bad/15 text-bad",
  info: "bg-info/15 text-info",
  muted: "bg-brand/15 text-brand",
};

/** A number card: a coloured icon square tells the kind of figure at a glance. */
export function StatCard({
  label,
  value,
  hint,
  kind,
  icon,
}: {
  label: string;
  value: string | number;
  hint?: string;
  kind: Kind;
  icon: ReactNode;
}) {
  return (
    <div className="card flex items-start gap-3 p-3.5">
      <span aria-hidden className={`grid size-8 shrink-0 place-items-center rounded-lg ${STAT_CLASS[kind]}`}>
        {icon}
      </span>
      <div className="flex min-w-0 flex-col">
        <dt className="text-sm text-muted">{label}</dt>
        <dd className="text-xl font-bold tabular-nums">{value}</dd>
        {hint && <p className="text-xs text-muted">{hint}</p>}
      </div>
    </div>
  );
}

/** Small stroke icons for the menu and the cards: one path each, drawn with the current colour. */
const PATHS = {
  home: "M3 11.5 12 4l9 7.5M5.5 10v9h13v-9",
  calendar: "M4 7h16v13H4zM4 11h16M8 3v4M16 3v4",
  receipt: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6",
  pin: "M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  ticket: "M3 9V6h18v3a2.5 2.5 0 0 0 0 5v4H3v-4a2.5 2.5 0 0 0 0-5zM14 6v12",
  money: "M3 7h18v10H3zM12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  undo: "M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3",
  door: "M6 21V4h9v17M15 8h3v13M10.5 12.5v.01M3 21h18",
  external: "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6",
  logout: "M10 4H4v16h6M16 8l4 4-4 4M20 12H9",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, className = "size-5" }: { name: IconName; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={className}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
