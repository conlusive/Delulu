import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { csvCell, filterEvents, formatUah, orderKind, ordersToCsv, refundNote, soldLabel } from "./admin-logic.ts";
import type { AdminEventSummary, AdminOrder } from "./admin-types.ts";

const NOW = new Date("2027-02-20T12:00:00Z");

function event(overrides: Partial<AdminEventSummary>): AdminEventSummary {
  return {
    id: 1,
    slug: "a",
    title: "Вайлд вест",
    tone: "ember",
    routeNumber: 1,
    status: "published",
    startsAt: "2027-03-01T18:00:00Z",
    endsAt: "2027-03-02T02:00:00Z",
    venueName: "Клуб",
    sold: 0,
    capacity: null,
    checkedIn: 0,
    revenueUah: 0,
    refundNeeded: 0,
    ...overrides,
  };
}

describe("filterEvents", () => {
  const soon = event({ id: 1, title: "Скоро", startsAt: "2027-03-01T18:00:00Z" });
  const later = event({ id: 2, title: "Пізніше", startsAt: "2027-04-01T18:00:00Z", endsAt: "2027-04-02T02:00:00Z" });
  const old = event({ id: 3, title: "Було", startsAt: "2027-01-01T18:00:00Z", endsAt: "2027-01-02T02:00:00Z" });
  const draft = event({ id: 4, title: "Чернетка", status: "draft", startsAt: "2027-03-10T18:00:00Z", endsAt: "2027-03-11T02:00:00Z" });
  const cancelled = event({ id: 5, title: "Скасована", status: "cancelled", startsAt: "2027-03-20T18:00:00Z", endsAt: "2027-03-21T02:00:00Z" });
  const all = [later, old, draft, soon, cancelled];

  it("lists upcoming events soonest first and leaves out cancelled ones", () => {
    assert.deepEqual(filterEvents(all, "upcoming", "", NOW).map((e) => e.id), [1, 4, 2]);
  });

  it("keeps a party that has started but not ended in upcoming", () => {
    const running = event({ id: 9, startsAt: "2027-02-20T08:00:00Z", endsAt: "2027-02-20T20:00:00Z" });
    assert.deepEqual(filterEvents([running], "upcoming", "", NOW).map((e) => e.id), [9]);
  });

  it("lists past, draft and all with the newest first", () => {
    assert.deepEqual(filterEvents(all, "past", "", NOW).map((e) => e.id), [3]);
    assert.deepEqual(filterEvents(all, "draft", "", NOW).map((e) => e.id), [4]);
    assert.deepEqual(filterEvents(all, "all", "", NOW).map((e) => e.id), [2, 5, 4, 1, 3]);
  });

  it("searches the title and the venue without case", () => {
    assert.deepEqual(filterEvents(all, "all", "  СКОРО ", NOW).map((e) => e.id), [1]);
    assert.deepEqual(filterEvents(all, "all", "клуб", NOW).length, 5);
    assert.deepEqual(filterEvents(all, "all", "немає", NOW), []);
  });
});

describe("labels", () => {
  it("groups the digits of an amount", () => {
    assert.equal(formatUah(0), "0 ₴");
    assert.equal(formatUah(999), "999 ₴");
    assert.equal(formatUah(12500), "12 500 ₴");
    assert.equal(formatUah(1234567), "1 234 567 ₴");
  });

  it("shows sold against the capacity only when there is one", () => {
    assert.equal(soldLabel({ sold: 12, capacity: 80 }), "12 / 80");
    assert.equal(soldLabel({ sold: 12, capacity: null }), "12");
  });
});

describe("csv", () => {
  it("makes cells that look like formulas plain text", () => {
    assert.equal(csvCell("=1+1"), "'=1+1");
    assert.equal(csvCell("+380"), "'+380");
    assert.equal(csvCell("-5"), "'-5");
    assert.equal(csvCell("@sum"), "'@sum");
    assert.equal(csvCell("guest@example.com"), "guest@example.com");
  });

  it("quotes commas, quotes and line breaks", () => {
    assert.equal(csvCell('a, "b"'), '"a, ""b"""');
    assert.equal(csvCell("a\nb"), '"a\nb"');
  });

  it("warns in the file when the list was cut", () => {
    assert.match(ordersToCsv([], true), /УВАГА/);
    assert.doesNotMatch(ordersToCsv([], false), /УВАГА/);
  });

  it("writes a header and one row per order, with a BOM", () => {
    const order: AdminOrder = {
      id: 7,
      eventId: 1,
      eventTitle: "Вайлд вест",
      reference: "abc123",
      email: "=evil@example.com",
      tierName: "Стандарт",
      quantity: 2,
      amountUah: 600,
      status: "paid",
      providerStatus: "Approved",
      createdAt: "2027-02-01T10:00:00Z",
      paidAt: "2027-02-01T10:01:00Z",
      refundedAt: null,
      refundRequestedAt: null,
    };
    const lines = ordersToCsv([order]).trimEnd().split("\r\n");
    assert.equal(lines.length, 2);
    assert.ok(lines[0].startsWith("﻿Номер,"));
    assert.ok(lines[1].includes("'=evil@example.com"));
    assert.ok(lines[1].includes(",Оплачено,"));
  });
});

describe("refundNote", () => {
  const base = {
    id: 1, eventId: 1, eventTitle: "E", reference: "r", email: "a@b.co", tierName: "T",
    quantity: 1, amountUah: 100, providerStatus: null, createdAt: "2027-02-01T10:00:00Z",
    paidAt: null, refundedAt: null, refundRequestedAt: null,
  };

  it("says what to do for each reason an order waits for a refund", () => {
    assert.match(refundNote({ ...base, status: "refund_needed" }) ?? "", /не видано/);
    assert.match(
      refundNote({ ...base, status: "paid", refundRequestedAt: "2027-02-02T10:00:00Z" }) ?? "",
      /просить/,
    );
  });

  it("stays quiet when nothing is owed", () => {
    assert.equal(refundNote({ ...base, status: "paid" }), null);
    assert.equal(refundNote({ ...base, status: "refunded", refundRequestedAt: "2027-02-02T10:00:00Z" }), null);
  });
});

describe("status colours", () => {
  const base = {
    id: 1, eventId: 1, eventTitle: "E", reference: "r", email: "a@b.co", tierName: "T",
    quantity: 1, amountUah: 100, providerStatus: null, createdAt: "2027-02-01T10:00:00Z",
    paidAt: null, refundedAt: null, refundRequestedAt: null,
  };

  it("colours an order by its status", () => {
    assert.equal(orderKind({ ...base, status: "paid" }), "ok");
    assert.equal(orderKind({ ...base, status: "pending" }), "warn");
    assert.equal(orderKind({ ...base, status: "refunded" }), "info");
  });

  it("makes an order that needs a refund red even though it is paid", () => {
    assert.equal(orderKind({ ...base, status: "paid", refundRequestedAt: "2027-02-02T10:00:00Z" }), "bad");
  });
});
