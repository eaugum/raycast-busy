import type { Office } from "./config";

export interface RefreshLoopDeps {
  switchTo(office: Office): Promise<void>;
  fetchOffice(office: Office): Promise<void>;
  onError(office: Office, error: unknown): void;
  /** Called before each office, for progress messages. */
  onStart?(office: Office, index: number, total: number): void;
}

/**
 * Switches to each office and fetches it. A failing office does not stop the others.
 * The default office goes last, and Busy is switched back to it at the end even when
 * something failed. Returns the names of offices that failed.
 */
export async function runRefreshLoop(offices: Office[], defaultId: string, deps: RefreshLoopDeps): Promise<string[]> {
  const home = offices.find((o) => o.id === defaultId);
  const ordered = home ? [...offices.filter((o) => o !== home), home] : offices;
  const failed: string[] = [];
  try {
    for (const [index, office] of ordered.entries()) {
      deps.onStart?.(office, index, ordered.length);
      try {
        await deps.switchTo(office);
        await deps.fetchOffice(office);
      } catch (error) {
        deps.onError(office, error);
        failed.push(office.name);
      }
    }
  } finally {
    if (home) await deps.switchTo(home);
  }
  return failed;
}
