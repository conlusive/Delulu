import Link from "next/link";
import { Logo } from "@/components/Logo";
import { NAV_LINKS } from "@/lib/nav";
import { SITE } from "@/lib/site";

export function Header() {
  return (
    <header className="sticky top-0 z-30">
      <div
        aria-hidden
        className="header-glass absolute inset-0 -z-10"
        style={{ backdropFilter: "blur(24px) saturate(1.6)", WebkitBackdropFilter: "blur(24px) saturate(1.6)" }}
      />
      <div className="shell flex items-center justify-between gap-3 py-2">
        <Link href="/" aria-label={`${SITE.name}: на головну`} className="flex min-h-11 items-center">
          <Logo />
        </Link>
        <nav aria-label="Головне меню" className="flex items-center gap-1 text-sm font-medium">
          {NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className={`min-h-11 items-center rounded-full px-3.5 ${link.hiddenOnPhone ? "hidden sm:flex" : "flex"} ${
                link.highlight
                  ? "ml-1 bg-fg font-semibold text-bg hover:opacity-85"
                  : "hover:bg-surface"
              }`}
            >
              {link.label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
