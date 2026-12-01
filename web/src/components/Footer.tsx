import { SITE } from "@/lib/site";

export function Footer() {
  const links = [
    { label: "Telegram", href: SITE.telegramUrl },
    { label: "Instagram", href: SITE.instagramUrl },
  ].filter((link): link is { label: string; href: string } => link.href !== null);

  return (
    <footer className="mt-20 border-t border-line">
      <div className="shell flex flex-col gap-2 py-8 text-sm text-mute">
        <p>
          {SITE.name}, {SITE.city}.
          {SITE.isDemo && " Демо-версія: події, артисти та ціни наведені як приклади."}
        </p>
        {links.length > 0 && (
          <p className="flex gap-4">
            {links.map((link) => (
              <a key={link.label} href={link.href} className="text-paper hover:text-signal">
                {link.label}
              </a>
            ))}
          </p>
        )}
      </div>
    </footer>
  );
}
