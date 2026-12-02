import { SITE } from "@/lib/site";

/** The brand written as a chunky pink word; the name stays real text. */
export function Logo({ className = "" }: { className?: string }) {
  const word = SITE.name.charAt(0) + SITE.name.slice(1).toLowerCase();
  return <span className={`logo ${className}`}>{word}</span>;
}
