import { environment } from "@raycast/api";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "fs";
import { homedir } from "os";
import { join } from "path";

const BUNDLE_ID = "com.github.eaugum.alfred_busy-integration";

export interface Settings {
  refreshToken: string;
  firebaseApiKey: string;
  /** Same format as the Offices preference: "Oslo=2263:25602, Riga=2642:25603" */
  offices: string;
}

/** Where the Alfred workflow may live: Alfred's default folder, then the downloaded copy. */
export function findAlfredWorkflow(): string | undefined {
  const root = join(homedir(), "Library/Application Support/Alfred/Alfred.alfredpreferences/workflows");
  if (existsSync(root)) {
    for (const dir of readdirSync(root)) {
      const plist = join(root, dir, "info.plist");
      try {
        if (existsSync(plist) && readFileSync(plist, "utf-8").includes(BUNDLE_ID)) return join(root, dir);
      } catch {
        // unreadable folder, skip
      }
    }
  }
  const downloaded = join(homedir(), "Downloads/Alfred-Busy");
  if (existsSync(join(downloaded, "prefs.plist"))) return downloaded;
  return undefined;
}

/** Reads token, API key and offices from the workflow's prefs.plist (XML). */
export function readAlfredSettings(folder: string): Partial<Settings> {
  const path = join(folder, "prefs.plist");
  if (!existsSync(path)) return {};
  const xml = readFileSync(path, "utf-8");
  const values: Record<string, string> = {};
  for (const m of xml.matchAll(/<key>([A-Z0-9_]+)<\/key>\s*<string>([^<]*)<\/string>/g)) values[m[1]] = m[2].trim();

  const offices = [1, 2, 3, 4, 5, 6, 7, 8, 9]
    .filter((i) => values[`OFFICE_${i}_NAME`] && values[`OFFICE_${i}_ID`] && values[`OFFICE_${i}_USER_ID`])
    .map((i) => `${values[`OFFICE_${i}_NAME`]}=${values[`OFFICE_${i}_ID`]}:${values[`OFFICE_${i}_USER_ID`]}`)
    .join(", ");

  // The workflow's own placeholders mean "not set".
  const real = (key: string) => (values[key] && values[key] !== key ? values[key] : undefined);
  return {
    refreshToken: real("BUSY_REFRESH_TOKEN"),
    firebaseApiKey: real("FIREBASE_API_KEY"),
    offices: offices || undefined,
  };
}

const SETTINGS_FILE = () => join(environment.supportPath, "settings.json");

export function loadSavedSettings(): Partial<Settings> {
  try {
    return JSON.parse(readFileSync(SETTINGS_FILE(), "utf-8")) as Partial<Settings>;
  } catch {
    return {};
  }
}

/** Saves settings readable only by you, so they survive removing the Alfred workflow. */
export function saveSettings(settings: Partial<Settings>): void {
  mkdirSync(environment.supportPath, { recursive: true });
  writeFileSync(SETTINGS_FILE(), JSON.stringify({ ...loadSavedSettings(), ...settings }, null, 2), { mode: 0o600 });
  chmodSync(SETTINGS_FILE(), 0o600);
}

/** Saved settings, filled in from the Alfred workflow the first time. */
export function getFallbackSettings(): Partial<Settings> {
  const saved = loadSavedSettings();
  if (saved.refreshToken && saved.firebaseApiKey && saved.offices) return saved;
  const folder = findAlfredWorkflow();
  if (!folder) return saved;
  const fromAlfred = readAlfredSettings(folder);
  const merged = { ...fromAlfred, ...Object.fromEntries(Object.entries(saved).filter(([, v]) => v)) };
  saveSettings(merged);
  return merged;
}
