import { Button } from "@antigravity-agent/ui";
import { AppWindow, MessageSquareText, SquareTerminal } from "lucide-react";
import { useState } from "react";
import { backend, type Task } from "../backend";
import { Who } from "../components/account";
import { Page, Toggle } from "../components/ui";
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
    { title: t("tasksWaiting"), list: tasks.filter((task) => task.state === "waiting") },
    { title: t("tasksWorking"), list: tasks.filter((task) => task.state === "working") },
    { title: t("tasksEnded"), list: tasks.filter((task) => task.state === "idle") },
  ].filter(({ list }) => list.length > 0);
  return (
    <Page title={t("tasks")}>
      {parts.length === 0 && (
        <div className="empty">
          <h2>{t("tasksNone")}</h2>
          <p>{t("tasksNoneHint")}</p>
        </div>
      )}
      {parts.map(({ title, list }) => (
        <section key={title}>
          <h2>
            {title} <span className="count">{list.length}</span>
          </h2>
          <ul className="tasks">
            {list.map((task) => (
              <Card key={`${task.accountId} ${task.place} ${task.id}`} task={task} />
            ))}
          </ul>
        </section>
      ))}
      <section className="card">
        <Toggle
          label={t("taskAlerts")}
          hint={t("taskAlertsHint")}
          checked={settings.taskAlerts}
          onChange={(taskAlerts) => save({ taskAlerts })}
        />
      </section>
    </Page>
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

function Card({ task }: { task: Task }) {
  const { t, language } = useI18n();
  const shown = usePrivate();
  const { accounts, state, now, go } = useShell();
  const account = accounts.find((a) => a.id === task.accountId);
  if (!account) return null;
  const since = task.since * 1000;
  const changed = (task.changed ?? task.since) * 1000;
  const over = task.state === "idle";
  return (
    <li className="task" data-state={task.state} data-color={account.color}>
      <div className="task-main">
        <h3>{shown(task.title) || t("untitled")}</h3>
        {task.doing && (
          <p className="doing">
            <Doing task={task} />
          </p>
        )}
        <p className="task-more">
          <Who account={account} />
          {task.folder !== null && (
            <span title={shown(task.folder)}>
              {projectOf(state.projects, task.folder)?.name ?? folderName(task.folder)}
            </span>
          )}
          <span>
            {task.state === "waiting"
              ? t("waitsFor", { time: duration(language, Math.max(0, now - changed)) })
              : over
                ? `${t(task.canceled ? "taskCanceled" : "taskDone")} · ${ago(language, changed / 1000, now)}`
                : t("worksFor", { time: duration(language, Math.max(0, now - since)) })}
          </span>
        </p>
      </div>
      <div className="line-actions">
        <button
          className={over ? "button" : "icon-button"}
          title={t("showTalk")}
          aria-label={over ? undefined : t("showTalk")}
          onClick={() => go({ name: "talks", id: task.id })}
        >
          <MessageSquareText />
          {over && t("showTalk")}
        </button>
        {!over && <ShowTask task={task} />}
      </div>
    </li>
  );
}
