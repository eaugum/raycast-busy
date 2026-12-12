import assert from "node:assert/strict";
import { test } from "node:test";
import type { Database } from "../src/lib/db-model.ts";
import { adoptLegacyOffice, keyOfficesById } from "../src/lib/legacy-offices.ts";

const hash = (value: string, prefix: string) => `${prefix}${value}`;

function row(id: string, name: string, extra: Record<string, string> = {}) {
  return { id, name, lifecycle: "active" as const, lifecycleUpdatedAt: "t", hidden: false, raw: extra };
}

type Rows = Record<string, ReturnType<typeof row>>;

function makeDb(): Database {
  return {
    version: 2,
    offices: {
      Oslo: {
        "1": { ...row("1", "Ada", { workspaceId: "2263" }), hidden: true },
        "2": row("2", "Bo", { workspaceId: "2263" }),
      },
      TRE: { "3": row("3", "Cy"), "4": row("4", "Di") },
    },
    overrides: {
      ignoreNormalizedNames: [],
      canonicalMappings: { "Oslo:1": "canon_Oslo:1" },
      displayNames: { "canon_Oslo:2": "Bob" },
    },
    previousNames: { "canon_Oslo:1": ["Adda"] },
    snapshot: { "canon_Oslo:1": { displayName: "Ada", memberships: ["Oslo:1"] } },
    refreshedAt: { Oslo: "x" },
  };
}

const offices = (db: Database) => db.offices as unknown as Record<string, Rows>;

// keyOfficesById

test("keyOfficesById: moves a name key to the workspace its rows came from, with everything on it", () => {
  const db = makeDb();
  db.lastActiveOffice = "Tre";
  keyOfficesById(
    db,
    [
      { id: "2263", name: "TRY Dig" },
      { id: "10480", name: "Tre" },
    ],
    hash,
  );
  assert.deepEqual(Object.keys(db.offices).sort(), ["10480", "2263"]);
  assert.equal(offices(db)["2263"]["1"].hidden, true);
  assert.deepEqual(db.refreshedAt, { "2263": "x" });
  assert.deepEqual(db.overrides.canonicalMappings, { "2263:1": "canon_2263:1" });
  assert.deepEqual(db.overrides.displayNames, { "canon_2263:2": "Bob" });
  assert.deepEqual(db.previousNames, { "canon_2263:1": ["Adda"] });
  assert.deepEqual(db.snapshot, { "canon_2263:1": { displayName: "Ada", memberships: ["2263:1"] } });
  assert.equal(db.lastActiveOfficeId, "10480");
  assert.equal(db.lastActiveOffice, undefined);
});

test("keyOfficesById: two workspaces with the same name keep their own people", () => {
  const db = makeDb();
  db.offices = {
    Tre: { "3": row("3", "Cy", { workspaceId: "1" }), "4": row("4", "Di", { workspaceId: "1" }) },
  };
  const both = [
    { id: "1", name: "Tre" },
    { id: "2", name: "Tre" },
  ];
  keyOfficesById(db, both, hash);
  assert.deepEqual(Object.keys(db.offices), ["1"]);

  // Without a workspace ID on the rows, a shared name says nothing: the key is left alone.
  const unclear = makeDb();
  unclear.offices = { Tre: { "3": row("3", "Cy") } };
  unclear.lastActiveOffice = "Tre";
  keyOfficesById(unclear, both, hash);
  assert.deepEqual(Object.keys(unclear.offices), ["Tre"]);
  assert.equal(unclear.lastActiveOfficeId, undefined);
});

test("keyOfficesById: leaves keys alone without offices, or that are already IDs", () => {
  const db = makeDb();
  keyOfficesById(db, [], hash);
  assert.deepEqual(Object.keys(db.offices).sort(), ["Oslo", "TRE"]);

  const keyed = makeDb();
  keyed.offices = { "2263": { "1": row("1", "Ada") } };
  keyOfficesById(keyed, [{ id: "2263", name: "Oslo" }], hash);
  assert.deepEqual(Object.keys(keyed.offices), ["2263"]);
});

// adoptLegacyOffice

test("adoptLegacyOffice: moves a typed name key to the office ID by workspace id", () => {
  const db = makeDb();
  const old = adoptLegacyOffice(db, { name: "TRY Dig", id: "2263" }, ["1", "2"], ["10480"], hash);
  assert.equal(old, "Oslo");
  assert.deepEqual(Object.keys(db.offices).sort(), ["2263", "TRE"]);
  assert.equal(offices(db)["2263"]["1"].hidden, true);
  assert.deepEqual(db.overrides.canonicalMappings, { "2263:1": "canon_2263:1" });
});

test("adoptLegacyOffice: matches by user id overlap when rows have no workspace id", () => {
  const db = makeDb();
  assert.equal(adoptLegacyOffice(db, { name: "Tre", id: "10480" }, ["3", "4", "5"], ["2263"], hash), "TRE");
  assert.ok(db.offices["10480"]);
  assert.equal(db.offices["TRE"], undefined);
});

test("adoptLegacyOffice: does nothing when nothing matches", () => {
  const db = makeDb();
  assert.equal(adoptLegacyOffice(db, { name: "Elsewhere", id: "9" }, ["99"], [], hash), undefined);
  assert.deepEqual(Object.keys(db.offices).sort(), ["Oslo", "TRE"]);
});

test("adoptLegacyOffice: does not take a key that is another current office", () => {
  const db = makeDb();
  db.offices = { "10480": { "1": row("1", "Ada", { workspaceId: "2263" }) } };
  assert.equal(adoptLegacyOffice(db, { name: "TRY Dig", id: "2263" }, ["1"], ["10480"], hash), undefined);
});

test("adoptLegacyOffice: still adopts when many legacy rows are people who left", () => {
  const db = makeDb();
  const rows: Rows = {};
  for (let i = 0; i < 8; i++) rows[String(100 + i)] = row(String(100 + i), `Active ${i}`);
  for (let i = 0; i < 12; i++)
    rows[String(200 + i)] = { ...row(String(200 + i), `Gone ${i}`), lifecycle: "left" as never };
  rows["100"].hidden = true;
  offices(db).Legacy = rows;
  const fetched = Array.from({ length: 8 }, (_, i) => String(100 + i));
  assert.equal(adoptLegacyOffice(db, { name: "Tre", id: "10480" }, fetched, ["2263"], hash), "Legacy");
  assert.equal(offices(db)["10480"]["100"].hidden, true);
});

test("adoptLegacyOffice: merges into an office that already has rows, keeping hidden flags and merges", () => {
  const db = makeDb();
  offices(db)["10480"] = { "3": row("3", "Cy"), "5": row("5", "New") };
  db.overrides.canonicalMappings["TRE:3"] = "canon_x";
  offices(db).TRE["3"].hidden = true;
  assert.equal(adoptLegacyOffice(db, { name: "Tre", id: "10480" }, ["3", "5"], ["2263"], hash), "TRE");
  assert.equal(offices(db).TRE, undefined);
  assert.equal(offices(db)["10480"]["3"].hidden, true);
  assert.ok(offices(db)["10480"]["5"]);
  assert.ok(offices(db)["10480"]["4"], "legacy row for someone no longer listed is kept");
  assert.equal(db.overrides.canonicalMappings["10480:3"], "canon_x");
});

test("adoptLegacyOffice: keeps records already under the new ID: aliases joined, names and snapshots kept", () => {
  const db = makeDb();
  offices(db)["2263"] = { "1": row("1", "Ada", { workspaceId: "2263" }) };
  db.previousNames["canon_2263:1"] = ["Ada L."];
  db.overrides.displayNames["canon_2263:2"] = "Bobby";
  db.snapshot["canon_2263:1"] = { displayName: "Ada Lovelace", memberships: ["2263:1"] };

  assert.equal(adoptLegacyOffice(db, { name: "TRY Dig", id: "2263" }, ["1", "2"], ["10480"], hash), "Oslo");
  assert.deepEqual(db.previousNames, { "canon_2263:1": ["Ada L.", "Adda"] });
  assert.deepEqual(db.overrides.displayNames, { "canon_2263:2": "Bobby" });
  assert.deepEqual(db.snapshot, { "canon_2263:1": { displayName: "Ada Lovelace", memberships: ["2263:1"] } });
});
