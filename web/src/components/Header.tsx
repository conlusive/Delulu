import Link from "next/link";
import { HeaderGlass } from "@/components/HeaderGlass";
import { Logo } from "@/components/Logo";
import { NAV_LINKS } from "@/lib/nav";
import { SITE } from "@/lib/site";

export function Header() {
  return (
    <header className="sticky top-0 z-30">
      <HeaderGlass />
      <div className="shell flex items-center justify-between gap-3 py-2">
        <Link href="/" aria-label={`${SITE.name}: на головну`} className="flex min-h-11 items-center">
          <Logo />
        </Link>
        <nav aria-label="Головне меню" className="flex items-center gap-1 text-sm font-medium">
          {NAV_LINKS.filter((link) => link.inHeader).map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="flex min-h-11 items-center rounded-full bg-fg px-4 font-semibold text-bg hover:opacity-85"
            >
              {link.label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
