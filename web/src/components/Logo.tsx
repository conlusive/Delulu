import { SITE } from "@/lib/site";

/** A sheriff's badge: a ring with a five-point star. The Wild West night, drawn once. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={className} fill="currentColor">
      <path fillRule="evenodd" d="M16 1a15 15 0 1 0 0 30a15 15 0 1 0 0 -30Z M16 3.4000000000000004a12.6 12.6 0 1 1 0 25.2a12.6 12.6 0 1 1 0 -25.2Z M16.00 7.40 L18.29 13.44 L24.75 13.76 L19.71 17.81 L21.41 24.04 L16.00 20.50 L10.59 24.04 L12.29 17.81 L7.25 13.76 L13.71 13.44Z" />
    </svg>
  );
}

/** The star next to the brand name; the name stays real text, so it reads and scales as text. */
export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <LogoMark className="size-8 text-[var(--color-accent)]" />
      <span className="wide text-xl font-extrabold uppercase tracking-[0.12em]">{SITE.name}</span>
    </span>
  );
}
