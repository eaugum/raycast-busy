import assert from "node:assert/strict";
import { test } from "node:test";
import { chooseMembership, pickDefaultOfficeId } from "../src/lib/membership.ts";

test("pickDefaultOfficeId: a single office is the default", () => {
  assert.equal(pickDefaultOfficeId(["1"]), "1");
});

test("pickDefaultOfficeId: keeps the saved office when it is in the list", () => {
  assert.equal(pickDefaultOfficeId(["1", "2", "3"], "2", "3"), "2");
});

test("pickDefaultOfficeId: falls back to the active office when the saved one is gone", () => {
  assert.equal(pickDefaultOfficeId(["1", "2", "3"], "9", "3"), "3");
});

test("pickDefaultOfficeId: falls back to the first office with no saved and no active", () => {
  assert.equal(pickDefaultOfficeId(["1", "2", "3"]), "1");
  assert.equal(pickDefaultOfficeId(["1", "2", "3"], undefined, "9"), "1");
});

test("pickDefaultOfficeId: no offices gives undefined", () => {
  assert.equal(pickDefaultOfficeId([], "1", "1"), undefined);
});

const A = { officeId: "A", active: true };
const B = { officeId: "B", active: true };

test("chooseMembership: prefers the default office", () => {
  assert.equal(chooseMembership([A, B], "B", "A"), B);
});

test("chooseMembership: uses the active office when the person is not in the default office", () => {
  assert.equal(chooseMembership([A, B], "C", "A"), A);
  assert.equal(chooseMembership([B, A], undefined, "A"), A);
});

test("chooseMembership: takes the first when neither default nor active match", () => {
  assert.equal(chooseMembership([B, A]), B);
  assert.equal(chooseMembership([B, A], "X", "Y"), B);
});

test("chooseMembership: skips a non-active membership in the default office", () => {
  const inactiveB = { officeId: "B", active: false };
  assert.equal(chooseMembership([A, inactiveB], "B"), A);
});

test("chooseMembership: with all memberships inactive, still honours the default office", () => {
  const inactiveA = { officeId: "A", active: false };
  const inactiveB = { officeId: "B", active: false };
  assert.equal(chooseMembership([inactiveA, inactiveB], "B", "A"), inactiveB);
});

test("your own user wins over another account merged into you in the same office", () => {
  const other = { officeId: "a", active: true, id: "other", mine: false };
  const mine = { officeId: "a", active: true, id: "mine", mine: true };
  assert.equal(chooseMembership([other, mine], "a").id, "mine");
  assert.equal(chooseMembership([other, mine]).id, "mine");
  assert.equal(chooseMembership([{ ...other, mine: undefined }], "a").id, "other");
});

test("chooseMembership: a normal account wins over a hidden extra account in the same office", () => {
  const extra = { officeId: "A", active: true, hidden: true };
  const normal = { officeId: "A", active: true, hidden: false };
  assert.equal(chooseMembership([extra, normal], "A"), normal);
});

test("chooseMembership: a hidden extra account is used when it is the only active one", () => {
  const extra = { officeId: "A", active: true, hidden: true };
  const left = { officeId: "A", active: false };
  assert.equal(chooseMembership([left, extra], "A"), extra);
});
