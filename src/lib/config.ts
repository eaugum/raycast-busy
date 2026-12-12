import { getPreferenceValues } from "@raycast/api";
import { getFallbackSettings } from "./alfred";

export const BUSY_APP_URL = "https://app.busy.no";
export const BUSY_API_URL = "https://app.busy.no/api/v1";
export const FIREBASE_TOKEN_URL = "https://securetoken.googleapis.com/v1/token";

export interface Office {
  name: string;
  /** Busy workspace ID */
  id: string;
  /** Your own user ID in this workspace */
  myUserId: string;
}

interface Preferences {
  refreshToken: string;
  firebaseApiKey: string;
  offices: string;
}

/**
 * Raycast preferences win. Empty ones fall back to settings saved from the
 * Alfred workflow's prefs.plist, so nothing has to be typed in twice.
 */
export function preferences(): Preferences {
  const prefs = getPreferenceValues<Partial<Preferences>>();
  const needsFallback = !prefs.refreshToken?.trim() || !prefs.firebaseApiKey?.trim() || !prefs.offices?.trim();
  const fallback = needsFallback ? getFallbackSettings() : {};
  const pick = (key: keyof Preferences) => prefs[key]?.trim() || fallback[key]?.trim() || "";
  const result = {
    refreshToken: pick("refreshToken"),
    firebaseApiKey: pick("firebaseApiKey"),
    offices: pick("offices"),
  };
  if (!result.refreshToken || !result.firebaseApiKey) {
    throw new Error("Busy login is missing. Run Import Alfred Busy Data or fill in the extension preferences.");
  }
  return result;
}

/**
 * Parses "Oslo=2263:25602, Riga=2642:25603" into offices.
 * Throws with a readable message when an entry is malformed.
 */
export function parseOffices(raw: string): Office[] {
  const offices: Office[] = [];
  for (const entry of raw.split(/[,;\n]/)) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const match = trimmed.match(/^(.+?)\s*=\s*(\d+)\s*:\s*(\d+)$/);
    if (!match) {
      throw new Error(`Could not read office "${trimmed}". Use Name=WorkspaceID:YourUserID.`);
    }
    offices.push({ name: match[1].trim().normalize("NFC"), id: match[2], myUserId: match[3] });
  }
  if (offices.length === 0) throw new Error("No offices configured. Add them in the extension preferences.");
  return offices;
}

export function getOffices(): Office[] {
  const fromPrefs = getPreferenceValues<Partial<Preferences>>().offices?.trim();
  return parseOffices(fromPrefs || getFallbackSettings().offices || "");
}

export function officeByName(name: string): Office | undefined {
  const lower = name.toLowerCase();
  return getOffices().find((o) => o.name.toLowerCase() === lower);
}

export function officeById(id: string | number): Office | undefined {
  return getOffices().find((o) => o.id === String(id));
}

export function timelineUrl(officeId: string, userId: string): string {
  return `${BUSY_APP_URL}/timeline/${officeId}/users/${userId}`;
}
