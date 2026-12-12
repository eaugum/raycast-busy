import {
  Action,
  ActionPanel,
  Color,
  Icon,
  Keyboard,
  List,
  Toast,
  confirmAlert,
  open,
  showToast,
  useNavigation,
} from "@raycast/api";
import { usePromise } from "@raycast/utils";
import { useEffect, useMemo, useState } from "react";
import { timelineUrl } from "./lib/config";
import { getOffices, officeByName } from "./lib/offices";
import {
  hasData,
  idText,
  markUsed,
  openMembership,
  preferredMembership,
  refreshActiveOffice,
  refreshAll,
} from "./lib/busy";
import {
  Database,
  Membership,
  Person,
  buildPeople,
  changeOfficeUser,
  loadDatabase,
  normalizeName,
  updateDatabase,
} from "./lib/store";
import AddUser from "./add-user";

type Filter = "active" | "all" | "hidden" | "gone" | `office:${string}`;

const LIFECYCLE_COLOR: Record<string, Color> = {
  active: Color.Green,
  inactive: Color.Orange,
  left: Color.Red,
  unknown: Color.SecondaryText,
};

export default function SearchUsers() {
  useEffect(markUsed, []);
  const [filter, setFilter] = useState<Filter>("active");
  const [showDetail, setShowDetail] = useState(false);
  const { data: db, isLoading, revalidate, mutate } = usePromise(loadDatabase);

  // Keep the active office live: fetch its users every time the search opens.
  const live = usePromise(refreshActiveOffice, [], {
    onData: () => {
      revalidate();
    },
    onError: (error) => console.error(error),
  });
  const activeOffice = live.data?.name ?? db?.lastActiveOffice;
  const activeOfficeId = live.data?.id ?? (activeOffice ? officeByName(activeOffice)?.id : undefined);

  const people = useMemo(() => (db ? buildPeople(db) : []), [db]);
  const visible = useMemo(() => filterPeople(people, filter), [people, filter]);
  const mine = visible.filter((p) => p.isMe);
  const others = visible.filter((p) => !p.isMe);

  async function change(run: (db: Database) => void, message: string) {
    await mutate(updateDatabase(run), { shouldRevalidateAfter: false });
    await showToast({ style: Toast.Style.Success, title: message });
  }

  const shared = { db, activeOffice, activeOfficeId, showDetail, setShowDetail, change, reload: revalidate, people };

  return (
    <List
      isLoading={isLoading || live.isLoading}
      isShowingDetail={showDetail && visible.length > 0}
      searchBarPlaceholder="Search people in Busy…"
      searchBarAccessory={<FilterDropdown onChange={setFilter} />}
    >
      {db && !hasData(db) ? (
        <List.EmptyView
          icon={Icon.TwoPeople}
          title="No users yet"
          description="Refresh to fetch users from every office."
          actions={
            <ActionPanel>
              <RefreshAllAction onDone={revalidate} />
            </ActionPanel>
          }
        />
      ) : (
        <List.EmptyView icon={Icon.MagnifyingGlass} title="Name not found" />
      )}
      {mine.length > 0 && (
        <List.Section title="Me">
          {mine.map((person) => (
            <PersonItem key={person.id} person={person} {...shared} />
          ))}
        </List.Section>
      )}
      <List.Section title="People" subtitle={String(others.length)}>
        {others.map((person) => (
          <PersonItem key={person.id} person={person} {...shared} />
        ))}
      </List.Section>
    </List>
  );
}

function filterPeople(people: Person[], filter: Filter): Person[] {
  switch (filter) {
    case "active":
      return people.filter((p) => p.isVisible || p.isMe);
    case "all":
      return people;
    case "hidden":
      return people.filter((p) => p.memberships.some((m) => m.user.hidden));
    case "gone":
      return people.filter((p) => p.memberships.every((m) => m.user.lifecycle !== "active"));
    default: {
      const office = filter.slice("office:".length);
      return people.filter((p) =>
        p.memberships.some((m) => m.office === office && m.user.lifecycle === "active" && !m.user.hidden),
      );
    }
  }
}

function FilterDropdown({ onChange }: { onChange: (f: Filter) => void }) {
  return (
    <List.Dropdown tooltip="Show" storeValue onChange={(v) => onChange(v as Filter)}>
      <List.Dropdown.Section>
        <List.Dropdown.Item title="Active" value="active" icon={Icon.Person} />
        <List.Dropdown.Item title="Everyone" value="all" icon={Icon.TwoPeople} />
        <List.Dropdown.Item title="Hidden by Me" value="hidden" icon={Icon.EyeDisabled} />
        <List.Dropdown.Item title="Inactive or Left" value="gone" icon={Icon.PersonLines} />
      </List.Dropdown.Section>
      <List.Dropdown.Section title="Office">
        {getOffices().map((o) => (
          <List.Dropdown.Item key={o.id} title={o.name} value={`office:${o.name}`} icon={Icon.Building} />
        ))}
      </List.Dropdown.Section>
    </List.Dropdown>
  );
}

interface ItemProps {
  person: Person;
  db?: Database;
  people: Person[];
  activeOffice?: string;
  activeOfficeId?: string;
  showDetail: boolean;
  setShowDetail: (fn: (v: boolean) => boolean) => void;
  change: (run: (db: Database) => void, message: string) => Promise<void>;
  reload: () => void;
}

function PersonItem({
  person,
  db,
  people,
  activeOffice,
  activeOfficeId,
  showDetail,
  setShowDetail,
  change,
  reload,
}: ItemProps) {
  const main = preferredMembership(person, db, activeOfficeId);
  const isHidden = person.memberships.every((m) => m.user.hidden);
  const isMerged = person.memberships.some((m) => db?.overrides.canonicalMappings[`${m.office}:${m.name}`]);

  const accessories: List.Item.Accessory[] = showDetail
    ? []
    : [
        ...person.memberships.map((m) => ({
          tag: {
            value: m.office,
            color:
              m.user.lifecycle !== "active"
                ? LIFECYCLE_COLOR[m.user.lifecycle]
                : m.office === activeOffice
                  ? Color.Green
                  : undefined,
          },
          tooltip: `${m.office}: user ${m.userId} · ${m.user.lifecycle}${m.user.hidden ? " · hidden" : ""}`,
        })),
        ...(isHidden ? [{ icon: Icon.EyeDisabled, tooltip: "Hidden by you" }] : []),
      ];

  return (
    <List.Item
      title={person.displayName}
      subtitle={person.previousNames.length ? `formerly ${person.previousNames.join(", ")}` : undefined}
      icon={person.isMe ? Icon.PersonCircle : Icon.Person}
      keywords={[...person.previousNames, ...person.sourceNames, ...person.memberships.map((m) => m.userId)]}
      accessories={accessories}
      detail={<PersonDetail person={person} activeOffice={activeOffice} activeOfficeId={activeOfficeId} db={db} />}
      actions={
        <ActionPanel>
          <ActionPanel.Section>
            <Action
              title={main.office === activeOffice ? "Open in Busy" : `Switch to ${main.office} and Open`}
              icon={Icon.Calendar}
              onAction={() => openMembership(main)}
            />
            {person.memberships.length > 1 && (
              <ActionPanel.Submenu
                title="Open in Office…"
                icon={Icon.Building}
                shortcut={Keyboard.Shortcut.Common.Open}
              >
                {person.memberships.map((m) => (
                  <Action
                    key={`${m.office}:${m.userId}`}
                    title={`${m.office} (${m.userId})`}
                    icon={m.office === activeOffice ? Icon.CheckCircle : Icon.Building}
                    onAction={() => openMembership(m)}
                  />
                ))}
              </ActionPanel.Submenu>
            )}
            <Action.OpenInBrowser
              title="Open Without Switching Workspace"
              url={timelineUrl(main.officeId, main.userId)}
              shortcut={{ modifiers: ["opt"], key: "enter" }}
            />
            <Action
              title={showDetail ? "Hide Details" : "Show Details"}
              icon={Icon.Sidebar}
              shortcut={{ modifiers: ["cmd"], key: "d" }}
              onAction={() => setShowDetail((v) => !v)}
            />
          </ActionPanel.Section>
          <ActionPanel.Section title="Copy">
            <Action.CopyToClipboard title="Copy IDs" content={idText(main)} shortcut={Keyboard.Shortcut.Common.Copy} />
            <Action.CopyToClipboard title="Copy User ID" content={main.userId} />
            <Action.CopyToClipboard
              title="Copy Timeline URL"
              content={timelineUrl(main.officeId, main.userId)}
              shortcut={{ modifiers: ["cmd", "shift"], key: "u" }}
            />
            <Action.CopyToClipboard
              title="Copy Name"
              content={person.displayName}
              shortcut={Keyboard.Shortcut.Common.CopyName}
            />
          </ActionPanel.Section>
          <ActionPanel.Section title="Local List">
            {!person.isMe &&
              (isHidden ? (
                <Action
                  title="Show in List Again"
                  icon={Icon.Eye}
                  shortcut={{ modifiers: ["ctrl"], key: "h" }}
                  onAction={() => change((d) => setHidden(d, person, false), `${person.displayName} is shown again`)}
                />
              ) : (
                <Action
                  title="Hide from List"
                  icon={Icon.EyeDisabled}
                  shortcut={{ modifiers: ["ctrl"], key: "h" }}
                  onAction={() =>
                    change((d) => setHidden(d, person, true), `${person.displayName} is hidden (Busy is unchanged)`)
                  }
                />
              ))}
            <Action.Push
              title="Merge with…"
              icon={Icon.Link}
              shortcut={{ modifiers: ["cmd", "shift"], key: "m" }}
              target={<MergePicker source={person} people={people} change={change} />}
            />
            {isMerged && (
              <Action
                title="Undo Merge"
                icon={Icon.Undo}
                onAction={() =>
                  change((d) => {
                    for (const m of person.memberships) delete d.overrides.canonicalMappings[`${m.office}:${m.name}`];
                  }, "Merge undone")
                }
              />
            )}
            {person.duplicateGroupId && (
              <Action
                title="Not the Same Person"
                icon={Icon.PersonLines}
                onAction={() =>
                  change((d) => {
                    const key = normalizeName(person.sourceNames[0]);
                    if (!d.overrides.ignoreNormalizedNames.includes(key)) d.overrides.ignoreNormalizedNames.push(key);
                  }, "Kept as separate people")
                }
              />
            )}
          </ActionPanel.Section>
          <ActionPanel.Section>
            <RefreshAllAction onDone={reload} />
            <Action.Push
              title="Add User Manually"
              icon={Icon.AddPerson}
              shortcut={Keyboard.Shortcut.Common.New}
              target={<AddUser onAdded={reload} />}
            />
            <Action title="Open Busy" icon={Icon.Globe} onAction={() => open("https://app.busy.no")} />
          </ActionPanel.Section>
        </ActionPanel>
      }
    />
  );
}

function setHidden(db: Database, person: Person, hidden: boolean) {
  for (const m of person.memberships) {
    changeOfficeUser(db, m.office, m.userId, (u) => {
      u.hidden = hidden;
    });
  }
}

function MergePicker({ source, people, change }: { source: Person; people: Person[]; change: ItemProps["change"] }) {
  const { pop } = useNavigation();
  return (
    <List
      navigationTitle={`Merge ${source.displayName} with…`}
      searchBarPlaceholder="Find the same person in another office…"
    >
      {people
        .filter((p) => p.id !== source.id)
        .map((target) => (
          <List.Item
            key={target.id}
            title={target.displayName}
            icon={Icon.Person}
            accessories={target.memberships.map((m) => ({ tag: m.office }))}
            actions={
              <ActionPanel>
                <Action
                  title={`Merge into ${target.displayName}`}
                  icon={Icon.Link}
                  onAction={async () => {
                    const confirmed = await confirmAlert({
                      title: `Merge ${source.displayName} into ${target.displayName}?`,
                      message: "They will show as one person with both offices. You can undo this later.",
                    });
                    if (!confirmed) return;
                    await change((d) => {
                      for (const m of [...source.memberships, ...target.memberships]) {
                        d.overrides.canonicalMappings[`${m.office}:${m.name}`] = target.id;
                      }
                    }, `Merged into ${target.displayName}`);
                    pop();
                  }}
                />
              </ActionPanel>
            }
          />
        ))}
    </List>
  );
}

function RefreshAllAction({ onDone }: { onDone: () => void }) {
  return (
    <Action
      title="Refresh Users from All Offices"
      icon={Icon.ArrowClockwise}
      shortcut={Keyboard.Shortcut.Common.Refresh}
      onAction={async () => {
        await refreshAll({ background: false });
        onDone();
      }}
    />
  );
}

const RAW_LABELS: Record<string, string> = {
  email: "Email",
  phone: "Phone",
  phoneNumber: "Phone",
  mobile: "Mobile",
  title: "Title",
  jobTitle: "Title",
  position: "Position",
  role: "Role",
  employeeCode: "Employee Code",
  startDate: "Start Date",
  endDate: "End Date",
  isAdmin: "Admin",
};
const RAW_SKIP = new Set(["id", "displayName", "active", "workspaceId", "accountId"]);

function PersonDetail({
  person,
  activeOffice,
  activeOfficeId,
  db,
}: {
  person: Person;
  activeOffice?: string;
  activeOfficeId?: string;
  db?: Database;
}) {
  const main = preferredMembership(person, db, activeOfficeId);
  const raw = main.user.raw ?? {};
  const known = Object.entries(raw).filter(([k]) => RAW_LABELS[k]);
  const other = Object.entries(raw).filter(([k]) => !RAW_LABELS[k] && !RAW_SKIP.has(k));
  const email = typeof raw.email === "string" ? raw.email : undefined;
  const refreshed = db?.refreshedAt[main.office];

  return (
    <List.Item.Detail
      markdown={`## ${person.displayName}${person.isMe ? " (you)" : ""}`}
      metadata={
        <List.Item.Detail.Metadata>
          {person.memberships.map((m) => (
            <MembershipRow key={`${m.office}:${m.userId}`} membership={m} isActive={m.office === activeOffice} />
          ))}
          {person.previousNames.length > 0 && (
            <List.Item.Detail.Metadata.Label title="Former Names" text={person.previousNames.join(", ")} />
          )}
          {person.duplicateGroupId && (
            <List.Item.Detail.Metadata.Label title="Matched by" text="Same name in several offices" icon={Icon.Link} />
          )}
          {person.hasNameConflict && (
            <List.Item.Detail.Metadata.Label
              title="Merged Names"
              text={person.sourceNames.join(" / ")}
              icon={Icon.Warning}
            />
          )}
          <List.Item.Detail.Metadata.Separator />
          {email && <List.Item.Detail.Metadata.Link title="Email" text={email} target={`mailto:${email}`} />}
          {known
            .filter(([k]) => k !== "email")
            .map(([k, v]) => (
              <List.Item.Detail.Metadata.Label key={k} title={RAW_LABELS[k]} text={formatValue(v)} />
            ))}
          {other.map(([k, v]) => (
            <List.Item.Detail.Metadata.Label key={k} title={k} text={formatValue(v)} />
          ))}
          <List.Item.Detail.Metadata.Separator />
          <List.Item.Detail.Metadata.Label
            title="Data From"
            text={refreshed ? `${main.office}, ${new Date(refreshed).toLocaleString("nb-NO")}` : "Added by hand"}
          />
        </List.Item.Detail.Metadata>
      }
    />
  );
}

function MembershipRow({ membership: m, isActive }: { membership: Membership; isActive: boolean }) {
  return (
    <List.Item.Detail.Metadata.TagList title={`${m.office}${isActive ? " (active)" : ""}`}>
      <List.Item.Detail.Metadata.TagList.Item text={`User ${m.userId}`} />
      <List.Item.Detail.Metadata.TagList.Item text={m.user.lifecycle} color={LIFECYCLE_COLOR[m.user.lifecycle]} />
      {m.user.hidden && <List.Item.Detail.Metadata.TagList.Item text="hidden" color={Color.SecondaryText} />}
      {m.user.manual && <List.Item.Detail.Metadata.TagList.Item text="added by hand" color={Color.Blue} />}
    </List.Item.Detail.Metadata.TagList>
  );
}

function formatValue(value: string | number | boolean): string {
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value)) return new Date(value).toLocaleString("nb-NO");
  return String(value);
}
