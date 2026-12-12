import { Toast, closeMainWindow, open, showHUD, showToast } from "@raycast/api";
import { getActiveOffice } from "./lib/busy";
import { officeByName, timelineUrl } from "./lib/config";
import { loadDatabase } from "./lib/store";

export default async function OpenMyProfile() {
  let office;
  try {
    office = await getActiveOffice();
  } catch (error) {
    console.error(error);
    // Offline or token problem: fall back to the office we last saw.
    const db = await loadDatabase();
    office = db.lastActiveOffice ? officeByName(db.lastActiveOffice) : undefined;
  }
  if (!office) {
    await showToast({
      style: Toast.Style.Failure,
      title: "Could not tell which office is active",
      message: "Check that the active Busy workspace is listed under Offices in preferences.",
    });
    return;
  }
  await closeMainWindow();
  await open(timelineUrl(office.id, office.myUserId));
  await showHUD(`Opened your profile in ${office.name}`);
}
