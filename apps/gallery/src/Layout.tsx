import {
  Button,
  Cell,
  type Column,
  Details,
  Empty,
  Frame,
  Group,
  IconButton,
  Letter,
  Line,
  List,
  Page,
  Segments,
  Sidebar,
  SidebarGroup,
  SidebarItem,
  Table,
  Tabs,
} from "@antigravity-agent/ui";
import { type ReactNode, useState } from "react";

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);
const HOME = "M2.5 2.5h4.5v6H2.5zM9 2.5h4.5V5H9zM9 7.5h4.5v6H9zM2.5 11H7v2.5H2.5z";
const TASKS = "m2 4 1.2 1.2L5.5 3M2 11l1.2 1.2L5.5 10M8 4.5h6M8 11.5h6";
const FOLDER = "M2 4.5v8h12v-7H8L6.5 3.5H2z";
const GEAR = "M8 5.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2";

const ACCOUNTS = [
  { name: "Work", hue: 5, plan: "Ultra", five: 88, week: 62, resets: "Mon 16:33", claude: 74 },
  { name: "个人", hue: 4, plan: "Pro", five: 95, week: 81, resets: "Sun 17:33", claude: 90 },
  { name: "Open source with a long name", hue: 2, plan: "Pro", five: 70, week: 18, resets: "Sat 12:33", claude: 35 },
  { name: "客戶", hue: 3, plan: "Free", five: 40, week: 7, resets: "Fri 17:33", claude: 10 },
];
const COLUMNS: Column[] = [
  { id: "name", title: "Account", width: "minmax(0, 1.6fr)" },
  { id: "five", title: "5 hours %", width: "64px", end: true, from: 360 },
  { id: "week", title: "Week %", width: "56px", end: true },
  { id: "resets", title: "Resets", width: "76px", from: 600 },
  { id: "claude", title: "Claude", width: "48px", end: true, from: 600 },
  { id: "action", width: "84px", from: 440 },
];

function Window({ width, height, begin }: { width: number; height: number; begin?: string }) {
  const [page, setPage] = useState("Overview");
  const [chosen, setChosen] = useState<string | undefined>(begin);
  const [said, setSaid] = useState("");
  const account = ACCOUNTS.find((a) => a.name === chosen);
  return (
    <div className="window" style={{ width, height }}>
      <Frame
        sidebar={
          <Sidebar label="Pages" foot={<SidebarItem name="Settings" icon={<Icon d={GEAR} />} onClick={() => {}} />}>
            {[
              ["Overview", HOME],
              ["Tasks", TASKS],
              ["Projects", FOLDER],
            ].map(([name, d]) => (
              <SidebarItem
                key={name}
                name={name}
                icon={<Icon d={d} />}
                count={name === "Tasks" ? 1 : undefined}
                about={name === "Tasks" ? "1 waits for you" : undefined}
                current={page === name}
                onClick={() => setPage(name)}
              />
            ))}
            <SidebarGroup
              title="Accounts"
              action={
                <IconButton small name="Add account">
                  <Icon d="M8 3v10M3 8h10" />
                </IconButton>
              }
            >
              {ACCOUNTS.map((a) => (
                <SidebarItem key={a.name} name={a.name} about={`${a.week}% left`} icon={<Letter name={a.name} hue={a.hue} />} end={a.week} onClick={() => setChosen(a.name)} />
              ))}
            </SidebarGroup>
          </Sidebar>
        }
      >
        <Page
          title={page}
          lead={said}
          actions={<Button>Add project</Button>}
          details={
            account && (
              <Details
                key={account.name}
                title={account.name}
                lead={`${account.plan}, account@example.com`}
                picture={<Letter large name={account.name} hue={account.hue} />}
                close="Close details"
                onClose={() => setChosen(undefined)}
              >
                <Button kind="main">Open App</Button>
                <Group title="Projects" count={2}>
                  <List label="Projects" columns={[{ id: "name", width: "minmax(0, 1fr)" }, { id: "at", width: "auto" }]}>
                    {["shop-backend", "shop-web"].map((name) => (
                      <Line key={name} name={name} open={() => setSaid(name)}>
                        <Cell>
                          <span>{name}</span>
                        </Cell>
                        <Cell soft>2 h ago</Cell>
                      </Line>
                    ))}
                  </List>
                </Group>
              </Details>
            )
          }
        >
          {page === "Overview" ? (
            <>
              <Group title="Needs you" count={1} need>
                <List label="Needs you" columns={[{ id: "what", width: "minmax(0, auto)" }, { id: "why", width: "minmax(0, 1fr)", from: 440 }, { id: "do", width: "auto" }]}>
                  <Line name="Fix the order timeout">
                    <Cell>
                      <strong>Fix the order timeout</strong>
                    </Cell>
                    <Cell soft from={440}>
                      <span>Run psql -f 012_orders.sql</span>
                    </Cell>
                    <Cell end>
                      <Button small>Show terminal</Button>
                    </Cell>
                  </Line>
                </List>
              </Group>
              <Group title="Accounts" count="3 of 4 can be used">
                <List label="Accounts" columns={COLUMNS}>
                  {ACCOUNTS.map((a) => (
                    <Line key={a.name} name={a.name} chosen={chosen === a.name} open={() => setChosen(chosen === a.name ? undefined : a.name)}>
                      <Cell>
                        <Letter name={a.name} hue={a.hue} />
                        <strong>{a.name}</strong>
                        <small>{a.plan}</small>
                      </Cell>
                      <Cell end from={360}>
                        {a.five}
                      </Cell>
                      <Cell end>
                        <strong>{a.week}</strong>
                      </Cell>
                      <Cell soft from={600}>
                        {a.resets}
                      </Cell>
                      <Cell end from={600}>
                        {a.claude}
                      </Cell>
                      <Cell end from={440}>
                        <Button small kind="quiet" onClick={() => setSaid(`Opened ${a.name}`)}>
                          Open App
                        </Button>
                      </Cell>
                    </Line>
                  ))}
                </List>
              </Group>
            </>
          ) : (
            <Empty title="No tasks yet" action={<Button>Open a project</Button>}>
              What agy works on in a terminal appears here.
            </Empty>
          )}
        </Page>
      </Frame>
    </div>
  );
}

const Labelled = ({ title, children }: { title: string; children: ReactNode }) => (
  <>
    <h3>{title}</h3>
    {children}
  </>
);

export function Windows() {
  return (
    <>
      <Labelled title="980 × 660, the size at first">
        <Window width={980} height={660} />
      </Labelled>
      <Labelled title="The same with details">
        <Window width={980} height={660} begin="Work" />
      </Labelled>
      <Labelled title="720 × 480, the smallest, with details">
        <Window width={720} height={480} begin="Open source with a long name" />
      </Labelled>
    </>
  );
}

export function Parts() {
  const [tab, setTab] = useState("quota");
  const [days, setDays] = useState(7);
  return (
    <>
      <Tabs
        label="Parts of the account"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "quota", label: "Quota" },
          { id: "health", label: "健康检查" },
          { id: "options", label: "Options" },
        ]}
      >
        <p>This is the part “{tab}”.</p>
      </Tabs>
      <h3>One of a few</h3>
      <Segments
        label="Days"
        value={days}
        onChange={setDays}
        options={[
          { id: 7, label: "7 days" },
          { id: 30, label: "30 天" },
          { id: 90, label: "90 days" },
        ]}
      />
      <h3>Table</h3>
      <Table
        label="Usage by account"
        head={["Account", "Tokens", "Cache hits", "Cost"]}
        rows={[
          { id: "a", cells: ["Work", "7.55M", "74%", "$8.09"] },
          { id: "b", cells: ["A name that is much too long for the first column of this table, so it is cut off at the end", "310K", "61%", "$0.33"], chosen: true },
          { id: "c", cells: ["个人", "130K", "–", "$0.14"] },
        ]}
      />
    </>
  );
}
