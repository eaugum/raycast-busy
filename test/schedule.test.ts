import assert from "node:assert/strict";
import { test } from "node:test";
import { shouldSkipBackground } from "../src/lib/schedule.ts";

const now = 1_800_000_000_000;

test("shouldSkipBackground: skips when the extension was used 4:59 min ago", () => {
  assert.equal(shouldSkipBackground(now - (4 * 60_000 + 59_000), now), true);
});

test("shouldSkipBackground: runs when the extension was used 5:00 min ago", () => {
  assert.equal(shouldSkipBackground(now - 5 * 60_000, now), false);
});

test("shouldSkipBackground: runs when the extension has never been used", () => {
  assert.equal(shouldSkipBackground(undefined, now), false);
});
