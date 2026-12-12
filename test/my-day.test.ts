process.env.TZ = "Europe/Oslo";

import { test } from "node:test";
import assert from "node:assert/strict";
import { myDay } from "../src/lib/my-day.ts";
import type { BookingsFile } from "../src/lib/bookings-store.ts";

const now = new Date("2026-12-12T09:00:00Z"); // 10:00 Oslo
const e = (id: string, start: string, stop: string, projectId: string) => ({
  id,
  userId: "me",
  start,
  stop,
  minutes: (Date.parse(stop) - Date.parse(start)) / 60000,
  projectId,
});
const cap = (capacityHours: number) => ({ capacityHours, bookedHours: 0, onLeave: false });
const base = { othersHidden: false, entries: [] };

function file(fetchedAt: string): BookingsFile {
  return {
    date: "2026-12-12",
    fetchedAt,
    offices: {
      a: {
        ...base,
        fetchedAt,
        mine: [e("1", "2026-12-12T08:00:00Z", "2026-12-12T10:00:00Z", "p1")],
        capacity: { me: cap(7.5), other: cap(4) },
        projects: { p1: "Alpha" },
      },
      b: {
        ...base,
        fetchedAt,
        mine: [e("2", "2026-12-12T11:00:00Z", "2026-12-12T12:30:00Z", "p2")],
        capacity: { me2: cap(6) },
        projects: { p2: "Beta" },
      },
    },
  };
}

const offices = [
  { id: "a", myUserId: "me" },
  { id: "b", myUserId: "me2" },
  { id: "gone", myUserId: "x" },
];

const fetchedOffices = offices.slice(0, 2);

test("merges mine, capacity and projects across offices", () => {
  const d = myDay(file("2026-12-12T08:50:00Z"), fetchedOffices, now);
  assert.deepEqual(d.now, { label: "Alpha", until: "11:00" });
  assert.deepEqual(d.next, { label: "Beta", at: "12:00" });
  assert.equal(d.bookedHours, 3.5);
  assert.equal(d.capacityHours, 7.5);
  assert.equal(d.stale, false);
  assert.equal(d.noData, false);
});

test("stale after 60 minutes", () => {
  assert.equal(myDay(file("2026-12-12T07:59:00Z"), fetchedOffices, now).stale, true);
});

test("an office that was never fetched makes the day stale but adds nothing", () => {
  const d = myDay(file("2026-12-12T08:50:00Z"), offices, now);
  assert.equal(d.stale, true);
  assert.equal(d.bookedHours, 3.5);
});

test("judges each office by its own fetch time, not the file's", () => {
  const f = file("2026-12-12T08:50:00Z");
  f.offices.b.fetchedAt = "2026-12-12T06:00:00Z";
  const d = myDay(f, fetchedOffices, now);
  assert.equal(d.stale, true);
  assert.equal(d.fetchedAt, "2026-12-12T06:00:00.000Z");
});

test("a failed fetch keeps the old bookings but marks them stale", () => {
  const f = file("2026-12-12T08:50:00Z");
  f.offices.b.error = "Busy answered 500";
  const d = myDay(f, fetchedOffices, now);
  assert.equal(d.stale, true);
  assert.deepEqual(d.failed, ["b"]);
  assert.equal(d.bookedHours, 3.5);
});

test("offices that failed before any fetch give no data instead of an empty day", () => {
  const f = file("garbage");
  f.offices.a.error = "Busy answered 500";
  f.offices.b.error = "Busy answered 500";
  const d = myDay(f, fetchedOffices, now);
  assert.equal(d.noData, true);
  assert.equal(d.stale, true);
});
