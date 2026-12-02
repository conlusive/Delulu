import Link from "next/link";
import { Logo } from "@/components/Logo";
import { LEGAL_DOCS } from "@/lib/legal";
import { NAV_LINKS } from "@/lib/nav";
import { SITE, socialLinks } from "@/lib/site";

const LINK = "min-h-9 content-center underline-offset-4 hover:underline";

function Column({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold uppercase tracking-wider text-muted">{title}</h2>
      <ul className="flex flex-col text-sm font-medium">{children}</ul>
    </div>
  );
}

export function Footer() {
  const socials = socialLinks();
  const email = SITE.legal.email;
  const hasContacts = socials.length > 0 || email;

  return (
    <footer data-accent="cobalt" className="relative isolate mt-24">
      <div aria-hidden className="ambient-mid" />
      <div className="shell grid gap-10 py-12 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div className="flex max-w-sm flex-col gap-3 sm:col-span-2 lg:col-span-1">
          <Logo />
          <p className="text-sm text-muted">{SITE.about[0]}</p>
        </div>

        <Column title="Сайт">
          {NAV_LINKS.map((link) => (
            <li key={link.href}>
              <Link href={link.href} className={LINK}>
                {link.label}
              </Link>
            </li>
          ))}
        </Column>

        <Column title="Документи">
          {LEGAL_DOCS.map((doc) => (
            <li key={doc.slug}>
              <Link href={`/legal/${doc.slug}`} className={LINK}>
                {doc.title}
              </Link>
            </li>
          ))}
        </Column>

        {hasContacts && (
          <Column title="Контакти">
            {email && (
              <li>
                <a href={`mailto:${email}`} className={LINK}>
                  {email}
                </a>
              </li>
            )}
            {socials.map((link) => (
              <li key={link.label}>
                <a href={link.href} rel="noopener noreferrer" target="_blank" className={LINK}>
                  {link.label}
                </a>
              </li>
            ))}
          </Column>
        )}
      </div>
      <div className="shell pb-8 text-sm text-muted">© {SITE.legal.organizer ?? SITE.name}</div>
    </footer>
  );
}
