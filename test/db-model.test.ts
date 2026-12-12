import assert from "node:assert/strict";
import { test } from "node:test";
import { buildPeople, emptyDatabase, mergeOfficeUsers, migrateDatabase, tagMemberships } from "../src/lib/db-model.ts";

const offices = [
  { name: "Oslo", id: "10", myUserId: "1" },
  { name: "Tre", id: "20", myUserId: "9" },
];

test("two users with the same name in one office are both kept, as one person", () => {
  const rows = mergeOfficeUsers(undefined, [
    { id: 11, displayName: "Ola Nordmann", active: true },
    { id: 12, displayName: "Ola Nordmann", active: true },
  ]);
  assert.deepEqual(Object.keys(rows).sort(), ["11", "12"]);
  const db = { ...emptyDatabase(), offices: { "10": rows } };
  const people = buildPeople(db, offices);
  assert.equal(people.length, 1);
  assert.deepEqual(people[0].memberships.map((m) => m.userId).sort(), ["11", "12"]);
});

test("Not the Same Person splits same-name users", () => {
  const db = {
    ...emptyDatabase(),
    offices: {
      "10": mergeOfficeUsers(undefined, [
        { id: 11, displayName: "Ola", active: true },
        { id: 12, displayName: "Ola", active: true },
      ]),
      "20": mergeOfficeUsers(undefined, [{ id: 13, displayName: "Ola", active: true }]),
    },
  };
  assert.equal(buildPeople(db, offices).length, 1);
  db.overrides.ignoreNormalizedNames = ["ola"];
  assert.equal(buildPeople(db, offices).length, 3);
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
      "10": mergeOfficeUsers(undefined, [{ id: 5, displayName: "Kari", active: true }]),
      "20": mergeOfficeUsers(undefined, [{ id: 7, displayName: "K. Hansen", active: true }]),
    },
  };
  db.overrides.canonicalMappings = { "10:5": "canon_x", "20:7": "canon_x" };
  assert.equal(buildPeople(db, offices).length, 1);
  db.offices["10"] = mergeOfficeUsers(db.offices["10"], [{ id: 5, displayName: "Kari Hansen", active: true }]);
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

test(`your own users join as one person, also a hidden "z " one, and count as active`, () => {
  const db = {
    ...emptyDatabase(),
    offices: {
      "10": mergeOfficeUsers(undefined, [{ id: 1, displayName: "Eva Berg", active: true }]),
      "20": {
        "9": {
          ...mergeOfficeUsers(undefined, [{ id: 9, displayName: "z Eva Berg" }])["9"],
          lifecycle: "left" as const,
        },
      },
    },
  };
  const people = buildPeople(db, offices);
  assert.equal(people.length, 1);
  assert.equal(people[0].isMe, true);
  assert.equal(people[0].displayName, "Eva Berg");
  assert.deepEqual(
    people[0].memberships.map((m) => [m.office, m.user.lifecycle]),
    [
      ["Oslo", "active"],
      ["Tre", "active"],
    ],
  );
});

test("a merge you made on one of your users takes the others along", () => {
  const db = {
    ...emptyDatabase(),
    offices: {
      "10": mergeOfficeUsers(undefined, [{ id: 1, displayName: "Eva Berg", active: true }]),
      "20": mergeOfficeUsers(undefined, [
        { id: 9, displayName: "z Eva Berg", active: true },
        { id: 8, displayName: "Eva Berg (old)", active: false },
      ]),
    },
  };
  db.overrides.canonicalMappings = { "10:1": "canon_x", "20:8": "canon_x" };
  const people = buildPeople(db, offices);
  assert.equal(people.length, 1);
  assert.equal(people[0].id, "canon_x");
  assert.equal(people[0].memberships.length, 3);
});

test(`"z " users are kept out of the list but join the person with the same name`, () => {
  const db = {
    ...emptyDatabase(),
    offices: {
      "10": mergeOfficeUsers(undefined, [{ id: 4, displayName: "z Old", active: true }]),
      "20": mergeOfficeUsers(undefined, [
        { id: 5, displayName: "Kari Berg", active: true },
        { id: 6, displayName: "z Kari Berg", active: true },
      ]),
    },
  };
  const people = buildPeople(db, offices);
  const old = people.find((p) => p.displayName === "z Old")!;
  assert.equal(old.isVisible, false);
  const kari = people.find((p) => p.displayName === "Kari Berg")!;
  assert.equal(kari.isVisible, true);
  assert.deepEqual(kari.memberships.map((m) => m.userId).sort(), ["5", "6"]);
});

test("office tags leave out an old user when the person has an active one in that office", () => {
  const db = {
    ...emptyDatabase(),
    offices: {
      "10": mergeOfficeUsers(undefined, [{ id: 11, displayName: "Kari", active: false }]),
      "20": mergeOfficeUsers(undefined, [
        { id: 12, displayName: "Kari", active: true },
        { id: 13, displayName: "Kari", active: false },
      ]),
    },
  };
  const [person] = buildPeople(db, offices);
  assert.equal(person.memberships.length, 3);
  assert.deepEqual(
    tagMemberships(person).map((m) => m.userId),
    ["12"],
  );
});

test("one office tag per office, preferring the user you have not hidden", () => {
  const rows = mergeOfficeUsers(undefined, [
    { id: 12, displayName: "Kari", active: true },
    { id: 13, displayName: "Kari", active: true },
  ]);
  rows["12"].hidden = true;
  const [person] = buildPeople({ ...emptyDatabase(), offices: { "20": rows } }, offices);
  assert.deepEqual(
    tagMemberships(person).map((m) => m.userId),
    ["13"],
  );
});

test("offices the person left get no tag while they are active elsewhere", () => {
  const db = {
    ...emptyDatabase(),
    offices: {
      "10": mergeOfficeUsers(undefined, [{ id: 11, displayName: "Kari", active: true }]),
      "20": mergeOfficeUsers(undefined, [{ id: 12, displayName: "Kari", active: false }]),
    },
  };
  const [person] = buildPeople(db, offices);
  assert.deepEqual(
    tagMemberships(person).map((m) => m.office),
    ["Oslo"],
  );
  db.offices["10"]["11"].lifecycle = "left";
  assert.deepEqual(
    tagMemberships(buildPeople(db, offices)[0]).map((m) => m.office),
    ["Oslo", "Tre"],
  );
});

test("two offices with the same name keep their own users", () => {
  const twins = [
    { name: "Tre", id: "1" },
    { name: "Tre", id: "2" },
  ];
  const db = {
    ...emptyDatabase(),
    offices: {
      "1": mergeOfficeUsers(undefined, [{ id: 5, displayName: "Kari", active: true }]),
      "2": mergeOfficeUsers(undefined, [{ id: 6, displayName: "Per", active: true }]),
    },
  };
  const people = buildPeople(db, twins);
  assert.deepEqual(
    people.map((p) => p.memberships.map((m) => [m.office, m.officeId, m.userId])),
    [[["Tre", "1", "5"]], [["Tre", "2", "6"]]],
  );
});
