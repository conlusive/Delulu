import Link from "next/link";
import { NAV_LINKS } from "@/lib/nav";
import { SITE } from "@/lib/site";

export function Header() {
  return (
    <header>
      <div className="shell flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3">
        <Link href="/" className="flex min-h-11 items-baseline gap-2 self-center">
          <span className="wide self-center text-xl font-extrabold">{SITE.name}</span>
          <span className="hidden self-center text-sm text-muted sm:inline">вечірки у Львові</span>
        </Link>
        <nav aria-label="Головне меню" className="-mr-3 flex text-sm font-medium">
          {NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="flex min-h-11 items-center rounded-full px-3 hover:bg-surface"
            >
              {link.label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
