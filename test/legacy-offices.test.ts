import assert from "node:assert/strict";
import { test } from "node:test";
import { adoptLegacyOffice } from "../src/lib/legacy-offices.ts";

const hash = (value: string, prefix: string) => `${prefix}${value}`;

function row(id: string, extra: Record<string, string> = {}) {
  return { id, lifecycle: "active" as const, lifecycleUpdatedAt: "t", hidden: false, raw: extra };
}

function makeDb() {
  return {
    version: 1 as const,
    offices: {
      Oslo: { Ada: { ...row("1", { workspaceId: "2263" }), hidden: true }, Bo: row("2", { workspaceId: "2263" }) },
      TRE: { Cy: row("3"), Di: row("4") },
    },
    overrides: {
      ignoreNormalizedNames: [],
      canonicalMappings: { "Oslo:Ada": "canon_Oslo:1" },
      displayNames: { "canon_Oslo:2": "Bob" },
    },
    previousNames: { "canon_Oslo:1": ["Adda"] },
    snapshot: { "canon_Oslo:1": { displayName: "Ada", memberships: ["Oslo:1"] } },
    refreshedAt: { Oslo: "x" },
    lastActiveOffice: "Oslo",
  };
}

test("renames by workspace id and moves everything keyed on the old name", () => {
  const db = makeDb();
  const old = adoptLegacyOffice(db, { name: "TRY Dig", id: "2263" }, ["1", "2"], ["Tre"], hash);
  assert.equal(old, "Oslo");
  assert.deepEqual(Object.keys(db.offices).sort(), ["TRE", "TRY Dig"]);
  assert.equal(db.offices["TRY Dig"].Ada.hidden, true);
  assert.equal(db.lastActiveOffice, "TRY Dig");
  assert.deepEqual(Object.keys(db.refreshedAt), ["TRY Dig"]);
  assert.deepEqual(db.overrides.canonicalMappings, { "TRY Dig:Ada": "canon_TRY Dig:1" });
  assert.deepEqual(db.overrides.displayNames, { "canon_TRY Dig:2": "Bob" });
  assert.deepEqual(db.previousNames, { "canon_TRY Dig:1": ["Adda"] });
  assert.deepEqual(db.snapshot, { "canon_TRY Dig:1": { displayName: "Ada", memberships: ["TRY Dig:1"] } });
});

test("renames by user id overlap when rows have no workspace id", () => {
  const db = makeDb();
  assert.equal(adoptLegacyOffice(db, { name: "Tre", id: "10480" }, ["3", "4", "5"], ["TRY Dig"], hash), "TRE");
  assert.ok(db.offices["Tre"]);
  assert.equal(db.offices["TRE"], undefined);
});

test("does nothing when the office already has rows, or nothing matches", () => {
  const db = makeDb();
  assert.equal(adoptLegacyOffice(db, { name: "Oslo", id: "2263" }, ["1"], [], hash), undefined);
  assert.equal(adoptLegacyOffice(db, { name: "Elsewhere", id: "9" }, ["99"], [], hash), undefined);
  assert.deepEqual(Object.keys(db.offices).sort(), ["Oslo", "TRE"]);
});

test("does not take a key that is another current office", () => {
  const db = makeDb();
  assert.equal(adoptLegacyOffice(db, { name: "TRY Dig", id: "2263" }, ["1", "2"], ["Oslo"], hash), undefined);
});
