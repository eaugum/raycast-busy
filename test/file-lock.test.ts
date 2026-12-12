import assert from "node:assert/strict";
import { mkdtemp, readFile, utimes, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { withFileLock } from "../src/lib/file-lock.ts";

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), "busy-lock-"));
  return { lock: join(dir, "db.lock"), data: join(dir, "db.json") };
}

test("read-change-save steps never interleave", async () => {
  const { lock, data } = await setup();
  await writeFile(data, "0");
  await Promise.all(
    Array.from({ length: 20 }, () =>
      withFileLock(lock, async () => {
        const value = Number(await readFile(data, "utf-8"));
        await new Promise((resolve) => setTimeout(resolve, 2));
        await writeFile(data, String(value + 1));
      }),
    ),
  );
  assert.equal(await readFile(data, "utf-8"), "20");
  assert.equal(existsSync(lock), false);
});

test("releases the lock when the change throws", async () => {
  const { lock } = await setup();
  await assert.rejects(
    withFileLock(lock, async () => {
      throw new Error("boom");
    }),
  );
  assert.equal(existsSync(lock), false);
});

test("takes over a stale lock from a command that died", async () => {
  const { lock } = await setup();
  await writeFile(lock, "dead");
  const old = new Date(Date.now() - 60_000);
  await utimes(lock, old, old);
  assert.equal(await withFileLock(lock, async () => "ok", { staleMs: 1_000 }), "ok");
});

test("gives up after the timeout while another holds the lock", async () => {
  const { lock } = await setup();
  await writeFile(lock, "busy");
  await assert.rejects(withFileLock(lock, async () => "never", { timeoutMs: 50 }));
});
