import type { PartyEvent } from "./events.ts";

/** Schema.org data for search results. "<" is escaped so content cannot close the script tag. */
export function eventJsonLd(event: PartyEvent, url: string): string {
  return JSON.stringify({
    "@context": "https://schema.org",
    "@type": "MusicEvent",
    name: event.title,
    description: event.summary,
    startDate: event.startsAt,
    endDate: event.endsAt,
    url,
    location: { "@type": "Place", name: event.venue.name, address: event.venue.address },
    performer: event.lineup.map((slot) => ({ "@type": "MusicGroup", name: slot.artist })),
  }).replace(/</g, "\\u003c");
}
