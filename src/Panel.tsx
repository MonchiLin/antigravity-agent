import { listen } from "@tauri-apps/api/event";
import { AppWindow, Play, RefreshCw, SquareTerminal } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { backend, type Problem, type Project, type State, type Task, toProblem } from "./backend";
import { Limit } from "./components/ui";
import { describe, I18n, resolveLanguage, translator } from "./i18n";
import { hide } from "./privacy";
import { needsUser, visibleQuota } from "./quota";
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
    const escape = (event: KeyboardEvent) => event.key === "Escape" && backend.closePanel();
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
  const colorOf = (id: string | null) => state.accounts.find((a) => a.id === id)?.color;

  return (
    <I18n value={{ language, t }}>
      {/* What is in it is measured, not the part that fits the window. */}
      <div className="panel-frame">
      <main className="panel" lang={language} ref={box}>
        <header>
          <strong>Antigravity Agent</strong>
          <button
            className="icon-button"
            title={t("refreshAll")}
            aria-label={t("refreshAll")}
            disabled={!usable || accounts.length === 0 || state.refreshing.length > 0}
            onClick={() => backend.refreshAll().catch((e) => setProblem(toProblem(e)))}
          >
            <RefreshCw className={state.refreshing.length > 0 ? "spin" : undefined} />
          </button>
          <button
            className="icon-button"
            title={t("openMain")}
            aria-label={t("openMain")}
            onClick={() => act(backend.showWindow)}
          >
            <AppWindow />
          </button>
        </header>
        {problem && (
          <p className="problem" role="alert">
            {shown(describe(t, problem))}
          </p>
        )}
        {waiting(state.tasks).map((task) => {
          const tool = task.doing && toolName(task.doing.name);
          return (
            <button
              key={task.id}
              className="panel-task"
              data-color={colorOf(task.accountId)}
              onClick={() => show(task)}
            >
              <i className="dot" />
              <span>
                <strong>{shown(task.title) || t("untitled")}</strong>
                <small>
                  {t("talkWaiting")}
                  {task.doing && ` · ${tool ? t(tool) : task.doing.name} ${shown(task.doing.about)}`}
                </small>
              </span>
              <SquareTerminal />
            </button>
          );
        })}
        {accounts.length === 0 && <p className="muted">{t("noAccounts")}</p>}
        <ul className="panel-accounts">
          {accounts.map((account) => {
            const group = visibleQuota(account, state.settings.hiddenModels)?.groups[0];
            const find = (window: string) => group?.buckets.find((b) => b.window === window);
            return (
              <li key={account.id} data-color={account.color}>
                <div className="line-name">
                  <span className="who">
                    <i className="dot" />
                    <span>{account.name}</span>
                  </span>
                  {state.running.includes(account.id) && (
                    <span className="alive">{t("appRunning")}</span>
                  )}
                </div>
                {needsUser(account) ? (
                  <p className="line-note" data-bad>
                    {shown(describe(t, account.problem ?? { code: "unknown", detail: null }))}
                  </p>
                ) : group ? (
                  <div className="limit-group">
                    <Limit bucket={find("5h")} name={t("fiveHour")} now={now} short />
                    <Limit bucket={find("weekly")} name={t("weekly")} now={now} short />
                  </div>
                ) : (
                  <p className="muted">{t("quotaUnknown")}</p>
                )}
              </li>
            );
          })}
        </ul>
        {recent.length > 0 && (
          <ul className="panel-projects">
            {recent.map((project) => (
              <li key={project.id} data-color={colorOf(project.accountId)}>
                <button disabled={!usable} onClick={() => open(project, false)}>
                  <i className="dot" />
                  <span title={shown(project.path)}>{t("openNamed", { name: project.name })}</span>
                </button>
                {state.resumable.includes(project.id) && (
                  <button
                    className="icon-button"
                    title={t("resume")}
                    aria-label={t("resumeNamed", { name: project.name })}
                    disabled={!usable}
                    onClick={() => open(project, true)}
                  >
                    <Play />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </main>
      </div>
    </I18n>
  );
}
