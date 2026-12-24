import { Button, Cell, Empty, Group, IconButton, Letter, Line, List, Page, Switch } from "@antigravity-agent/ui";
import {
  AppWindow,
  CircleAlert,
  CircleCheck,
  CircleSlash,
  ListChecks,
  LoaderCircle,
  MessageSquareText,
  Smartphone,
  SquareTerminal,
} from "lucide-react";
import { useState } from "react";
import { type Again, backend, type Task } from "../backend";
import { ProblemNote } from "../components/ui";
import { ago, duration, useI18n } from "../i18n";
import { usePrivate } from "../privacy";
import { useShell } from "../shell";
import { folderName, projectOf } from "../talks";
import { toolName } from "../tasks";

/** What agy works on, what waits for the user, and what has ended. */
export function Tasks() {
  const { t } = useI18n();
  const { state, save } = useShell();
  const { tasks, settings } = state;
  const parts = [
    { title: t("tasksWaiting"), need: true, list: tasks.filter((task) => task.state === "waiting") },
    { title: t("tasksWorking"), need: false, list: tasks.filter((task) => task.state === "working") },
    { title: t("tasksEnded"), need: false, list: tasks.filter((task) => task.state === "idle") },
  ].filter(({ list }) => list.length > 0);
  return (
    <Page title={t("tasks")}>
      <Reopen />
      {parts.length === 0 && state.again.length === 0 && <Empty title={t("tasksNone")}>{t("tasksNoneHint")}</Empty>}
      {parts.map(({ title, need, list }) => (
        <Group key={title} need={need} title={title} count={list.length}>
          <List
            tall
            label={title}
            columns={[
              { id: "what", width: "minmax(0, 2fr)" },
              { id: "account", width: "minmax(0, 1fr)", from: 600 },
              { id: "time", width: "108px", from: 440 },
              { id: "show", width: "minmax(118px, auto)", end: true },
            ]}
          >
            {list.map((task) => (
              <TaskLine key={`${task.accountId} ${task.place} ${task.id}`} task={task} />
            ))}
          </List>
        </Group>
      ))}
      <div className="page-switch">
        <Switch
          label={t("taskAlerts")}
          hint={t("taskAlertsHint")}
          checked={settings.taskAlerts}
          onChange={(taskAlerts) => save({ taskAlerts })}
        />
        <Switch
          label={t("stayAwake")}
          hint={t("stayAwakeHint")}
          checked={settings.stayAwake}
          onChange={(stayAwake) => save({ stayAwake })}
        />
        {settings.stayAwake && state.awake && <ProblemNote problem={state.awake} />}
      </div>
    </Page>
  );
}

/** Conversations whose terminals ended with the computer. Nothing opens without a click. */
function Reopen() {
  const { t } = useI18n();
  const shown = usePrivate();
  const { accounts, state, ready, run, go } = useShell();
  const [busy, setBusy] = useState<string | null>(null);
  const list = state.again.filter((item) => accounts.some((a) => a.id === item.accountId));
  if (list.length === 0) return null;
  const open = async (which: string, items: Again[]) => {
    setBusy(which);
    await run(async () => {
      // One after another, so that a problem names the one it is about.
      for (const item of items) await backend.resumeFound(item.accountId, item.id, item.folder);
    });
    setBusy(null);
  };
  return (
    <Group
      title={t("reopen")}
      count={list.length}
      action={
        <>
          <Button small kind="quiet" disabled={busy !== null} onClick={() => run(backend.dismissAgain)}>
            {t("reopenDismiss")}
          </Button>
          {list.length > 1 && (
            <Button small disabled={!ready || busy !== null} busy={busy === "all"} onClick={() => open("all", list)}>
              {t("reopenAll")}
            </Button>
          )}
        </>
      }
    >
      <p className="details-note">{t("reopenHint")}</p>
      <List
        tall
        label={t("reopen")}
        columns={[
          { id: "what", width: "minmax(0, 2fr)" },
          { id: "account", width: "minmax(0, 1fr)", from: 600 },
          { id: "open", width: "minmax(96px, auto)", end: true },
        ]}
      >
        {list.map((item) => {
          const title = shown(item.title) || t("untitled");
          const account = accounts.find((a) => a.id === item.accountId);
          return (
            <Line
              key={`${item.accountId} ${item.id}`}
              name={`${t("showTalk")}: ${title}`}
              open={() => go({ name: "talks", id: item.id })}
            >
              <Cell>
                <SquareTerminal className="line-icon" />
                <span className="two-rows">
                  <span>
                    <strong title={title}>{title}</strong>
                  </span>
                  <span>
                    <small className="place" title={shown(item.folder)}>
                      {projectOf(state.projects, item.folder)?.name ?? folderName(item.folder)}
                    </small>
                  </span>
                </span>
              </Cell>
              <Cell from={600}>
                {account && (
                  <>
                    <Letter name={account.name} hue={account.color} />
                    <span title={account.name}>{account.name}</span>
                  </>
                )}
              </Cell>
              <Cell end>
                <Button
                  small
                  aria-label={`${t("reopenOne")}: ${title}`}
                  disabled={!ready || busy !== null}
                  busy={busy === item.id}
                  onClick={() => open(item.id, [item])}
                >
                  {t("reopenOne")}
                </Button>
              </Cell>
            </Line>
          );
        })}
      </List>
    </Group>
  );
}

/** What agy does or wants to do, such as "Run command: npm test". */
export function Doing({ task }: { task: Task }) {
  const { t } = useI18n();
  const shown = usePrivate();
  if (!task.doing) return null;
  const { name, about } = task.doing;
  const key = toolName(name);
  return (
    <>
      {key ? t(key) : name}{" "}
      {about && <code title={shown(about)}>{shown(about)}</code>}
    </>
  );
}

/** Leads to the terminal or the app in which the task is. */
export function ShowTask({ task }: { task: Task }) {
  const { t } = useI18n();
  const { run } = useShell();
  const [busy, setBusy] = useState(false);
  const app = task.place === "app";
  const show = async () => {
    setBusy(true);
    await run(() =>
      app ? backend.openApp(task.accountId) : backend.showTerminal(task.accountId, task.id),
    );
    setBusy(false);
  };
  return (
    <Button small busy={busy} icon={app ? <AppWindow /> : <SquareTerminal />} onClick={show}>
      {t(app ? "openAppShort" : "showTerminal")}
    </Button>
  );
}

function TaskLine({ task }: { task: Task }) {
  const { t, language } = useI18n();
  const shown = usePrivate();
  const { accounts, state, now, go } = useShell();
  const account = accounts.find((a) => a.id === task.accountId);
  if (!account) return null;
  const changed = (task.changed ?? task.since) * 1000;
  const over = task.state === "idle";
  const waits = task.state === "waiting";
  const title = shown(task.title) || t("untitled");
  const project = task.folder === null ? undefined : projectOf(state.projects, task.folder);
  const elsewhere = !over && task.place === "terminal" && project?.remoteControl;
  const talk = () => go({ name: "talks", id: task.id });
  const place =
    task.folder === null ? null : (project?.name ?? folderName(task.folder));
  const failed = over && task.failed !== null;
  const Icon = waits ? ListChecks : !over ? LoaderCircle : failed ? CircleAlert : task.canceled ? CircleSlash : CircleCheck;
  return (
    <Line name={`${t("showTalk")}: ${title}`} open={talk}>
      <Cell>
        <Icon data-bad={failed || undefined} className={waits || failed ? "need-icon" : over ? "line-icon" : "work-icon"} />
        <span className="two-rows">
          <span>
            <strong title={title}>{title}</strong>
          </span>
          <span>
            {place && (
              <small className="place" title={shown(task.folder ?? "")}>
                {place}
              </small>
            )}
            {elsewhere && <Smartphone className="line-icon" aria-label={t("onPhone")} />}
            {failed && task.failed && <small title={shown(task.failed)}>{shown(task.failed)}</small>}
            {task.doing && (
              <small>
                <Doing task={task} />
              </small>
            )}
          </span>
        </span>
      </Cell>
      <Cell from={600}>
        <Letter name={account.name} hue={account.color} />
        <span title={account.name}>{account.name}</span>
      </Cell>
      <Cell soft from={440}>
        <span className={failed ? "bad" : waits ? "soon" : over ? undefined : "at-work"}>
          {waits
            ? t("waitsFor", { time: duration(language, Math.max(0, now - changed)) })
            : over
              ? `${t(failed ? "taskFailed" : task.canceled ? "taskCanceled" : "taskDone")} · ${ago(language, changed / 1000, now)}`
              : t("worksFor", { time: duration(language, Math.max(0, now - task.since * 1000)) })}
        </span>
      </Cell>
      <Cell end>
        {over && !task.open ? (
          <IconButton small name={t("showTalk")} onClick={talk}>
            <MessageSquareText />
          </IconButton>
        ) : (
          <ShowTask task={task} />
        )}
      </Cell>
    </Line>
  );
}
