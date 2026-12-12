import { Action, ActionPanel, Detail, Form, Icon, Toast, showToast, useNavigation } from "@raycast/api";
import { existsSync } from "fs";
import { readFile } from "fs/promises";
import { join } from "path";
import { useState } from "react";
import { findAlfredWorkflow, readAlfredSettings, saveSettings } from "./lib/alfred";
import {
  Database,
  Lifecycle,
  OfficeUser,
  emptyDatabase,
  loadDatabase,
  nowIso,
  recordChanges,
  saveDatabase,
} from "./lib/store";

async function readJson<T>(path: string, fallback: T): Promise<T> {
  if (!existsSync(path)) return fallback;
  const text = (await readFile(path, "utf-8")).trim();
  return text ? (JSON.parse(text) as T) : fallback;
}

interface AlfredRow {
  id: string | number;
  active?: boolean;
  lifecycle_status?: string;
  lifecycle_updated_at?: string;
}

async function importFolder(
  folder: string,
  replace: boolean,
): Promise<{ users: number; hidden: number; offices: string | undefined; savedSettings: boolean }> {
  const dataDir = existsSync(join(folder, "data")) ? join(folder, "data") : folder;
  const usersDb = await readJson<Record<string, Record<string, AlfredRow>>>(join(dataDir, "user_database.json"), {});
  if (!Object.keys(usersDb).length) throw new Error(`No user_database.json with users in ${dataDir}`);
  const overrides = await readJson<{ ignore_normalized_names?: string[]; canonical_mappings?: Record<string, string> }>(
    join(dataDir, "duplicate_overrides.json"),
    {},
  );
  const canonical = await readJson<{ canonical_id: string; previous_names?: string[] }[]>(
    join(dataDir, "canonical_users.json"),
    [],
  );

  const db: Database = replace ? emptyDatabase() : await loadDatabase();
  let users = 0;
  let hidden = 0;
  for (const [office, rows] of Object.entries(usersDb)) {
    const target = (db.offices[office.normalize("NFC")] ??= {});
    for (const [name, row] of Object.entries(rows)) {
      const lifecycle = (
        ["active", "inactive", "left"].includes(row.lifecycle_status ?? "") ? row.lifecycle_status : "active"
      ) as Lifecycle;
      // In Alfred, "active: false" on a user Busy still lists meant "excluded from my list".
      const isHidden = lifecycle === "active" && row.active === false;
      const previous = target[name.normalize("NFC")];
      const merged: OfficeUser = {
        id: String(row.id),
        lifecycle,
        lifecycleUpdatedAt: row.lifecycle_updated_at ?? nowIso(),
        hidden: isHidden || previous?.hidden || false,
        reviewed: previous?.reviewed,
        raw: previous?.raw,
      };
      target[name.normalize("NFC")] = merged;
      users++;
      if (merged.hidden) hidden++;
    }
  }
  for (const key of overrides.ignore_normalized_names ?? []) {
    if (!db.overrides.ignoreNormalizedNames.includes(key)) db.overrides.ignoreNormalizedNames.push(key);
  }
  Object.assign(db.overrides.canonicalMappings, overrides.canonical_mappings ?? {});
  for (const row of canonical) {
    if (row.previous_names?.length) {
      db.previousNames[row.canonical_id] = [
        ...new Set([...(db.previousNames[row.canonical_id] ?? []), ...row.previous_names]),
      ].sort();
    }
  }
  await recordChanges(db);
  await saveDatabase(db);
  const settings = readAlfredSettings(folder);
  const savedSettings = Boolean(settings.refreshToken || settings.firebaseApiKey || settings.offices);
  if (savedSettings) saveSettings(Object.fromEntries(Object.entries(settings).filter(([, v]) => v)));
  return { users, hidden, offices: settings.offices, savedSettings };
}

export default function ImportAlfredData() {
  const { push } = useNavigation();
  const [found] = useState(findAlfredWorkflow);
  const [error, setError] = useState<string>();

  async function submit(values: { folder: string[]; replace: boolean }) {
    const folder = values.folder[0];
    if (!folder) {
      setError("Pick the workflow folder");
      return;
    }
    const toast = await showToast({ style: Toast.Style.Animated, title: "Importing…" });
    try {
      const result = await importFolder(folder, values.replace);
      toast.style = Toast.Style.Success;
      toast.title = `Imported ${result.users} users (${result.hidden} hidden)`;
      push(<ImportDone {...result} />);
    } catch (e) {
      toast.style = Toast.Style.Failure;
      toast.title = "Import failed";
      toast.message = e instanceof Error ? e.message : String(e);
    }
  }

  return (
    <Form
      navigationTitle="Import Alfred Busy Data"
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Import" icon={Icon.Download} onSubmit={submit} />
        </ActionPanel>
      }
    >
      <Form.Description text="Imports the user list, hidden users, merge rules and former names from the Alfred workflow. Also copies the Busy login and offices, so the extension preferences can stay empty." />
      <Form.FilePicker
        id="folder"
        title="Workflow Folder"
        allowMultipleSelection={false}
        canChooseDirectories
        canChooseFiles={false}
        defaultValue={found ? [found] : []}
        error={error}
        onChange={() => setError(undefined)}
        info="The folder with info.plist and data/. In Alfred: right-click the workflow → Open in Finder."
      />
      <Form.Checkbox id="replace" label="Replace what is already in Raycast" defaultValue={false} />
    </Form>
  );
}

function ImportDone({
  users,
  hidden,
  offices,
  savedSettings,
}: {
  users: number;
  hidden: number;
  offices?: string;
  savedSettings: boolean;
}) {
  const lines = [`# Import done`, `Imported **${users}** users, of which **${hidden}** are hidden.`];
  if (savedSettings) lines.push("Busy login and offices were copied from Alfred.");
  if (offices) lines.push(`Offices: \`${offices}\``);
  return <Detail markdown={lines.join("\n\n")} />;
}
