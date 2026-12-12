import assert from "node:assert/strict";
import { test } from "node:test";
import { runRefreshLoop } from "../src/lib/refresh-loop.ts";

const offices = [
  { name: "Oslo", id: "1", myUserId: "u1" },
  { name: "Riga", id: "2", myUserId: "u2" },
  { name: "Bergen", id: "3", myUserId: "u3" },
];
type Office = (typeof offices)[number];

function recorder(failOn: { fetch?: string; switchTo?: string } = {}) {
  const switched: string[] = [];
  const fetched: string[] = [];
  const errors: string[] = [];
  return {
    switched,
    fetched,
    errors,
    deps: {
      async switchTo(o: Office) {
        switched.push(o.name);
        if (o.name === failOn.switchTo) throw new Error(`cannot switch to ${o.name}`);
      },
      async fetchOffice(o: Office) {
        if (o.name === failOn.fetch) throw new Error(`cannot fetch ${o.name}`);
        fetched.push(o.name);
      },
      onError(o: Office) {
        errors.push(o.name);
      },
    },
  };
}

test("refreshAll returns to default office when an office throws", async () => {
  const r = recorder({ fetch: "Riga" });
  const failed = await runRefreshLoop(offices, "1", r.deps);
  assert.deepEqual(failed, ["Riga"]);
  assert.deepEqual(r.errors, ["Riga"]);
  assert.deepEqual([...r.fetched].sort(), ["Bergen", "Oslo"]);
  assert.equal(r.switched.at(-1), "Oslo");
});

test("runRefreshLoop: an error switching back to the default office propagates after recording failures", async () => {
  const r = recorder({ fetch: "Riga", switchTo: "Oslo" });
  await assert.rejects(runRefreshLoop(offices, "1", r.deps), /cannot switch to Oslo/);
  assert.ok(r.errors.includes("Riga"));
  assert.equal(r.switched.at(-1), "Oslo");
  assert.ok(r.fetched.includes("Bergen"));
});

test("runRefreshLoop: shouldStop before an office stops the loop and skips the switch back", async () => {
  const r = recorder();
  let calls = 0;
  // Stops before the second office.
  const failed = await runRefreshLoop(offices, "1", { ...r.deps, shouldStop: () => ++calls > 1 });
  assert.deepEqual(failed, []);
  assert.deepEqual(r.fetched, ["Riga"]);
  assert.deepEqual(r.switched, ["Riga"]);
});

test("runRefreshLoop: shouldStop after the last office skips the switch back", async () => {
  const r = recorder();
  let calls = 0;
  // Three offices: false before each, true before the final switch back.
  await runRefreshLoop(offices, "2", { ...r.deps, shouldStop: () => ++calls > 3 });
  assert.deepEqual(r.fetched, ["Oslo", "Bergen", "Riga"]);
  assert.deepEqual(r.switched, ["Oslo", "Bergen", "Riga"]);
});

test("runRefreshLoop: shouldStop that stays false switches back as before", async () => {
  const r = recorder();
  await runRefreshLoop(offices, "1", { ...r.deps, shouldStop: () => false });
  assert.deepEqual(r.switched, ["Riga", "Bergen", "Oslo", "Oslo"]);
});

test("runRefreshLoop: shouldStop before the first office does nothing at all", async () => {
  const r = recorder();
  const failed = await runRefreshLoop(offices, "1", { ...r.deps, shouldStop: () => true });
  assert.deepEqual(failed, []);
  assert.deepEqual(r.switched, []);
  assert.deepEqual(r.fetched, []);
});
