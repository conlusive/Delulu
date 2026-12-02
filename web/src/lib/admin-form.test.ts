import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  emptyFormValues,
  isoToKyivLocal,
  kyivLocalToIso,
  slugify,
  toFormValues,
  validateEventForm,
  type EventFormValues,
} from "./admin-form.ts";

function valid(overrides: Partial<EventFormValues> = {}): EventFormValues {
  return {
    ...emptyFormValues(),
    slug: "route-5-night",
    title: "Ніч",
    summary: "Опис",
    routeNumber: "5",
    genres: "house, techno ,",
    startsAt: "2027-01-10T20:00",
    endsAt: "2027-01-11T04:00",
    venueId: "1",
    ...overrides,
  };
}

describe("Kyiv time conversion", () => {
  it("uses the winter and summer offsets", () => {
    assert.equal(kyivLocalToIso("2027-01-10T20:00"), "2027-01-10T18:00:00.000Z");
    assert.equal(kyivLocalToIso("2027-07-10T20:00"), "2027-07-10T17:00:00.000Z");
  });

  it("round-trips through the wall clock, also next to a clock change", () => {
    for (const local of ["2027-01-10T20:00", "2027-07-10T01:30", "2027-03-27T23:30", "2027-03-28T12:00"]) {
      const iso = kyivLocalToIso(local);
      assert.ok(iso);
      assert.equal(isoToKyivLocal(iso), local);
    }
  });

  it("takes the earlier instant for the repeated autumn hour and rejects the skipped spring hour", () => {
    assert.equal(kyivLocalToIso("2026-10-25T03:30"), "2026-10-25T00:30:00.000Z");
    assert.equal(kyivLocalToIso("2027-03-28T03:30"), null);
    assert.equal(kyivLocalToIso("2027-03-28T04:00"), "2027-03-28T01:00:00.000Z");
  });

  it("rejects text that is not a real date", () => {
    for (const text of ["", "2027-02-30T10:00", "2027-01-10 20:00", "2027-01-10T24:00", "2027-13-01T10:00"]) {
      assert.equal(kyivLocalToIso(text), null, text);
    }
  });
});

describe("validateEventForm", () => {
  it("turns typed values into API input", () => {
    const result = validateEventForm(
      valid({
        ticketUrl: "  ",
        lineup: [{ time: "20:00", artist: " A ", style: "house" }],
        tickets: [{ name: "Early", priceUah: "300", status: "available", note: " ", capacity: " 40 " }],
      }),
    );
    assert.ok(result.ok);
    assert.equal(result.input.startsAt, "2027-01-10T18:00:00.000Z");
    assert.deepEqual(result.input.genres, ["house", "techno"]);
    assert.equal(result.input.ticketUrl, null);
    assert.deepEqual(result.input.lineup, [{ time: "20:00", artist: "A", style: "house" }]);
    assert.deepEqual(result.input.tickets, [{ name: "Early", priceUah: 300, status: "available", note: null, capacity: 40 }]);
  });

  it("converts back to the same form values", () => {
    const tickets = [
      { name: "Early", priceUah: "300", status: "available", note: "", capacity: "40" },
      { name: "Door", priceUah: "500", status: "soon", note: "", capacity: "" },
    ];
    const result = validateEventForm(valid({ genres: "house, techno", tickets }));
    assert.ok(result.ok);
    assert.equal(result.input.tickets[1].capacity, null);
    assert.deepEqual(toFormValues(result.input), valid({ genres: "house, techno", tickets }));
  });

  it("accepts an empty or zero capacity and rejects the rest", () => {
    const tier = (capacity: string, name = "T") => ({ name, priceUah: "1", status: "available", note: "", capacity });
    for (const capacity of ["", "0", "100000"]) {
      assert.ok(validateEventForm(valid({ tickets: [tier(capacity)] })).ok, capacity);
    }
    for (const capacity of ["-1", "1.5", "abc", "100001"]) {
      const result = validateEventForm(valid({ tickets: [tier(capacity)] }));
      assert.ok(!result.ok, capacity);
      assert.match(result.errors[0], /кількість квитків/);
    }
  });

  it("refuses two ticket types with the same name", () => {
    const tier = { name: " Early ", priceUah: "1", status: "available", note: "", capacity: "" };
    const result = validateEventForm(valid({ tickets: [tier, { ...tier, name: "Early" }] }));
    assert.ok(!result.ok);
    assert.match(result.errors[0], /назви типів/);
  });

  it("reports each problem in Ukrainian", () => {
    const result = validateEventForm(
      valid({
        slug: "Bad Slug",
        title: " ",
        routeNumber: "0",
        endsAt: "2027-01-10T19:00",
        ticketUrl: "http://x.test",
        lineup: [{ time: "", artist: "", style: "" }],
        tickets: [{ name: "T", priceUah: "-1", status: "free", note: "", capacity: "" }],
      }),
    );
    assert.ok(!result.ok);
    assert.equal(result.errors.length, 10);
  });

  it("refuses a party of a day or longer", () => {
    const result = validateEventForm(valid({ endsAt: "2027-01-11T20:00" }));
    assert.ok(!result.ok);
    assert.match(result.errors[0], /менше доби/);
  });

  it("limits the number of rows", () => {
    const slot = { time: "20:00", artist: "A", style: "x" };
    const result = validateEventForm(valid({ lineup: Array.from({ length: 31 }, () => slot) }));
    assert.ok(!result.ok);
  });
});

describe("slugify", () => {
  it("turns a Ukrainian title into a page address", () => {
    assert.equal(slugify("Вайлд вест"), "vaild-vest");
    assert.equal(slugify("Їжак & Щука: ніч №2!"), "izhak-shchuka-nich-2");
  });

  it("gives an empty address when nothing usable is left", () => {
    assert.equal(slugify("  !!! "), "");
  });

  it("never ends with a dash after cutting to the limit", () => {
    const slug = slugify(`${"a".repeat(79)} b`);
    assert.equal(slug.length <= 80, true);
    assert.equal(slug.endsWith("-"), false);
  });
});
