import { Button, Cell, type Column, Empty, Group, IconButton, Letter, levelOf, Line, List, Meter, Page, Spark } from "@antigravity-agent/ui";
import {
  ArrowRightLeft,
  Folder,
  FolderPlus,
  FolderX,
  Hourglass,
  ListChecks,
  LoaderCircle,
  LogIn,
  type LucideIcon,
  Play,
  RefreshCw,
  TriangleAlert,
} from "lucide-react";
import { type ReactNode, useContext, useEffect, useMemo, useState } from "react";
import { type Account, backend, type Bucket, type Project, type Used } from "../backend";
import { AccountDetails } from "../components/AccountDetails";
import { OpenApp } from "../components/account";
import { Guide, type Step } from "../components/Guide";
import { HelpLink, Notify } from "../components/ui";
import { add, all, dayOf, formats, none } from "../format";
import { ago, describe, duration, moment, useI18n } from "../i18n";
import { endOf, mainLimits, otherWeek, resetTime } from "../limits";
import { usePrivate } from "../privacy";
import { left, needsUser, percent, tightest, wasReset } from "../quota";
import { useShell } from "../shell";
import { shortcut } from "../shortcuts";
import { plainPath } from "../talks";
import { waiting } from "../tasks";
import { Doing, ShowTask } from "./Tasks";

const RECENT = 7;
/** The days of the small bars. */
const DAYS = 14;
/** More than this would push the rest of the page out of sight. */
const FIRST = 3;
const HOUR = 3_600_000;

type Item = { id: string; icon: LucideIcon; bad?: boolean; title: string; text: ReactNode; action: ReactNode };

/** Everything the user should do something about, the most urgent first. */
function useTodo(): Item[] {
  const { t, language } = useI18n();
  const shown = usePrivate();
  const notify = useContext(Notify);
  const { accounts, state, now, ready, run, go, signIn } = useShell();
  const active = accounts.filter((a) => !a.paused);

  const asks = waiting(state.tasks).map((task): Item => {
    return {
      id: `asks ${task.id}`, icon: ListChecks,
      title: shown(task.title) || t("untitled"),
      text: (
        <>
          {t("talkWaiting")}
          {task.doing && " · "}
          <Doing task={task} />
        </>
      ),
      action: <ShowTask task={task} />,
    };
  });

  const broken = active.filter(needsUser).map((account): Item => {
    const signedOut = account.problem?.code === "signed_out";
    return {
      id: `problem ${account.id}`, icon: LogIn, bad: true,
      title: account.name,
      text: shown(describe(t, account.problem ?? { code: "unknown", detail: null })),
      action: signedOut ? (
        <Button small onClick={() => signIn(account)}>
          {t("signInAgain")}
        </Button>
      ) : account.problem?.code === "verify" || account.problem?.code === "blocked" ? (
        <HelpLink
          problem={account.problem}
          accountId={account.id}
          onProblem={(problem) => run(() => Promise.reject(problem))}
        />
      ) : (
        <Button small onClick={() => go({ name: "account", id: account.id })}>
          {t("details")}
        </Button>
      ),
    };
  });

  const wrong = active.flatMap((account): Item[] => {
    const app = state.appAccounts[account.id];
    if (app?.kind !== "different" && app?.kind !== "stopped") return [];
    return [
      {
        id: `app ${account.id}`, icon: TriangleAlert, bad: true,
        title: account.name,
        text:
          app.kind === "different" ? t("appDifferent", { email: shown(app.email) }) : t("appStopped"),
        action: (
          <Button small onClick={() => go({ name: "account", id: account.id })}>
            {t("details")}
          </Button>
        ),
      },
    ];
  });

  const moves = state.projects.flatMap((project): Item[] => {
    const from = accounts.find((a) => a.id === project.accountId);
    const to = accounts.find((a) => a.id === state.suggestions[project.id]);
    if (!from || !to) return [];
    return [
      {
        id: `move ${project.id}`, icon: ArrowRightLeft,
        title: project.name,
        text: t("moveHintLow", { from: from.name, to: to.name, percent: percent(left(to)) }),
        action: (
          <Button
            small
            disabled={!ready}
            onClick={() =>
              run(async () => {
                await backend.switchProject(project.id);
                notify({ text: t("projectSwitched", { name: project.name, account: to.name }) });
              })
            }
          >
            {t("switchTo", { name: to.name })}
          </Button>
        ),
      },
    ];
  });

  // Not worth a line each: the soonest one of every account.
  const ending = active.flatMap((account): Item[] => {
    if (needsUser(account)) return [];
    const at = Math.min(
      ...(account.quota?.groups ?? []).flatMap((g) =>
        g.buckets.flatMap((b) => (b.runsOut && b.runsOut * 1000 > now ? [b.runsOut * 1000] : [])),
      ),
    );
    if (!Number.isFinite(at)) return [];
    return [
      {
        id: `ending ${account.id}`, icon: Hourglass,
        title: account.name,
        text: t("runsOut", { time: duration(language, at - now), at: moment(language, at, now) }),
        action: (
          <Button small onClick={() => go({ name: "account", id: account.id })}>
            {t("details")}
          </Button>
        ),
      },
    ];
  });

  const gone = state.projects.filter((p) => state.missing.includes(p.id)).map(
    (project): Item => ({
      id: `gone ${project.id}`, icon: FolderX, bad: true,
      title: project.name,
      text: t("folderGone"),
      action: (
        <Button small onClick={() => go({ name: "projects", id: project.id })}>
          {t("details")}
        </Button>
      ),
    }),
  );
  return [...asks, ...broken, ...wrong, ...moves, ...ending, ...gone];
}

export function Home({ steps }: { steps: Step[] | null }) {
  const { t, language } = useI18n();
  const { accounts, state, ready, run, save, go, addProject, signIn } = useShell();
  const todo = useTodo();
  const used = useUsed();
  const [whole, setWhole] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const cut = !whole && todo.length > FIRST + 1;
  const active = accounts.filter((a) => !a.paused);
  const usable = active.filter((a) => !needsUser(a) && (tightest(a.quota)?.bucket.remaining ?? 0) >= 0.25);
  const compared = active.filter((a) => left(a) >= 0);
  const best = compared.length > 1 ? compared.reduce((a, b) => (left(b) > left(a) ? b : a)) : undefined;
  const recent = [...state.projects].sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0)).slice(0, RECENT);
  const account = active.find((a) => a.id === chosen);
  const today = none();
  for (const item of used) if (item.at * 1000 >= dayOf(Date.now())) add(today, item);
  return (
    <Page
      title={t("home")}
      actions={
        <>
          {all(today) > 0 && (
            <Button kind="quiet" onClick={() => go({ name: "usage" })}>
              {t("todayTokens", { tokens: formats(language).short(all(today)) })}
            </Button>
          )}
          {accounts.length > 0 && (
            <IconButton
              name={`${t("refreshAll")} (${shortcut("Mod+R")})`}
              disabled={!ready}
              busy={state.refreshing.length > 0}
              onClick={() => run(backend.refreshAll)}
            >
              <RefreshCw />
            </IconButton>
          )}
          <Button icon={<FolderPlus />} title={shortcut("Mod+O")} onClick={addProject}>
            {t("addProject")}
          </Button>
        </>
      }
      details={account && <AccountDetails key={account.id} account={account} onClose={() => setChosen(null)} />}
    >
      {steps && <Guide steps={steps} onHide={() => save({ guideDone: true })} />}
      {todo.length > 0 && (
        <Group
          need
          title={t("todo")}
          count={todo.length}
          action={
            cut && (
              <Button small kind="quiet" onClick={() => setWhole(true)}>
                {t("todoMore", { n: todo.length - FIRST })}
              </Button>
            )
          }
        >
          <List
            label={t("todo")}
            columns={[
              { id: "title", width: "fit-content(60%)" },
              { id: "text", width: "minmax(0, 1fr)", from: 440 },
              { id: "action", width: "auto" },
            ]}
          >
            {(cut ? todo.slice(0, FIRST) : todo).map(({ id, icon: Icon, bad, title, text, action }) => (
              <Line key={id} name={title}>
                <Cell>
                  <Icon className="need-icon" data-bad={bad || undefined} />
                  <strong title={title}>{title}</strong>
                </Cell>
                <Cell soft from={440}>
                  <span>{text}</span>
                </Cell>
                <Cell end>{action}</Cell>
              </Line>
            ))}
          </List>
        </Group>
      )}
      {active.length > 0 && (
        <Group
          title={t("accounts")}
          count={t("canBeUsed", { n: usable.length, all: active.length })}
          action={
            <Button small kind="quiet" onClick={() => go({ name: "accounts" })}>
              {t("allAccounts")}
            </Button>
          }
        >
          <AccountList accounts={active} best={best} chosen={chosen} onChoose={(id) => setChosen(id === chosen ? null : id)} />
        </Group>
      )}
      {recent.length > 0 && (
        <Group
          title={t("recentProjects")}
          count={state.projects.length}
          action={
            <Button small kind="quiet" onClick={() => go({ name: "projects" })}>
              {t("allProjects")}
            </Button>
          }
        >
          <ProjectList projects={recent} used={used} />
        </Group>
      )}
      {!steps && accounts.length === 0 && (
        <Empty title={t("noAccounts")} action={<Button kind="main" disabled={!ready} onClick={() => signIn(null)}>{t("addAccount")}</Button>} />
      )}
    </Page>
  );
}

function AccountList({ accounts, best, chosen, onChoose }: {
  accounts: Account[];
  best: Account | undefined;
  chosen: string | null;
  onChoose: (id: string) => void;
}) {
  const { t, language } = useI18n();
  const { now, signIn, state } = useShell();
  const other = accounts.find((a) => otherWeek(a))?.quota?.groups[1]?.name.split(" ")[0];
  const columns: Column[] = [
    { id: "name", width: "minmax(130px, 1fr)" },
    { id: "short", width: "minmax(64px, 1.25fr)", title: t("shortLeft"), from: 440 },
    { id: "week", width: "minmax(84px, 1.4fr)", title: t("weekLeft") },
    ...(other ? [{ id: "other", width: "48px", title: other, end: true, from: 600 } as const] : []),
    { id: "lasts", width: "72px", title: t("lasts"), from: 600 },
    ...(state.app ? [{ id: "app", width: "88px", from: 600 } as const] : []),
  ];
  return (
    <List label={t("accounts")} columns={columns} raised>
      {accounts.map((account) => {
        const { week, short } = mainLimits(account);
        const rest = otherWeek(account);
        const end = endOf(account, now);
        const stopped = needsUser(account);
        return (
          <Line
            key={account.id}
            name={t("detailsOf", { name: account.name })}
            chosen={chosen === account.id}
            open={() => onChoose(account.id)}
          >
            <Cell>
              <Letter name={account.name} hue={account.color} />
              <strong title={account.name}>{account.name}</strong>
              {account === best ? (
                <span className="best" title={t("bestHint")}>
                  {t("best")}
                </span>
              ) : (
                <small>{account.plan?.name.replace(/^Google AI /, "")}</small>
              )}
            </Cell>
            {stopped ? (
              <>
                <Cell from={440} />
                <Cell>
                  <span className="bad" title={describe(t, account.problem ?? { code: "unknown", detail: null })}>
                    {describe(t, account.problem ?? { code: "unknown", detail: null })}
                  </span>
                </Cell>
              </>
            ) : (
              <>
                <Cell from={440}>
                  <Left name={t("fiveHour")} bucket={short} faded />
                </Cell>
                <Cell>
                  <Left name={t("weekly")} bucket={week} />
                </Cell>
              </>
            )}
            {other && (
              <Cell end from={600}>
                {!stopped && rest && !wasReset(rest) && (
                  <span className="value" data-level={levelOf(rest.remaining)}>
                    {percent(rest.remaining)}
                  </span>
                )}
              </Cell>
            )}
            <Cell soft from={600}>
              {!stopped &&
                (end ? (
                  <span className="soon" title={t("runsOut", { time: duration(language, end - now), at: moment(language, end, now) })}>
                    {duration(language, end - now < 48 * HOUR ? Math.round((end - now) / HOUR) * HOUR || 60_000 : Math.round((end - now) / (24 * HOUR)) * 24 * HOUR)}
                  </span>
                ) : (
                  typeof week?.pace === "number" && t("enough")
                ))}
            </Cell>
            {state.app && (
              <Cell end from={600}>
                {account.problem?.code === "signed_out" ? (
                  <Button small onClick={() => signIn(account)}>
                    {t("signInAgain")}
                  </Button>
                ) : (
                  <OpenApp account={account} kind="quiet" small />
                )}
              </Cell>
            )}
          </Line>
        );
      })}
    </List>
  );
}

/** A limit in the space of a cell. The reset only shows while there is room. */
function Left({ name, bucket, faded }: { name: string; bucket: Bucket | undefined; faded?: boolean }) {
  const { t, language } = useI18n();
  const { now } = useShell();
  if (!bucket)
    return (
      <span className="value" title={t("noLimit")}>
        –
      </span>
    );
  if (wasReset(bucket)) return <small>{t("resetNow")}</small>;
  const reset = resetTime(bucket);
  return (
    <span className="left" title={reset ? t("resetsAt", { at: moment(language, reset, now) }) : undefined}>
      <Meter name={name} left={bucket.remaining} faded={faded} />
      <b className="value" data-level={levelOf(bucket.remaining)} data-faded={faded || undefined}>
        {percent(bucket.remaining)}
      </b>
      {reset && <small>{moment(language, reset, now)}</small>}
    </span>
  );
}

function ProjectList({ projects, used }: { projects: Project[]; used: Used[] }) {
  const { t, language } = useI18n();
  const shown = usePrivate();
  const { accounts, state, ready, open, go, now } = useShell();
  const [opening, setOpening] = useState<string | null>(null);
  const days = useMemo(() => {
    const first = new Date(dayOf(Date.now()));
    first.setDate(first.getDate() - DAYS + 1);
    const byFolder = new Map<string, number[]>();
    for (const item of used) {
      const day = Math.round((dayOf(item.at * 1000) - first.getTime()) / (24 * HOUR));
      if (item.folder === null || day < 0) continue;
      const key = plainPath(item.folder);
      const list = byFolder.get(key) ?? Array<number>(DAYS).fill(0);
      list[day] += item.input + item.cached + item.output;
      byFolder.set(key, list);
    }
    return byFolder;
  }, [used]);
  const start = async (project: Project, how?: "resume") => {
    setOpening(project.id);
    await open(project, how);
    setOpening(null);
  };
  return (
    <List
      label={t("recentProjects")}
      columns={[
        { id: "name", width: "minmax(0, 1.2fr)" },
        { id: "state", width: "minmax(0, 1fr)", from: 360 },
        { id: "days", width: "68px", from: 600 },
        { id: "at", width: "76px", from: 440 },
        { id: "open", width: "96px", end: true },
      ]}
    >
      {projects.map((project) => {
        const account = accounts.find((a) => a.id === project.accountId);
        const task = state.tasks.find(
          (item) => item.state !== "idle" && item.folder !== null && plainPath(item.folder) === plainPath(project.path),
        );
        const usable = ready && !!account && !state.missing.includes(project.id);
        const values = days.get(plainPath(project.path));
        return (
          <Line key={project.id} name={project.name} open={() => go({ name: "projects", id: project.id })}>
            <Cell>
              {task?.state === "waiting" ? (
                <ListChecks className="need-icon" />
              ) : task ? (
                <LoaderCircle className="work-icon" />
              ) : (
                <Folder className="line-icon" />
              )}
              <strong title={shown(project.path)}>{project.name}</strong>
            </Cell>
            <Cell from={360}>
              {task ? (
                <span className={task.state === "waiting" ? "soon" : "at-work"}>
                  {t(task.state === "waiting" ? "talkWaiting" : "talkWorking")}{" "}
                  {duration(language, now - (task.changed ?? task.since) * 1000)}
                </span>
              ) : (
                account && (
                  <>
                    <Letter name={account.name} hue={account.color} />
                    <span>{account.name}</span>
                  </>
                )
              )}
            </Cell>
            <Cell from={600}>{values && <Spark name={t("lastDays", { n: DAYS })} values={values} />}</Cell>
            <Cell soft from={440}>
              {project.lastOpenedAt ? ago(language, project.lastOpenedAt, now) : ""}
            </Cell>
            <Cell end>
              {state.resumable.includes(project.id) && (
                <IconButton
                  small
                  name={`${t("resume")}: ${project.name}`}
                  disabled={!usable || opening === project.id}
                  onClick={() => start(project, "resume")}
                >
                  <Play />
                </IconButton>
              )}
              <Button
                small
                kind="quiet"
                aria-label={`${t("open")}: ${project.name}`}
                disabled={!usable}
                busy={opening === project.id}
                onClick={() => start(project)}
              >
                {t("open")}
              </Button>
            </Cell>
          </Line>
        );
      })}
    </List>
  );
}

/** What all accounts used, looked at again after each check of the quota. */
function useUsed() {
  const { state } = useShell();
  const [used, setUsed] = useState<Used[]>([]);
  const checked = Math.max(0, ...state.accounts.map((a) => a.quota?.updatedAt ?? 0));
  useEffect(() => {
    backend.tokenUsage().then(setUsed, () => {});
  }, [checked]);
  return used;
}
