export type TicketStatus = "available" | "low" | "soldOut" | "soon";

export type TicketTier = {
  name: string;
  priceUah: number;
  status: TicketStatus;
  note?: string;
};

export type LineupSlot = { time: string; artist: string; style: string };

/** Colour of the event across the site; the values live in globals.css. */
export type EventTone = "cobalt" | "ember" | "lime" | "pink";

export type PartyEvent = {
  slug: string;
  tone: EventTone;
  routeNumber: number;
  title: string;
  summary: string;
  genres: string[];
  /** ISO 8601 with UTC offset. */
  startsAt: string;
  endsAt: string;
  venue: { name: string; address: string };
  minAge: number;
  dressCode: string;
  shelter: string;
  lineup: LineupSlot[];
  tickets: TicketTier[];
  /** External ticket service until own checkout exists. */
  ticketUrl: string | null;
};

const DEMO_VENUE = { name: "Локація-приклад", address: "Львів, адресу буде додано" };
const DEMO_SHELTER = "Приклад: найближче укриття та відстань до нього.";

/** Demo data. Replace with API calls once the backend exists. */
export const EVENTS: PartyEvent[] = [
  {
    slug: "route-4-winter-heat",
    tone: "ember",
    routeNumber: 4,
    title: "Зимова спека",
    summary: "Хаус і диско посеред січня. Приходьте легко вдягненими під куртку.",
    genres: ["house", "disco"],
    startsAt: "2027-01-23T20:00:00+02:00",
    endsAt: "2027-01-24T04:00:00+02:00",
    venue: DEMO_VENUE,
    minAge: 18,
    dressCode: "Яскраве. Чим тепліші кольори, тим краще.",
    shelter: DEMO_SHELTER,
    lineup: [
      { time: "20:00", artist: "DJ Приклад 1", style: "disco" },
      { time: "23:00", artist: "DJ Приклад 2", style: "house" },
    ],
    tickets: [{ name: "Перша хвиля", priceUah: 350, status: "soon" }],
    ticketUrl: null,
  },
  {
    slug: "route-2-night-depot",
    tone: "cobalt",
    routeNumber: 2,
    title: "Нічне депо",
    summary: "Техно в індустріальному просторі. Один танцпол, світло і звук без зайвого.",
    genres: ["techno"],
    startsAt: "2026-12-12T19:00:00+02:00",
    endsAt: "2026-12-13T03:00:00+02:00",
    venue: DEMO_VENUE,
    minAge: 18,
    dressCode: "Зручне взуття та темний одяг. Фейс-контроль на вході.",
    shelter: DEMO_SHELTER,
    lineup: [
      { time: "19:00", artist: "DJ Приклад 3", style: "warm-up" },
      { time: "21:30", artist: "DJ Приклад 4", style: "techno" },
      { time: "00:30", artist: "DJ Приклад 5", style: "hard techno" },
    ],
    tickets: [
      { name: "Рання пташка", priceUah: 250, status: "soldOut" },
      { name: "Стандарт", priceUah: 350, status: "low" },
      { name: "На вході", priceUah: 450, status: "soon", note: "Якщо залишаться місця" },
    ],
    ticketUrl: null,
  },
  {
    slug: "route-3-new-year",
    tone: "pink",
    routeNumber: 3,
    title: "Остання зупинка року",
    summary: "Новорічна ніч з трьома сетами та сніданком для тих, хто дотанцює.",
    genres: ["house", "techno"],
    startsAt: "2026-12-31T21:00:00+02:00",
    endsAt: "2027-01-01T06:00:00+02:00",
    venue: DEMO_VENUE,
    minAge: 18,
    dressCode: "Святкове на ваш смак.",
    shelter: DEMO_SHELTER,
    lineup: [
      { time: "21:00", artist: "DJ Приклад 2", style: "house" },
      { time: "00:15", artist: "DJ Приклад 4", style: "techno" },
      { time: "03:00", artist: "DJ Приклад 1", style: "disco" },
    ],
    tickets: [
      { name: "Стандарт", priceUah: 600, status: "available" },
      { name: "Столик на 4", priceUah: 4000, status: "available" },
    ],
    ticketUrl: null,
  },
  {
    slug: "route-1-opening",
    tone: "lime",
    routeNumber: 1,
    title: "Відкриття маршруту",
    summary: "Перша вечірка сезону.",
    genres: ["house"],
    startsAt: "2026-10-31T19:00:00+02:00",
    endsAt: "2026-11-01T02:00:00+02:00",
    venue: DEMO_VENUE,
    minAge: 18,
    dressCode: "Вільний.",
    shelter: DEMO_SHELTER,
    lineup: [{ time: "19:00", artist: "DJ Приклад 1", style: "house" }],
    tickets: [{ name: "Стандарт", priceUah: 300, status: "soldOut" }],
    ticketUrl: null,
  },
];

export function findEvent(slug: string): PartyEvent | undefined {
  return EVENTS.find((event) => event.slug === slug);
}
