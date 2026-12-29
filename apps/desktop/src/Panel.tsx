import { listen } from "@tauri-apps/api/event";
import { Button, Cell, Group, IconButton, Letter, levelOf, Line, List, Meter, Note } from "@antigravity-agent/ui";
import { AppWindow, Folder, ListChecks, Play, RefreshCw, SquareTerminal } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { backend, type Problem, type Project, type State, type Task, toProblem } from "./backend";
import { describe, I18n, moment, oldBecause, resolveLanguage, translator, usePageLanguage } from "./i18n";
import { mainLimits, resetTime } from "./limits";
import { Old } from "./components/ui";
import { hide } from "./privacy";
import { isBlocked, needsUser, percent, visibleQuota, wasReset } from "./quota";
import { toolName, waiting } from "./tasks";

const RECENT = 4;

/** The small window next to the tray icon. It closes when the user clicks elsewhere. */
export function Panel() {
  const [state, setState] = useState<State | null>(null);
  const [now, setNow] = useState(Date.now);
  const [problem, setProblem] = useState<Problem | null>(null);
  const box = useRef<HTMLElement>(null);

  useEffect(() => {
    const stop = listen<State>("state", (event) => setState(event.payload));
    stop.then(backend.state).then(setState, () => {});
    const look = () => {
      setNow(Date.now());
      setProblem(null);
    };
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") backend.closePanel();
    };
    window.addEventListener("focus", look);
    document.addEventListener("keydown", escape);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", look);
      document.removeEventListener("keydown", escape);
      stop.then((unlisten) => unlisten());
    };
  }, []);

  const zoom = state?.settings.zoom;
  const ready = state !== null;
  // Another zoom needs another size.
  useEffect(() => {
    if (!box.current || !ready) return;
    const observer = new ResizeObserver(([entry]) => {
      backend.fitPanel(Math.ceil(entry.borderBoxSize[0].blockSize)).catch(() => {});
    });
    observer.observe(box.current);
    return () => observer.disconnect();
  }, [ready, zoom]);

  usePageLanguage(state ? resolveLanguage(state.settings.language) : undefined);
  if (!state) return null;
  const language = resolveLanguage(state.settings.language);
  const t = translator(language);
  const shown = state.settings.hidePrivate ? hide : (text: string) => text;
  const accounts = state.accounts.filter((account) => !account.paused);
  const usable = state.agy !== null && !state.agy.problem;
  const recent = state.projects
    .filter((p) => p.accountId && p.lastOpenedAt && !state.missing.includes(p.id))
    .sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0))
    .slice(0, RECENT);

  /** The panel has done its job, unless something went wrong. */
  const act = async (action: () => Promise<unknown>) => {
    setProblem(null);
    try {
      await action();
      await backend.closePanel();
    } catch (error) {
      setProblem(toProblem(error));
    }
  };
  const show = (task: Task) =>
    act(() =>
      task.place === "app"
        ? backend.openApp(task.accountId)
        : backend.showTerminal(task.accountId, task.id),
    );
  const open = (project: Project, resume: boolean) =>
    act(() => (resume ? backend.resumeProject(project.id) : backend.openProject(project.id)));
  const ownerOf = (id: string | null) => state.accounts.find((a) => a.id === id);
  const waits = waiting(state.tasks);

  return (
    <I18n value={{ language, t }}>
      {/* What is in it is measured, not the part that fits the window. */}
      <div className="panel-frame" data-scroll="">
        <main className="panel" lang={language} ref={box}>
          <header>
            <h1>Antigravity Agent</h1>
            <IconButton
              small
              name={t("refreshAll")}
              busy={state.refreshing.length > 0}
              disabled={!usable || accounts.length === 0}
              onClick={() => backend.refreshAll().catch((e) => setProblem(toProblem(e)))}
            >
              <RefreshCw />
            </IconButton>
            <IconButton small name={t("openMain")} onClick={() => act(backend.showWindow)}>
              <AppWindow />
            </IconButton>
          </header>
          {problem && <Note>{shown(describe(t, problem))}</Note>}
          {waits.length > 0 && (
            <Group need title={t("tasksWaiting")} count={waits.length}>
              <List tall label={t("tasksWaiting")} columns={[{ id: "what", width: "minmax(0, 1fr)" }, { id: "show", width: "16px" }]}>
                {waits.map((task) => {
                  const tool = task.doing && toolName(task.doing.name);
                  const title = shown(task.title) || t("untitled");
                  return (
                    <Line key={`${task.accountId} ${task.id}`} name={`${t(task.place === "app" ? "openAppShort" : "showTerminal")}: ${title}`} open={() => show(task)}>
                      <Cell>
                        <ListChecks className="need-icon" />
                        <span className="two-rows">
                          <span>
                            <strong title={title}>{title}</strong>
                          </span>
                          <span>
                            <small>
                              {[
                                ownerOf(task.accountId)?.name,
                                task.doing && `${tool ? t(tool) : task.doing.name} ${shown(task.doing.about)}`,
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </small>
                          </span>
                        </span>
                      </Cell>
                      <Cell>
                        {task.place === "app" ? <AppWindow className="line-icon" /> : <SquareTerminal className="line-icon" />}
                      </Cell>
                    </Line>
                  );
                })}
              </List>
            </Group>
          )}
          {(() => {
            const unread = state.unreadTasks.filter((u) => accounts.some((a) => a.id === u.accountId));
            return (
              unread.length > 0 && (
                <p className="page-note">
                  <Button small kind="quiet" onClick={() => act(backend.showWindow)}>
                    {t("unreadCount", { n: unread.length })}
                  </Button>
                </p>
              )
            );
          })()}
          {accounts.length === 0 ? (
            <p className="page-note">{t("noAccounts")}</p>
          ) : (
            <List
              label={t("accounts")}
              columns={[
                { id: "name", width: "minmax(0, 1fr)" },
                { id: "short", width: "40px", title: t("fiveHour"), end: true },
                { id: "week", width: "78px", title: t("weekly") },
                { id: "reset", width: "68px", title: t("resets") },
              ]}
            >
              {accounts.map((account) => {
                const quota = visibleQuota(account, state.settings.hiddenModels);
                const { week, short } = mainLimits({ ...account, quota });
                const reset = week && resetTime(week);
                const old = oldBecause(t, language, account, state.settings.refreshMinutes, now);
                const why = needsUser(account)
                  ? shown(describe(t, account.problem ?? { code: "unknown", detail: null }))
                  : !quota && t("quotaUnknown");
                return (
                  <Line key={account.id} name={account.name}>
                    <Cell>
                      <Letter name={account.name} hue={account.color} />
                      <strong title={account.name}>{account.name}</strong>
                      {old && <Old why={old} />}
                      {state.running.includes(account.id) && (
                        <i className="open-dot" role="img" aria-label={t("appRunning")} title={t("appRunning")} />
                      )}
                    </Cell>
                    {why ? (
                      <div className="panel-why">
                        <span className={needsUser(account) ? "bad" : "stopped"} title={why}>
                          {why}
                        </span>
                      </div>
                    ) : (
                      <>
                        <Cell end>
                          {short && !wasReset(short) && !isBlocked(quota, short) ? (
                            <span className="value" data-level={levelOf(short.remaining)} data-faded="">
                              {percent(short.remaining)}
                            </span>
                          ) : (
                            <span title={t(!short ? "noLimit" : wasReset(short) ? "resetNow" : "weekUsedUp")}>–</span>
                          )}
                        </Cell>
                        <Cell>
                          {week && !wasReset(week) ? (
                            <>
                              <Meter name={`${account.name}, ${t("weekly")}`} left={week.remaining} />
                              <b className="value" data-level={levelOf(week.remaining)}>
                                {percent(week.remaining)}
                              </b>
                            </>
                          ) : (
                            <span title={t(week ? "resetNow" : "noLimit")}>–</span>
                          )}
                        </Cell>
                        <Cell soft>
                          {reset ? (
                            <span title={t("resetsAt", { at: moment(language, reset, now) })}>
                              {/* Only the day of a reset that is further away. */}
                              {reset - now > 86_400_000
                                ? new Date(reset).toLocaleDateString(language, { weekday: "short" })
                                : moment(language, reset, now)}
                            </span>
                          ) : null}
                        </Cell>
                      </>
                    )}
                  </Line>
                );
              })}
            </List>
          )}
          {recent.length > 0 && (
            <Group title={t("recentProjects")}>
              <List label={t("recentProjects")} columns={[{ id: "name", width: "minmax(0, 1fr)" }, { id: "go", width: "auto" }]}>
                {recent.map((project) => {
                  const owner = ownerOf(project.accountId);
                  return (
                    <Line
                      key={project.id}
                      name={t("openNamed", { name: project.name })}
                      open={usable ? () => open(project, false) : undefined}
                    >
                      <Cell>
                        <Folder className="line-icon" />
                        <strong title={shown(project.path)}>{project.name}</strong>
                        {owner && <small>{owner.name}</small>}
                      </Cell>
                      <Cell end>
                        {state.resumable.includes(project.id) && (
                          <Button
                            small
                            kind="quiet"
                            icon={<Play />}
                            aria-label={t("resumeNamed", { name: project.name })}
                            title={t("resume")}
                            disabled={!usable}
                            onClick={() => open(project, true)}
                          >
                            {t("goOn")}
                          </Button>
                        )}
                      </Cell>
                    </Line>
                  );
                })}
              </List>
            </Group>
          )}
        </main>
      </div>
    </I18n>
  );
}
