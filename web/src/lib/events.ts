export type TicketStatus = "available" | "low" | "soldOut" | "soon";

export type TicketTier = {
  name: string;
  priceUah: number;
  status: TicketStatus;
  note?: string | null;
  /** The own checkout can sell this tier now (payments are on, the tier has a price and a limit). */
  purchasable?: boolean;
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
