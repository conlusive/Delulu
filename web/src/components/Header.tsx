import Link from "next/link";
import { NAV_LINKS } from "@/lib/nav";
import { SITE } from "@/lib/site";

export function Header() {
  return (
    <header className="header-scrim sticky top-0 z-30">
      <div className="shell flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3">
        <Link href="/" className="flex min-h-11 items-center">
          <span className="display text-lg">{SITE.name}</span>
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
