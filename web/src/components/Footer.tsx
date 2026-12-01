import Link from "next/link";
import { LEGAL_DOCS } from "@/lib/legal";
import { NAV_LINKS } from "@/lib/nav";
import { SITE } from "@/lib/site";

export function Footer() {
  const socials = [
    { label: "Telegram", href: SITE.telegramUrl },
    { label: "Instagram", href: SITE.instagramUrl },
  ].filter((link): link is { label: string; href: string } => link.href !== null);

  return (
    <footer data-accent="cobalt" className="relative isolate mt-24">
      <div aria-hidden className="ambient-mid" />
      <div className="shell flex flex-col gap-6 py-10 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex max-w-md flex-col gap-2">
          <p className="wide text-lg font-extrabold">{SITE.name}</p>
          <p className="text-sm text-muted">
            {SITE.tagline}. {SITE.city}.
          </p>
          {SITE.isDemo && (
            <p className="text-sm text-muted">
              Демо-версія: події, артисти та ціни наведені як приклади.
            </p>
          )}
        </div>
        <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm font-medium">
          {NAV_LINKS.map((link) => (
            <li key={link.href}>
              <Link href={link.href} className="underline-offset-4 hover:underline">
                {link.label}
              </Link>
            </li>
          ))}
          {socials.map((link) => (
            <li key={link.label}>
              <a href={link.href} className="underline-offset-4 hover:underline">
                {link.label}
              </a>
            </li>
          ))}
        </ul>
      </div>
      <div className="shell border-t border-line py-5">
        <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted">
          {LEGAL_DOCS.map((doc) => (
            <li key={doc.slug}>
              <Link href={`/legal/${doc.slug}`} className="underline-offset-4 hover:underline">
                {doc.title}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </footer>
  );
}
