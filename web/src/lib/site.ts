/** Brand settings: the name is the organizer's brand, change it here only. */
export const SITE = {
  name: "DELULU",
  city: "Львів",
  tagline: "Кожна вечірка стає окремим маршрутом",
  // Needed both at build time and at runtime: pages are regenerated on the server.
  url: (process.env.SITE_URL || "http://localhost:3000").replace(/\/+$/, ""),
  // While events are made up, search engines must not index them.
  isDemo: true,
  // Links stay null until real accounts exist; the UI hides them.
  telegramUrl: null as string | null,
  instagramUrl: null as string | null,
  // Organizer details for the legal pages. Null renders as a visible «заповнити» placeholder.
  legal: {
    organizer: null as string | null,
    taxId: null as string | null,
    address: null as string | null,
    email: null as string | null,
  },
};
