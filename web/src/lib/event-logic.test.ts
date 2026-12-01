import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildIcs,
  countdownParts,
  formatTime,
  minPrice,
  pastEvents,
  priceLabel,
  saleState,
  tierStatus,
  upcomingEvents,
} from "./event-logic.ts";
import { EVENTS, type PartyEvent, type TicketStatus } from "./events.ts";

function event(overrides: Partial<PartyEvent> = {}): PartyEvent {
  return {
    ...EVENTS[0],
    startsAt: "2027-01-10T20:00:00+02:00",
    endsAt: "2027-01-11T02:00:00+02:00",
    ticketUrl: "https://tickets.example.test/x",
    ...overrides,
  };
}
const tier = (status: TicketStatus, priceUah = 100) => ({ name: status, status, priceUah });
const before = new Date("2027-01-01T00:00:00Z");

describe("event lists", () => {
  const early = event({ slug: "early", startsAt: "2027-01-05T20:00:00+02:00", endsAt: "2027-01-06T02:00:00+02:00" });
  const late = event({ slug: "late" });

  it("sorts upcoming events by nearest start", () => {
    assert.deepEqual(upcomingEvents([late, early], before).map((e) => e.slug), ["early", "late"]);
  });

  it("keeps a running event upcoming and moves it to past at its end", () => {
    assert.equal(upcomingEvents([early], new Date("2027-01-05T23:59:59Z")).length, 1);
    assert.equal(upcomingEvents([early], new Date(early.endsAt)).length, 0);
    assert.equal(pastEvents([early], new Date(early.endsAt)).length, 1);
  });

  it("handles an empty list", () => {
    assert.deepEqual(upcomingEvents([], before), []);
  });
});

describe("tickets", () => {
  it("takes the lowest price among tiers on sale", () => {
    const e = event({ tickets: [tier("soldOut", 50), tier("low", 300), tier("available", 400), tier("soon", 10)] });
    assert.equal(minPrice(e), 300);
  });

  it("has no price when nothing is on sale", () => {
    assert.equal(minPrice(event({ tickets: [tier("soldOut")] })), null);
  });

  it("derives the sale state", () => {
    assert.equal(saleState(event({ tickets: [tier("low")] }), before), "onSale");
    assert.equal(saleState(event({ tickets: [tier("soldOut")] }), before), "soldOut");
    assert.equal(saleState(event({ tickets: [tier("soldOut"), tier("soon")] }), before), "soon");
    assert.equal(saleState(event({ tickets: [] }), before), "soon");
    assert.equal(saleState(event({ tickets: [tier("low")] }), new Date("2027-02-01T00:00:00Z")), "past");
  });
});

describe("without a ticket link", () => {
  const party = event({ ticketUrl: null, tickets: [tier("low", 300), tier("soldOut")] });

  it("is not on sale", () => {
    assert.equal(saleState(party, before), "soon");
    assert.equal(priceLabel(party, before), "Скоро у продажу");
  });

  it("shows buyable tiers as coming soon and keeps sold out ones", () => {
    assert.deepEqual(party.tickets.map((item) => tierStatus(party, item)), ["soon", "soldOut"]);
  });

  it("keeps tier statuses when the link exists", () => {
    assert.equal(tierStatus(event(), tier("low")), "low");
  });
});

describe("priceLabel", () => {
  it("shows the lowest price that can be bought", () => {
    const party = event({ tickets: [tier("soldOut", 100), tier("low", 300), tier("available", 450)] });
    assert.equal(priceLabel(party, before), "від 300 ₴");
  });

  it("explains why nothing can be bought", () => {
    assert.equal(priceLabel(event({ tickets: [tier("soldOut")] }), before), "Розпродано");
    assert.equal(priceLabel(event({ tickets: [tier("soon")] }), before), "Скоро у продажу");
    assert.equal(priceLabel(event(), new Date("2027-02-01T00:00:00Z")), "Відбулась");
  });
});

describe("time", () => {
  it("formats time in Kyiv time zone", () => {
    assert.equal(formatTime("2027-01-10T18:00:00Z"), "20:00");
  });

  it("splits a countdown and never goes negative", () => {
    assert.deepEqual(countdownParts(90_061_000), { days: 1, hours: 1, minutes: 1, seconds: 1 });
    assert.deepEqual(countdownParts(-5000), { days: 0, hours: 0, minutes: 0, seconds: 0 });
  });
});

describe("buildIcs", () => {
  const ics = buildIcs(
    event({ title: "A, B; C\\D", summary: "Дуже довгий опис вечірки. ".repeat(10) }),
    "https://example.test/events/x",
  );

  it("writes UTC dates", () => {
    assert.match(ics, /DTSTART:20270110T180000Z\r\n/);
    assert.match(ics, /DTEND:20270111T000000Z\r\n/);
  });

  it("escapes special characters", () => {
    assert.ok(ics.includes("SUMMARY:A\\, B\\; C\\\\D\r\n"));
  });

  it("folds lines to at most 75 bytes", () => {
    for (const line of ics.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75, line);
  });
});
