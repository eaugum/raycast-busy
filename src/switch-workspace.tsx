import { Action, ActionPanel, Color, Icon, List, Toast, open, popToRoot, showHUD, showToast } from "@raycast/api";
import { usePromise } from "@raycast/utils";
import { getActiveOffice, switchOffice } from "./lib/busy";
import { BUSY_APP_URL, Office, getOffices, timelineUrl } from "./lib/config";

export default function SwitchWorkspace() {
  const { data: active, isLoading, error, revalidate } = usePromise(getActiveOffice);
  const offices = [...getOffices()].sort(
    (a, b) => Number(b.id === active?.id) - Number(a.id === active?.id) || a.name.localeCompare(b.name, "nb"),
  );

  async function switchTo(office: Office, openAfter: boolean) {
    const toast = await showToast({ style: Toast.Style.Animated, title: `Switching to ${office.name}…` });
    try {
      await switchOffice(office);
      if (openAfter) await open(BUSY_APP_URL);
      toast.hide();
      await showHUD(`Busy workspace: ${office.name}`);
      await popToRoot();
    } catch (e) {
      toast.style = Toast.Style.Failure;
      toast.title = "Could not switch workspace";
      toast.message = e instanceof Error ? e.message : String(e);
      revalidate();
    }
  }

  return (
    <List isLoading={isLoading} searchBarPlaceholder="Switch Busy workspace…">
      {error && <List.EmptyView icon={Icon.Warning} title="Could not reach Busy" description={error.message} />}
      {offices.map((office) => {
        const isActive = office.id === active?.id;
        return (
          <List.Item
            key={office.id}
            title={office.name}
            icon={isActive ? { source: Icon.CheckCircle, tintColor: Color.Green } : Icon.Building}
            subtitle={`Workspace ${office.id} · your user ${office.myUserId}`}
            accessories={isActive ? [{ tag: { value: "Active", color: Color.Green } }] : []}
            actions={
              <ActionPanel>
                {!isActive && (
                  <Action title="Switch Workspace" icon={Icon.Switch} onAction={() => switchTo(office, false)} />
                )}
                <Action title="Switch and Open Busy" icon={Icon.Globe} onAction={() => switchTo(office, true)} />
                <Action
                  title="Switch and Open My Profile"
                  icon={Icon.PersonCircle}
                  onAction={async () => {
                    await switchOffice(office);
                    await open(timelineUrl(office.id, office.myUserId));
                    await popToRoot();
                  }}
                />
                <Action.CopyToClipboard title="Copy Office ID" content={`ID / ${office.id}`} />
              </ActionPanel>
            }
          />
        );
      })}
    </List>
  );
}
