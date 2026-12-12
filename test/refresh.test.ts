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
