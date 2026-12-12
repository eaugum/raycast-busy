import { Cache } from "@raycast/api";
import { BUSY_API_URL, FIREBASE_TOKEN_URL, Office, getLogin, getOffices } from "./config";

const cache = new Cache({ namespace: "busy-auth" });
const TOKEN_KEY = "access-token";

export class BusyAuthError extends Error {}

interface CachedToken {
  token: string;
  expiresAt: number;
  /** Which refresh token produced it, so a changed preference invalidates the cache. */
  source: string;
}

async function getAccessToken(force = false): Promise<string> {
  const { refreshToken, apiKey } = getLogin();
  const source = refreshToken.slice(-12);

  if (!force) {
    const cached = cache.get(TOKEN_KEY);
    if (cached) {
      const parsed = JSON.parse(cached) as CachedToken;
      if (parsed.source === source && parsed.expiresAt > Date.now() + 60_000) return parsed.token;
    }
  }

  const response = await fetch(`${FIREBASE_TOKEN_URL}?key=${encodeURIComponent(apiKey)}`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "*/*" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken }).toString(),
  });
  if (response.status === 400 || response.status === 401) {
    throw new BusyAuthError("Busy login expired. Copy your login from app.busy.no again (see README).");
  }
  if (!response.ok) throw new Error(`Could not log in to Busy (${response.status}).`);
  const json = (await response.json()) as { access_token: string; expires_in?: string };
  const expiresIn = Number(json.expires_in ?? 3600) * 1000;
  cache.set(TOKEN_KEY, JSON.stringify({ token: json.access_token, expiresAt: Date.now() + expiresIn, source }));
  return json.access_token;
}

async function request<T>(path: string, init: { method?: string; body?: unknown } = {}, retried = false): Promise<T> {
  const token = await getAccessToken(retried);
  const response = await fetch(`${BUSY_API_URL}${path}`, {
    method: init.method ?? "GET",
    headers: {
      accept: "application/json",
      "accept-language": "no",
      authorization: token,
      "content-type": "application/json",
      "cache-control": "no-cache",
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (response.status === 401 && !retried) return request<T>(path, init, true);
  if (!response.ok) {
    throw new Error(`Busy answered ${response.status} on ${init.method ?? "GET"} ${path}`);
  }
  const text = await response.text();
  return (text ? JSON.parse(text) : null) as T;
}

/** A user as returned by /workspaces/{id}/users. Only displayName, id and active are relied on. */
export interface BusyApiUser {
  id: number | string;
  displayName?: string;
  active?: boolean;
  [key: string]: unknown;
}

interface AccountMe {
  lastActiveUserObject?: { id: number | string; workspace?: { id: number | string; name?: string } };
}

/** The office that is active in Busy right now (shared with the browser). */
export async function fetchActiveOffice(): Promise<Office | undefined> {
  const me = await request<AccountMe>("/accounts/me?expand=lastActiveUser.workspace.partner");
  const workspaceId = me?.lastActiveUserObject?.workspace?.id;
  if (workspaceId === undefined) return undefined;
  return getOffices().find((o) => o.id === String(workspaceId));
}

/** Makes `office` the active Busy workspace. Returns false when it already was. */
export async function switchToOffice(office: Office): Promise<boolean> {
  const active = await fetchActiveOffice();
  if (active?.id === office.id) return false;
  await request("/accounts/me", { method: "PATCH", body: { lastActiveUserId: office.myUserId } });
  // Busy needs a moment before the new workspace is served.
  await new Promise((resolve) => setTimeout(resolve, 500));
  return true;
}

/** Users of a workspace. Busy only serves this for the active workspace. */
export async function fetchWorkspaceUsers(officeId: string): Promise<BusyApiUser[]> {
  const raw = await request<unknown>(`/workspaces/${officeId}/users`);
  if (Array.isArray(raw)) return raw as BusyApiUser[];
  if (raw && typeof raw === "object") {
    for (const key of ["users", "data", "items"]) {
      const inner = (raw as Record<string, unknown>)[key];
      if (Array.isArray(inner)) return inner as BusyApiUser[];
    }
  }
  return [];
}
