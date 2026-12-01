import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { fetchEvent, fetchEvents, isEventSlug } from "./api.ts";
import { EVENTS } from "./event-fixtures.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function answer(status: number, body: unknown = null) {
  globalThis.fetch = (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;
}

describe("isEventSlug", () => {
  it("accepts lowercase words joined by single hyphens", () => {
    assert.equal(isEventSlug("route-2-night-depot"), true);
  });

  it("rejects anything else", () => {
    for (const slug of ["", "A", "a--b", "-a", "a-", "a/b", "a b", "x".repeat(81)]) {
      assert.equal(isEventSlug(slug), false, slug);
    }
  });
});

describe("fetchEvent", () => {
  it("returns null for 404 and does not call the API for a bad slug", async () => {
    answer(404);
    assert.equal(await fetchEvent("missing"), null);
    globalThis.fetch = (async () => {
      throw new Error("must not be called");
    }) as typeof fetch;
    assert.equal(await fetchEvent("Bad Slug"), null);
  });

  it("returns the event", async () => {
    answer(200, EVENTS[0]);
    assert.equal((await fetchEvent(EVENTS[0].slug))?.slug, EVENTS[0].slug);
  });

  it("fails loudly on a server error or an unexpected shape", async () => {
    answer(500);
    await assert.rejects(fetchEvent("ok"), /500/);
    answer(200, { slug: "ok" });
    await assert.rejects(fetchEvent("ok"), /unexpected shape/);
  });
});

describe("fetchEvents", () => {
  it("returns the list", async () => {
    answer(200, EVENTS);
    assert.equal((await fetchEvents()).length, EVENTS.length);
  });

  it("rejects a malformed list", async () => {
    answer(200, [{ title: "x" }]);
    await assert.rejects(fetchEvents(), /unexpected shape/);
  });
});
