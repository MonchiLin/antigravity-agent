import { Button, Cell, Empty, Group, IconButton, Line, List, Page } from "@antigravity-agent/ui";
import {
  ArrowRightLeft,
  Check,
  CircleAlert,
  CircleCheck,
  CloudOff,
  FolderPlus,
  FolderX,
  Hourglass,
  ListChecks,
  LogIn,
  type LucideIcon,
  RefreshCw,
  SlidersHorizontal,
  SquareTerminal,
  TriangleAlert,
} from "lucide-react";
import { type ReactNode, useContext, useState } from "react";
import { backend } from "../backend";
import { AccountDetails } from "../components/AccountDetails";
import { AccountList } from "../components/AccountList";
import { HomeLayout, homeLayout } from "../components/HomeLayout";
import { Guide, type Step } from "../components/Guide";
import { ProjectList } from "../components/ProjectList";
import { HelpLink, Named, Notify } from "../components/ui";
import { add, all, dayOf, formats, none } from "../format";
import { ago, describe, duration, moment, oldBecause, useI18n } from "../i18n";
import { usePrivate } from "../privacy";
import { isOld, left, needsSignIn, needsUser, percent, tightest } from "../quota";
import { useShell } from "../shell";
import { shortcut } from "../shortcuts";
import { folderName, projectOf } from "../talks";
import { waiting } from "../tasks";
import { useUsed } from "../used";
import { Doing, ShowTask } from "./Tasks";

const RECENT = 7;
/** More than this would push the rest of the page out of sight. */
const FIRST = 3;

type Item = { id: string; icon: LucideIcon; bad?: boolean; title: string; text: ReactNode; action: ReactNode; open?: () => void };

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

  const unread = state.unreadTasks
    .filter((item) => accounts.some((a) => a.id === item.accountId))
    .sort((a, b) => Number(b.failed !== null) - Number(a.failed !== null) || b.endedAt - a.endedAt)
    .map((item): Item => {
      const failed = item.failed !== null;
      const openTalk = () => {
        void backend.markTaskRead(item.accountId, item.place, item.id).catch(() => {});
        go({ name: "talks", id: item.id, account: item.accountId });
      };
      return {
        id: `unread ${item.accountId} ${item.place} ${item.id}`,
        icon: failed ? CircleAlert : CircleCheck,
        bad: failed,
        title: shown(item.title) || t("untitled"),
        text: [
          t(failed ? "taskFailed" : "taskDone"),
          failed && item.failed ? shown(item.failed) : null,
          ago(language, item.endedAt, now),
        ]
          .filter(Boolean)
          .join(" · "),
        open: openTalk,
        action: (
          <IconButton
            small
            name={t("markRead")}
            onClick={() => run(() => backend.markTaskRead(item.accountId, item.place, item.id))}
          >
            <Check />
          </IconButton>
        ),
      };
    });

  const reopen: Item[] = state.again.length === 0 ? [] : [
    {
      id: "reopen", icon: SquareTerminal,
      title: t("reopenCount", { n: state.again.length }),
      text: state.again.map((item) => projectOf(state.projects, item.folder)?.name ?? folderName(item.folder)).join(", "),
      action: (
        <Button small onClick={() => go({ name: "tasks" })}>
          {t("details")}
        </Button>
      ),
    },
  ];

  const broken = active.filter(needsUser).map((account): Item => {
    return {
      id: `problem ${account.id}`, icon: LogIn, bad: true,
      title: account.name,
      text: shown(describe(t, account.problem ?? { code: "unknown", detail: null })),
      action: needsSignIn(account) ? (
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
    const rest = left(to);
    return [
      {
        id: `move ${project.id}`, icon: ArrowRightLeft,
        title: project.name,
        text:
          rest === null
            ? t("switchLow", { name: from.name })
            : t("moveHintLow", { from: from.name, to: to.name, percent: percent(rest) }),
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
            <Named text="switchTo" name={to.name} />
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
  // The connection is the same for most of them, so they have one line together.
  const old = active.filter((a) => isOld(a, state.settings.refreshMinutes, now));
  const reasons = [...new Set(old.map((a) => a.problem?.code))];
  const unchecked = reasons.map((code): Item => {
    const list = old.filter((a) => a.problem?.code === code);
    const oldest = list.reduce((a, b) => ((a.quota?.updatedAt ?? 0) <= (b.quota?.updatedAt ?? 0) ? a : b));
    return {
      id: `old ${code}`, icon: CloudOff,
      title: list.length === active.length ? t("oldNumbers") : list.map((a) => a.name).join(", "),
      text: oldBecause(t, language, oldest, state.settings.refreshMinutes, now),
      action: (
        <Button
          small
          disabled={!ready}
          busy={list.some((a) => state.refreshing.includes(a.id))}
          onClick={() => run(async () => void (await Promise.all(list.map((a) => backend.refreshAccount(a.id)))))}
        >
          {t("tryAgain")}
        </Button>
      ),
    };
  });
  return [...asks, ...unread, ...reopen, ...broken, ...unchecked, ...wrong, ...moves, ...ending, ...gone];
}

export function Home({ steps }: { steps: Step[] | null }) {
  const { t, language } = useI18n();
  const { accounts, state, ready, run, save, go, addProject, signIn } = useShell();
  const todo = useTodo();
  const used = useUsed();
  const [whole, setWhole] = useState(false);
  const [editing, setEditing] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const cut = !whole && todo.length > FIRST + 1;
  const active = accounts.filter((a) => !a.paused);
  const usable = active.filter((a) => !needsUser(a) && (tightest(a.quota)?.bucket.remaining ?? 0) >= 0.25);
  const recent = [...state.projects].sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0)).slice(0, RECENT);
  const account = active.find((a) => a.id === chosen);
  const today = none();
  for (const item of used) if (item.at * 1000 >= dayOf(Date.now())) add(today, item);
  const layout = homeLayout(state.settings.homeLayout);
  const customize = () => {
    setChosen(null);
    setEditing(true);
  };
  const sections = {
    todo: todo.length > 0 && (
      <Group
        key="todo"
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
          {(cut ? todo.slice(0, FIRST) : todo).map(({ id, icon: Icon, bad, title, text, action, open }) => (
            <Line key={id} name={title} open={open}>
              <Cell>
                <Icon className="need-icon" data-bad={bad || undefined} />
                <strong title={title}>{title}</strong>
              </Cell>
              <Cell soft from={440}>
                <span title={typeof text === "string" ? text : undefined}>{text}</span>
              </Cell>
              <Cell end>{action}</Cell>
            </Line>
          ))}
        </List>
      </Group>
    ),
    accounts: active.length > 0 && (
      <Group
        key="accounts"
        title={t("accounts")}
        count={t("canBeUsed", { n: usable.length, all: active.length })}
        action={
          <Button small kind="quiet" onClick={() => go({ name: "accounts" })}>
            {t("allAccounts")}
          </Button>
        }
      >
        <AccountList accounts={active} chosen={chosen} onChoose={(id) => setChosen(id === chosen ? null : id)} />
      </Group>
    ),
    recentProjects: recent.length > 0 && (
      <Group
        key="recentProjects"
        title={t("recentProjects")}
        count={state.projects.length}
        action={
          <Button small kind="quiet" onClick={() => go({ name: "projects" })}>
            {t("allProjects")}
          </Button>
        }
      >
        <ProjectList projects={recent} used={used} onChoose={(id) => go({ name: "projects", id })} />
      </Group>
    ),
  };
  const visible = layout.filter(([id, show]) => show && sections[id]);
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
          <IconButton name={t("editOverview")} onClick={customize}>
            <SlidersHorizontal />
          </IconButton>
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
      {visible.map(([id]) => sections[id])}
      {!steps && accounts.length > 0 && visible.length === 0 && (
        <Empty title={t("emptyOverview")} action={<Button onClick={customize}>{t("editOverview")}</Button>} />
      )}
      {editing && <HomeLayout initial={layout} onClose={() => setEditing(false)} />}
      {!steps && accounts.length === 0 && (
        <Empty title={t("noAccounts")} action={<Button kind="main" disabled={!ready} onClick={() => signIn(null)}>{t("addAccount")}</Button>} />
      )}
    </Page>
  );
}
