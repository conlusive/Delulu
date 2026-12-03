import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cleanCode, shouldHandleRead, verdict } from "./scan-logic.ts";

describe("cleanCode", () => {
  it("trims and accepts a url-safe token", () => {
    assert.equal(cleanCode("  abc_DEF-123\n"), "abc_DEF-123");
  });

  it("refuses anything that cannot be a ticket code", () => {
    for (const bad of ["", "   ", "has space", "https://example.test/x", "a".repeat(65), "кириличний"]) {
      assert.equal(cleanCode(bad), null, bad);
    }
  });

  it("accepts the longest allowed code", () => {
    assert.equal(cleanCode("a".repeat(64)), "a".repeat(64));
  });
});

describe("shouldHandleRead", () => {
  it("handles the first read and a different code", () => {
    assert.equal(shouldHandleRead(null, "a", 0), true);
    assert.equal(shouldHandleRead({ code: "a", seenAt: 0 }, "b", 10), true);
  });

  it("ignores the same code while it stays in view", () => {
    assert.equal(shouldHandleRead({ code: "a", seenAt: 1000 }, "a", 1200), false);
    assert.equal(shouldHandleRead({ code: "a", seenAt: 1000 }, "a", 3000), false);
  });

  it("handles the same code again after it was out of view", () => {
    assert.equal(shouldHandleRead({ code: "a", seenAt: 1000 }, "a", 3001), true);
  });
});

describe("verdict", () => {
  it("lets only a fresh ticket in", () => {
    assert.equal(verdict("ok").tone, "ok");
    assert.equal(verdict("already_used").tone, "warn");
    for (const result of ["cancelled", "wrong_event", "unknown"] as const) {
      assert.equal(verdict(result).tone, "stop");
    }
  });

  it("never turns green for a code the device does not know", () => {
    assert.equal(verdict("not_in_list").tone, "warn");
  });
});
