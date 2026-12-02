import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { internalKeyHeader } from "./internal-key.ts";

const original = process.env.INTERNAL_API_KEY;

afterEach(() => {
  if (original === undefined) delete process.env.INTERNAL_API_KEY;
  else process.env.INTERNAL_API_KEY = original;
});

describe("internalKeyHeader", () => {
  it("sends the shared secret when it is configured", () => {
    process.env.INTERNAL_API_KEY = "example-shared-value";
    assert.deepEqual(internalKeyHeader(), { "X-Internal-Key": "example-shared-value" });
  });

  it("sends nothing when it is not configured (local development)", () => {
    delete process.env.INTERNAL_API_KEY;
    assert.deepEqual(internalKeyHeader(), {});
  });
});
