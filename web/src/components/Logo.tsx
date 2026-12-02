import { SITE } from "@/lib/site";

/** The brand name as text in the logo face, so it reads and scales like any other text. */
export function Logo({ className = "" }: { className?: string }) {
  return <span className={`logo ${className}`}>{SITE.name}</span>;
}
