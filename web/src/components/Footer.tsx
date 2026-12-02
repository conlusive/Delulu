import Link from "next/link";
import { Logo } from "@/components/Logo";
import { LEGAL_DOCS } from "@/lib/legal";
import { NAV_LINKS } from "@/lib/nav";
import { SITE, socialLinks } from "@/lib/site";

const LINK = "min-h-9 content-center underline-offset-4 hover:underline";

function Column({
  title,
  className = "",
  children,
}: {
  title: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`flex min-w-0 flex-col gap-3 ${className}`}>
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
    <footer data-accent="cobalt" className="relative isolate mt-16 sm:mt-24">
      <div aria-hidden className="ambient-mid" />
      <div className="shell grid grid-cols-2 gap-x-6 gap-y-10 py-10 sm:py-12 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div className="col-span-2 flex max-w-sm flex-col gap-3 lg:col-span-1">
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
          <Column title="Контакти" className="col-span-2 sm:col-span-1">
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
      <div className="shell pb-[max(2rem,env(safe-area-inset-bottom))] text-sm text-muted">© {SITE.legal.organizer ?? SITE.name}</div>
    </footer>
  );
}
