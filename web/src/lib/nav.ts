export type NavLink = {
  href: string;
  label: string;
  /** Shown in the header as its one button; every link is listed in the footer. */
  inHeader?: boolean;
};

export const NAV_LINKS: readonly NavLink[] = [
  { href: "/events", label: "Афіша" },
  { href: "/#faq", label: "Питання" },
  { href: "/account", label: "Мої квитки", inHeader: true },
];
