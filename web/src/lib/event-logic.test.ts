import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildIcs,
  dateParts,
  formatDayMonth,
  formatDuration,
  formatMonth,
  formatTime,
  minPrice,
  nightPlan,
  pastEvents,
  priceLabel,
  saleState,
  startsInLabel,
  tierStatus,
  upcomingEvents,
} from "./event-logic.ts";
import { EVENTS } from "./event-fixtures.ts";
import type { PartyEvent, TicketStatus } from "./events.ts";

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

  it("keeps a tier open when it is sold online", () => {
    const online = event({ ticketUrl: null, tickets: [{ ...tier("available", 300), purchasable: true }] });
    assert.equal(tierStatus(online, online.tickets[0]), "available");
    assert.equal(saleState(online, before), "onSale");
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

  it("splits a date for the date tile", () => {
    assert.deepEqual(dateParts("2026-12-31T22:30:00Z"), { day: "1", month: "січ", weekday: "пт" });
  });

  it("names the month in Kyiv time zone", () => {
    assert.equal(formatMonth("2026-12-31T22:30:00Z"), "Січень 2027");
  });

  it("writes a duration", () => {
    assert.equal(formatDuration(150), "2 год 30 хв");
    assert.equal(formatDuration(180), "3 год");
    assert.equal(formatDuration(45), "45 хв");
  });
});

describe("startsInLabel", () => {
  const party = event();

  it("counts calendar days in Kyiv, not 24 hour periods", () => {
    assert.equal(startsInLabel(party, new Date("2026-12-30T12:00:00+02:00")), "Через 11 днів");
    assert.equal(startsInLabel(party, new Date("2027-01-09T23:59:00+02:00")), "Завтра");
    assert.equal(startsInLabel(party, new Date("2027-01-10T00:01:00+02:00")), "Сьогодні");
  });

  it("tells when the party is running or over", () => {
    assert.equal(startsInLabel(party, new Date(party.startsAt)), "Зараз триває");
    assert.equal(startsInLabel(party, new Date("2027-01-11T01:00:00+02:00")), "Зараз триває");
    assert.equal(startsInLabel(party, new Date(party.endsAt)), "Відбулась");
  });
});

describe("nightPlan", () => {
  const slot = (time: string) => ({ time, artist: time, style: "house" });
  const night = (...times: string[]) =>
    nightPlan(
      event({
        startsAt: "2027-01-10T19:00:00+02:00",
        endsAt: "2027-01-11T03:00:00+02:00",
        lineup: times.map(slot),
      }),
    );

  it("ends each set where the next one starts, across midnight", () => {
    const plan = night("19:00", "21:30", "00:30");
    assert.equal(plan.totalMinutes, 480);
    assert.deepEqual(
      plan.sets.map((set) => [set.from, set.to, set.offset, set.minutes]),
      [
        ["19:00", "21:30", 0, 150],
        ["21:30", "00:30", 150, 180],
        ["00:30", "03:00", 330, 150],
      ],
    );
  });

  it("orders sets by the night, not by the clock", () => {
    assert.deepEqual(night("00:30", "19:00").sets.map((set) => set.from), ["19:00", "00:30"]);
  });

  it("keeps the gap before the first set", () => {
    assert.equal(night("20:00").sets[0].offset, 60);
    assert.equal(night("20:00").sets[0].minutes, 420);
  });

  it("leaves out sets that start outside the party hours", () => {
    assert.deepEqual(night("19:00", "05:00").sets.map((set) => set.from), ["19:00"]);
    assert.deepEqual(night("03:00").sets, []);
  });

  it("handles an empty lineup", () => {
    assert.deepEqual(night().sets, []);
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

describe("formatDayMonth", () => {
  it("gives the day and the month in Kyiv time, without the weekday", () => {
    assert.equal(formatDayMonth("2027-02-20T18:00:00Z"), "20 лютого");
    // 23:30 UTC is already the next day in Kyiv.
    assert.equal(formatDayMonth("2027-02-20T23:30:00Z"), "21 лютого");
  });
});
