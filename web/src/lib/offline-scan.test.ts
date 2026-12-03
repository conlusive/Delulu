import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applySync,
  dismissConflicts,
  EMPTY_STATE,
  judge,
  loadState,
  recordScan,
  saveState,
  sha256Hex,
  withManifest,
  type OfflineState,
} from "./offline-scan.ts";

const manifest = {
  generatedAt: "2027-02-20T15:00:00Z",
  tickets: [
    { h: "aaa", id: 1, tier: "Std", state: "valid" as const, usedAt: null },
    { h: "bbb", id: 2, tier: "Std", state: "valid" as const, usedAt: "2027-02-20T16:10:00Z" },
    { h: "ccc", id: 3, tier: "VIP", state: "cancelled" as const, usedAt: null },
  ],
};

function loaded(): OfflineState {
  return withManifest(EMPTY_STATE, manifest);
}

function memory(): Pick<Storage, "getItem" | "setItem"> & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (key) => data.get(key) ?? null, setItem: (key, value) => void data.set(key, value) };
}

describe("sha256Hex", () => {
  it("matches the known digest of 'abc' (the same one the API computes)", async () => {
    assert.equal(await sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});

describe("judge", () => {
  it("lets a valid unused ticket in", () => {
    assert.deepEqual(judge(loaded(), "aaa"), { result: "ok", ticketId: 1, tier: "Std" });
  });

  it("refuses a ticket the list says is used, with the time", () => {
    assert.deepEqual(judge(loaded(), "bbb"), {
      result: "already_used",
      ticketId: 2,
      tier: "Std",
      usedAt: "2027-02-20T16:10:00Z",
    });
  });

  it("refuses a cancelled ticket", () => {
    assert.equal(judge(loaded(), "ccc").result, "cancelled");
  });

  it("does not know a code that is not in the list, and before any download", () => {
    assert.deepEqual(judge(loaded(), "zzz"), { result: "not_in_list" });
    assert.deepEqual(judge(EMPTY_STATE, "aaa"), { result: "not_in_list" });
  });

  it("refuses a second scan of a ticket admitted offline on this device", () => {
    const state = recordScan(loaded(), { code: "A", hash: "aaa", scannedAt: "2027-02-20T17:00:00Z", ticketId: 1 });
    assert.deepEqual(judge(state, "aaa"), {
      result: "already_used",
      ticketId: 1,
      tier: "Std",
      usedAt: "2027-02-20T17:00:00Z",
    });
  });
});

describe("recordScan", () => {
  it("queues a ticket once, however often it is recorded", () => {
    const item = { code: "A", hash: "aaa", scannedAt: "2027-02-20T17:00:00Z", ticketId: 1 };
    const once = recordScan(loaded(), item);
    const twice = recordScan(once, { ...item, scannedAt: "2027-02-20T17:00:05Z" });
    assert.equal(twice.queue.length, 1);
    assert.equal(twice.queue[0].scannedAt, "2027-02-20T17:00:00Z");
  });

  it("does not change the state it was given", () => {
    const before = loaded();
    recordScan(before, { code: "A", hash: "aaa", scannedAt: "2027-02-20T17:00:00Z", ticketId: 1 });
    assert.equal(before.queue.length, 0);
  });
});

describe("withManifest", () => {
  it("keeps the queue when a new list arrives", () => {
    const queued = recordScan(loaded(), { code: "A", hash: "aaa", scannedAt: "2027-02-20T17:00:00Z", ticketId: 1 });
    const fresh = withManifest(queued, { ...manifest, generatedAt: "2027-02-20T18:00:00Z" });
    assert.equal(fresh.queue.length, 1);
    assert.equal(fresh.manifest?.generatedAt, "2027-02-20T18:00:00Z");
  });
});

describe("applySync", () => {
  const first = { code: "A", hash: "aaa", scannedAt: "2027-02-20T17:00:00Z", ticketId: 1 };
  const second = { code: "B", hash: "bbb", scannedAt: "2027-02-20T17:01:00Z", ticketId: 2 };

  it("drops what the server answered and keeps refusals as conflicts", () => {
    let state = recordScan(recordScan(loaded(), first), second);
    state = applySync(state, [first, second], [
      { result: "ok", ticket: null },
      { result: "already_used", ticket: { id: 2, email: "x@example.test", label: null, tierName: "Std", checkedInAt: "2027-02-20T16:10:00Z" } },
    ]);
    assert.equal(state.queue.length, 0);
    assert.deepEqual(state.conflicts, [
      { code: "B", result: "already_used", scannedAt: "2027-02-20T17:01:00Z", usedAt: "2027-02-20T16:10:00Z" },
    ]);
  });

  it("keeps scans that were queued while the request was in flight", () => {
    const state = recordScan(recordScan(loaded(), first), second);
    const after = applySync(state, [first], [{ result: "ok", ticket: null }]);
    assert.deepEqual(after.queue.map((item) => item.hash), ["bbb"]);
  });

  it("clears the conflicts when they are dismissed", () => {
    const state = { ...loaded(), conflicts: [{ code: "B", result: "unknown" as const, scannedAt: "x", usedAt: null }] };
    assert.equal(dismissConflicts(state).conflicts.length, 0);
  });
});

describe("storage", () => {
  it("round-trips a state per event", () => {
    const store = memory();
    const state = recordScan(loaded(), { code: "A", hash: "aaa", scannedAt: "2027-02-20T17:00:00Z", ticketId: 1 });
    assert.equal(saveState(store, 5, state), true);
    assert.deepEqual(loadState(store, 5), state);
    assert.deepEqual(loadState(store, 6), EMPTY_STATE);
  });

  it("treats damaged data as empty instead of throwing", () => {
    const store = memory();
    store.setItem("delulu.door.5", "{not json");
    assert.deepEqual(loadState(store, 5), EMPTY_STATE);
    store.setItem("delulu.door.5", JSON.stringify({ manifest: 3, queue: [], conflicts: [] }));
    assert.deepEqual(loadState(store, 5), EMPTY_STATE);
  });

  it("reports a refusal to save", () => {
    const full = {
      getItem: () => null,
      setItem: () => {
        throw new DOMException("quota", "QuotaExceededError");
      },
    };
    assert.equal(saveState(full, 5, EMPTY_STATE), false);
  });
});
