export type NavLink = {
  href: string;
  label: string;
  /** Left out of the header on a phone, where space is short; the footer still lists it. */
  hiddenOnPhone?: boolean;
  /** Drawn as the header's one button. */
  highlight?: boolean;
};

export const NAV_LINKS: readonly NavLink[] = [
  { href: "/events", label: "Афіша" },
  { href: "/#faq", label: "Питання", hiddenOnPhone: true },
  { href: "/account", label: "Квитки", highlight: true },
];
