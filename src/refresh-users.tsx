import { runRefreshAll } from "./lib/busy";

export default async function RefreshUsers() {
  await runRefreshAll();
}
