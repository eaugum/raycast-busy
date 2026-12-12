import { Toast, open, showHUD, showToast } from "@raycast/api";
import { fetchActiveOffice, fetchWorkspaceUsers, switchToOffice } from "./api";
import { Office, timelineUrl } from "./config";
import { adoptLegacyOffice } from "./legacy-offices";
import { chooseMembership } from "./membership";
import { ensureOffices, getOffices, officeByName, syncOffices } from "./offices";
import {
  Database,
  Membership,
  Person,
  getDefaultOffice,
  loadDatabase,
  mergeOfficeUsers,
  nowIso,
  recordChanges,
  setDefaultOffice,
  stableHash,
  updateDatabase,
} from "./store";

/** Asks Busy which office is active and remembers it for offline use. */
export async function getActiveOffice(): Promise<Office | undefined> {
  const office = await fetchActiveOffice();
  if (office) {
    await updateDatabase((db) => {
      db.lastActiveOffice = office.name;
    });
  }
  return office;
}

export async function switchOffice(office: Office): Promise<boolean> {
  const switched = await switchToOffice(office);
  await updateDatabase((db) => {
    db.lastActiveOffice = office.name;
  });
  return switched;
}

/**
 * The default office, picked on first need when none is saved and you have several:
 * the active office, once, with a toast saying where to change it.
 */
export async function ensureDefaultOffice(activeId?: string): Promise<Office | undefined> {
  const offices = await ensureOffices();
  const db = await loadDatabase();
  const office = getDefaultOffice(db, offices, activeId);
  if (!office || offices.length < 2 || offices.some((o) => o.id === db.defaultOfficeId)) return office;

  await updateDatabase((d) => {
    setDefaultOffice(d, office.id);
    d.defaultOfficeNotified = true;
  });
  if (!db.defaultOfficeNotified) {
    await showToast({
      style: Toast.Style.Success,
      title: `Default office set to ${office.name}. Change it in Switch Busy Workspace.`,
    });
  }
  return office;
}

async function applyOfficeUsers(office: Office, offices: Office[]): Promise<number> {
  const users = await fetchWorkspaceUsers(office.id);
  let count = 0;
  await updateDatabase(async (db) => {
    adoptLegacyOffice(
      db,
      office,
      users.map((u) => String(u.id)),
      offices.filter((o) => o.id !== office.id).map((o) => o.name),
      stableHash,
    );
    db.offices[office.name] = mergeOfficeUsers(db.offices[office.name], users);
    db.refreshedAt[office.name] = nowIso();
    db.lastActiveOffice = office.name;
    count = Object.keys(db.offices[office.name]).length;
    await recordChanges(db);
  });
  return count;
}

/**
 * Fetches users of the office that is active right now. Needs no workspace switch,
 * so the search runs it every time it opens to keep that office live.
 */
export async function refreshActiveOffice(): Promise<Office | undefined> {
  const office = await fetchActiveOffice();
  if (!office) return undefined;
  syncOffices().catch((error) => console.error("Could not update offices", error));
  await ensureDefaultOffice(office.id);
  await applyOfficeUsers(office, getOffices());
  return office;
}

/**
 * Fetches users from every office. Busy only lists users for the active workspace,
 * so this switches through each office and goes back to the one you started in.
 */
export async function refreshAllOffices(onProgress?: (message: string) => void): Promise<{
  total: number;
  failed: string[];
}> {
  const offices = await syncOffices();
  const startOffice = await fetchActiveOffice();
  const ordered = startOffice
    ? [...offices.filter((o) => o.id !== startOffice.id), startOffice] // finish where we started
    : offices;

  let total = 0;
  const failed: string[] = [];
  for (const [index, office] of ordered.entries()) {
    onProgress?.(`${office.name} (${index + 1}/${ordered.length})`);
    try {
      await switchToOffice(office);
      total += await applyOfficeUsers(office, offices);
    } catch (error) {
      console.error(`Refresh failed for ${office.name}`, error);
      failed.push(office.name);
    }
  }
  const names = new Set(offices.map((o) => o.name));
  const orphaned = Object.keys((await loadDatabase()).offices).filter((name) => !names.has(name));
  if (orphaned.length) console.warn(`Legacy office keys match no Busy workspace: ${orphaned.join(", ")}`);
  if (!startOffice && ordered.length) {
    await updateDatabase((db) => {
      db.lastActiveOffice = ordered[ordered.length - 1].name;
    });
  }
  return { total, failed };
}

/** The membership to open: default office, then the active office, then the first. */
export function preferredMembership(person: Person, db?: Database, activeOfficeId?: string): Membership {
  const defaultId = db ? getDefaultOffice(db, getOffices(), activeOfficeId)?.id : undefined;
  const candidates = person.memberships.map((membership) => ({
    membership,
    officeId: membership.officeId,
    active: membership.user.lifecycle === "active",
  }));
  return chooseMembership(candidates, defaultId, activeOfficeId).membership;
}

/** Opens a timeline, switching Busy to the membership's office first when needed. */
export async function openMembership(membership: Membership): Promise<void> {
  const office = officeByName(membership.office);
  if (!office) {
    await showToast({ style: Toast.Style.Failure, title: `Office "${membership.office}" was not found in Busy` });
    return;
  }
  const toast = await showToast({ style: Toast.Style.Animated, title: `Opening ${membership.name}…` });
  try {
    const switched = await switchOffice(office);
    await open(timelineUrl(office.id, membership.userId));
    toast.hide();
    await showHUD(switched ? `Switched to ${office.name} and opened ${membership.name}` : `Opened ${membership.name}`);
  } catch (error) {
    toast.style = Toast.Style.Failure;
    toast.title = "Could not switch workspace";
    toast.message = String(error instanceof Error ? error.message : error);
    toast.primaryAction = {
      title: "Open Without Switching",
      onAction: () => open(timelineUrl(office.id, membership.userId)),
    };
  }
}

/** "ID / 25602 - Oslo / 2263", the same text the Alfred workflow copied. */
export function idText(membership: Membership): string {
  return `ID / ${membership.userId} - ${membership.office} / ${membership.officeId}`;
}

export function hasData(db: Database): boolean {
  return Object.keys(db.offices).length > 0;
}

/** Refreshes every office with a progress toast. Used by the command and the search action. */
export async function runRefreshAll(): Promise<void> {
  const toast = await showToast({ style: Toast.Style.Animated, title: "Refreshing Busy users…" });
  try {
    const { total, failed } = await refreshAllOffices((message) => {
      toast.message = message;
    });
    if (failed.length) {
      toast.style = Toast.Style.Failure;
      toast.title = `Fetched ${total} users, failed for ${failed.join(", ")}`;
      toast.message = undefined;
    } else {
      toast.style = Toast.Style.Success;
      toast.title = `Fetched ${total} users`;
      toast.message = undefined;
    }
  } catch (error) {
    toast.style = Toast.Style.Failure;
    toast.title = "Refresh failed";
    toast.message = error instanceof Error ? error.message : String(error);
  }
}
