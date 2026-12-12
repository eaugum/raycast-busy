import assert from "node:assert/strict";
import { test } from "node:test";
import { buildPeople, emptyDatabase, mergeOfficeUsers, migrateDatabase } from "../src/lib/db-model.ts";

const offices = [
  { name: "Oslo", id: "10", myUserId: "1" },
  { name: "Tre", id: "20", myUserId: "9" },
];

test("two users with the same name in one office are both kept", () => {
  const rows = mergeOfficeUsers(undefined, [
    { id: 1, displayName: "Ola Nordmann", active: true },
    { id: 2, displayName: "Ola Nordmann", active: true },
  ]);
  assert.deepEqual(Object.keys(rows).sort(), ["1", "2"]);
  const db = { ...emptyDatabase(), offices: { Oslo: rows } };
  const people = buildPeople(db, offices);
  assert.equal(people.length, 2);
  assert.deepEqual(people.map((p) => p.memberships[0].userId).sort(), ["1", "2"]);
});

test("same-name users in one office stay apart even when the name is also in another office", () => {
  const db = {
    ...emptyDatabase(),
    offices: {
      Oslo: mergeOfficeUsers(undefined, [
        { id: 1, displayName: "Ola", active: true },
        { id: 2, displayName: "Ola", active: true },
      ]),
      Tre: mergeOfficeUsers(undefined, [{ id: 3, displayName: "Ola", active: true }]),
    },
  };
  const people = buildPeople(db, offices);
  assert.equal(people.length, 2);
  assert.ok(people.every((p) => new Set(p.memberships.map((m) => m.office)).size === p.memberships.length));
});

test("a rename keeps choices and records the former name", () => {
  const first = mergeOfficeUsers(undefined, [{ id: 5, displayName: "Kari", active: true }]);
  first["5"].hidden = true;
  const next = mergeOfficeUsers(first, [{ id: 5, displayName: "Kari Hansen", active: true }]);
  assert.equal(next["5"].name, "Kari Hansen");
  assert.equal(next["5"].hidden, true);
  assert.deepEqual(next["5"].formerNames, ["Kari"]);
});

test("a manual merge survives a rename", () => {
  const db = {
    ...emptyDatabase(),
    offices: {
      Oslo: mergeOfficeUsers(undefined, [{ id: 5, displayName: "Kari", active: true }]),
      Tre: mergeOfficeUsers(undefined, [{ id: 7, displayName: "K. Hansen", active: true }]),
    },
  };
  db.overrides.canonicalMappings = { "Oslo:5": "canon_x", "Tre:7": "canon_x" };
  assert.equal(buildPeople(db, offices).length, 1);
  db.offices.Oslo = mergeOfficeUsers(db.offices.Oslo, [{ id: 5, displayName: "Kari Hansen", active: true }]);
  const people = buildPeople(db, offices);
  assert.equal(people.length, 1);
  assert.equal(people[0].memberships.length, 2);
});

test("users Busy no longer returns are marked as left", () => {
  const first = mergeOfficeUsers(undefined, [{ id: 5, displayName: "Kari", active: true }]);
  assert.equal(mergeOfficeUsers(first, [])["5"].lifecycle, "left");
});

test("migrates version 1 (keyed by name) to user IDs, with merge rules", () => {
  const db = migrateDatabase({
    version: 1,
    offices: {
      Oslo: { Kari: { id: "5", lifecycle: "active", lifecycleUpdatedAt: "t", hidden: true } },
    },
    overrides: { ignoreNormalizedNames: [], canonicalMappings: { "Oslo:Kari": "canon_x" }, displayNames: {} },
    previousNames: {},
    snapshot: {},
    refreshedAt: {},
  });
  assert.equal(db.version, 2);
  assert.deepEqual(db.offices.Oslo["5"], {
    id: "5",
    name: "Kari",
    lifecycle: "active",
    lifecycleUpdatedAt: "t",
    hidden: true,
  });
  assert.deepEqual(db.overrides.canonicalMappings, { "Oslo:5": "canon_x" });
});

test("version 2 is read as is", () => {
  const db = { ...emptyDatabase(), accountId: "acc", defaultOfficeId: "10" };
  assert.deepEqual(migrateDatabase(JSON.parse(JSON.stringify(db))), db);
});
