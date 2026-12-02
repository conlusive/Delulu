/** Brand settings: the name is the organizer's brand, change it here only. */
export const SITE = {
  name: "DELULU",
  city: "Львів",
  // Needed both at build time and at runtime: pages are regenerated on the server.
  url: (process.env.SITE_URL || "http://localhost:3000").replace(/\/+$/, ""),
  // Search engines may index the site only when SITE_INDEXABLE=1 (set it once the real dates and
  // venue are published, so a half-filled page never lands in search results).
  indexable: process.env.SITE_INDEXABLE === "1",
  // Shown in "Про нас"; edit the text here.
  about: [
    "DELULU — вечірки у Львові: музика, атмосфера й люди, заради яких хочеться вийти з дому.",
    "Квитки продаються онлайн і лежать у вашому акаунті, а безпека гостей, зокрема під час повітряної тривоги, для нас на першому місці.",
  ],
  // Links stay null until real accounts exist; the UI hides them.
  telegramUrl: null as string | null,
  instagramUrl: null as string | null,
  // Organizer details for the legal pages. A line with a null value is left out of the text.
  legal: {
    organizer: null as string | null,
    taxId: null as string | null,
    address: null as string | null,
    email: null as string | null,
  },
};

/** The social links that are set, in display order. */
export function socialLinks(): { label: string; href: string }[] {
  return [
    { label: "Instagram", href: SITE.instagramUrl },
    { label: "Telegram", href: SITE.telegramUrl },
  ].filter((link): link is { label: string; href: string } => link.href !== null);
}
