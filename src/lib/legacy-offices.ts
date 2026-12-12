import type { Database } from "./store";

/**
 * Older databases are keyed by the office names typed into preferences ("Oslo")
 * while offices now carry Busy's own workspace names ("TRY Dig"). When an office
 * has no rows under its name, this finds the old key that holds the same people
 * and renames it, so hidden users and merge rules are kept.
 *
 * A key matches when its rows were fetched from the office's workspace
 * (`raw.workspaceId`) or most of its user IDs are in `apiUserIds` (user IDs are
 * unique across Busy). Returns the old key that was renamed, if any.
 */
export function adoptLegacyOffice(
  db: Database,
  office: { name: string; id: string },
  apiUserIds: string[],
  otherOfficeNames: string[],
  hash: (value: string, prefix: string) => string,
): string | undefined {
  if (db.offices[office.name]) return undefined;
  const taken = new Set(otherOfficeNames);
  const fetched = new Set(apiUserIds);

  let best: { key: string; score: number } | undefined;
  for (const [key, users] of Object.entries(db.offices)) {
    if (taken.has(key)) continue;
    const rows = Object.values(users);
    if (rows.length === 0) continue;
    const fromWorkspace = rows.filter((r) => String(r.raw?.workspaceId ?? "") === office.id).length;
    const shared = rows.filter((r) => fetched.has(r.id)).length;
    const score = Math.max(fromWorkspace, shared) / rows.length;
    if (score >= 0.5 && (!best || score > best.score)) best = { key, score };
  }
  if (!best) return undefined;

  renameOffice(db, best.key, office.name, hash);
  return best.key;
}

function renameOffice(db: Database, from: string, to: string, hash: (value: string, prefix: string) => string): void {
  const rows = db.offices[from];
  db.offices[to] = rows;
  delete db.offices[from];
  if (db.refreshedAt[from] !== undefined) {
    db.refreshedAt[to] = db.refreshedAt[from];
    delete db.refreshedAt[from];
  }
  if (db.lastActiveOffice === from) db.lastActiveOffice = to;

  // "Office:Name" merge rules.
  for (const key of Object.keys(db.overrides.canonicalMappings)) {
    if (!key.startsWith(`${from}:`)) continue;
    db.overrides.canonicalMappings[`${to}:${key.slice(from.length + 1)}`] = db.overrides.canonicalMappings[key];
    delete db.overrides.canonicalMappings[key];
  }

  // "Office:userId" memberships in the change-log snapshot.
  for (const entry of Object.values(db.snapshot)) {
    entry.memberships = entry.memberships.map((m) =>
      m.startsWith(`${from}:`) ? `${to}:${m.slice(from.length + 1)}` : m,
    );
  }

  // People who exist in one office get an ID from the office name: move what hangs on it.
  const changed: Record<string, string> = {};
  for (const row of Object.values(rows)) {
    changed[hash(`${from}:${row.id}`, "canon_")] = hash(`${to}:${row.id}`, "canon_");
  }
  for (const record of [db.previousNames, db.overrides.displayNames, db.snapshot] as Record<string, unknown>[]) {
    for (const [oldId, newId] of Object.entries(changed)) {
      if (!(oldId in record)) continue;
      record[newId] = record[oldId];
      delete record[oldId];
    }
  }
  for (const [key, value] of Object.entries(db.overrides.canonicalMappings)) {
    if (value in changed) db.overrides.canonicalMappings[key] = changed[value];
  }
}
