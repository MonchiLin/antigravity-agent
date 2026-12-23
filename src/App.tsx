import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open as pickPath } from "@tauri-apps/plugin-dialog";
import { FolderPlus, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type Account,
  backend,
  type Editor,
  type Problem,
  type Project,
  type State,
  toProblem,
  ZOOMS,
} from "./backend";
import type { Step } from "./components/Guide";
import { Palette } from "./components/Palette";
import { Sidebar } from "./components/Sidebar";
import { SignInDialog } from "./components/SignInDialog";
import { SshDialog } from "./components/SshDialog";
import { type Notice, NoticeBar, Notify, ProblemNote } from "./components/ui";
import { describe, I18n, resolveLanguage, translator } from "./i18n";
import { AccountPage } from "./pages/AccountPage";
import { Accounts } from "./pages/Accounts";
import { Home } from "./pages/Home";
import { Projects, useProjects } from "./pages/Projects";
import { Settings } from "./pages/Settings";
import { Talks } from "./pages/Talks";
import { Tasks } from "./pages/Tasks";
import { Usage } from "./pages/Usage";
import { Privacy } from "./privacy";
import { type Page, type Shell, ShellContext, useShell } from "./shell";
import { useShortcuts } from "./shortcuts";
import { useUpdates } from "./updates";

type Open =
  | { kind: "signIn"; account: Account | null }
  | { kind: "search" | "ssh" }
  | null;

export function App() {
  const [state, setState] = useState<State | null>(null);
  const [page, setPage] = useState<Page>({ name: "home" });
  const [open, setOpen] = useState<Open>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [now, setNow] = useState(Date.now);
  const [dropping, setDropping] = useState(false);
  const [editors, setEditors] = useState<Editor[]>([]);

  useEffect(() => {
    const stop = listen<State>("state", (event) => setState(event.payload));
    // Ask only after listening, so no change slips in between.
    stop.then(backend.state).then(setState, (error) => setProblem(toProblem(error)));
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => {
      clearInterval(timer);
      stop.then((unlisten) => unlisten());
    };
  }, []);

  const run = useCallback(async (action: () => Promise<unknown>) => {
    setProblem(null);
    try {
      await action();
    } catch (error) {
      setProblem(toProblem(error));
    }
  }, []);

  useEffect(() => {
    // Looked for again when the user comes back, perhaps from installing one.
    const look = () => backend.listEditors().then(setEditors, () => {});
    look();
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, []);

  useEffect(() => {
    backend.dialogOpen(open !== null).catch(() => {});
  }, [open]);

  // Dialogs cover the list, so nothing can be dropped behind them.
  const droppable = open === null;
  useEffect(() => {
    if (!droppable) return;
    const stop = getCurrentWebview().onDragDropEvent(({ payload }) => {
      if (payload.type === "enter") setDropping(payload.paths.length > 0);
      if (payload.type === "leave") setDropping(false);
      if (payload.type !== "drop") return;
      setDropping(false);
      if (payload.paths.length === 0) return;
      run(async () => {
        if ((await backend.addProjects(payload.paths)) === 0)
          throw { code: "not_a_folder", detail: null } satisfies Problem;
      });
    });
    return () => {
      setDropping(false);
      stop.then((unlisten) => unlisten());
    };
  }, [droppable, run]);

  const savedLanguage = state?.settings.language ?? null;
  const i18n = useMemo(() => {
    const language = resolveLanguage(savedLanguage);
    return { language, t: translator(language) };
  }, [savedLanguage]);
  const { t, language } = i18n;

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const close = useCallback(() => setOpen(null), []);
  const [notice, setNotice] = useState<Notice | null>(null);
  const closeNotice = useCallback(() => setNotice(null), []);

  const updates = useUpdates(state?.settings.checkUpdates ?? false);

  // The place in the last page says nothing about this one.
  const go = useCallback((next: Page) => {
    setProblem(null);
    setPage(next);
  }, []);

  // A new page is announced, and the keyboard goes on from its start.
  const seen = useRef(page);
  useEffect(() => {
    const before = seen.current;
    seen.current = page;
    if (before === page || before.name === page.name) return;
    const back = document.querySelector<HTMLElement>("main [data-autofocus]");
    (back ?? document.getElementById("page-title"))?.focus({ focusVisible: false } as FocusOptions);
  }, [page]);

  if (!state) return problem && <ProblemNote problem={problem} />;

  const { projects, agy } = state;
  const { hiddenModels } = state.settings;
  // Everything below only sees the quota the user wants to see.
  const accounts = state.accounts.map((account) => {
    const groups = account.quota?.groups.filter(({ name }) => !hiddenModels.includes(name));
    // An account that has no other models keeps what it has.
    return account.quota && groups?.length
      ? { ...account, quota: { ...account.quota, groups } }
      : account;
  });
  const ready = agy !== null && !agy.problem;

  const addProject = () =>
    run(async () => {
      const path = await pickPath({ directory: true });
      if (path) go({ name: "projects", id: await backend.addProject(path) });
    });
  const openProject = (project: Project, how?: "resume") =>
    run(async () => {
      const values = { name: project.name, model: project.model?.name ?? "" };
      const complete = await (how ? backend.resumeProject : backend.openProject)(project.id);
      setNotice({ text: t(complete ? "projectOpened" : "openedWithoutModel", values) });
    });

  const shell: Shell = {
    state,
    accounts,
    editors,
    updates,
    now,
    ready,
    go,
    run,
    save: (settings) => run(() => backend.saveSettings({ ...state.settings, ...settings })),
    copy: (text, done) =>
      run(async () => {
        await backend.copyText(text);
        setNotice({ text: done });
      }),
    signIn: (account) => setOpen({ kind: "signIn", account }),
    addProject,
    addSshProject: () => setOpen({ kind: "ssh" }),
    open: openProject,
    remove: (project) =>
      run(async () => {
        const removed = await backend.removeProject(project.id);
        setNotice({
          text: t("projectRemoved", { name: project.name }),
          undo: () => run(() => backend.restoreProject(removed)),
        });
      }),
  };

  // An agy that is known already stays usable while it is checked again.
  const checking = state.detecting && !state.installing && !ready;
  const busyWith = checking ? t("detectingAgy") : null;
  const offered =
    updates.state.kind === "installing" ||
    (updates.state.kind === "available" &&
      updates.state.update.version !== state.settings.skippedVersion)
      ? updates.state
      : null;

  const first = projects.find((p) => p.accountId) ?? projects[0];
  const steps: Step[] = [
    {
      title: t("guideAgy"),
      hint: t(checking ? "detectingAgyHint" : "guideAgyHint"),
      done: ready,
      action: {
        label:
          busyWith ?? t(state.installing ? "installingAgy" : agy ? "updateAgy" : "installAgy"),
        disabled: state.installing || state.detecting,
        onClick: () => run(backend.installAgy),
      },
    },
    {
      title: t("guideAccount"),
      hint: t("guideAccountHint"),
      done: accounts.length > 0,
      action: {
        label: t("addAccount"),
        disabled: !ready,
        onClick: () => setOpen({ kind: "signIn", account: null }),
      },
    },
    {
      title: t("guideProject"),
      hint: t("guideProjectHint"),
      done: projects.length > 0,
      action: { label: t("addProject"), onClick: addProject },
    },
    {
      title: t("guideOpen"),
      hint: t(first && !first.accountId ? "guideChoose" : "guideOpenHint"),
      done: projects.some((p) => p.lastOpenedAt),
      action: first?.accountId ? { label: t("open"), onClick: () => openProject(first) } : undefined,
    },
  ];
  const guided = !state.settings.guideDone && steps.some((step) => !step.done);


  const account = page.name === "account" && accounts.find((a) => a.id === page.id);
  return (
    <I18n value={i18n}>
      <Privacy value={state.settings.hidePrivate}>
        <Notify value={setNotice}>
          <ShellContext value={shell}>
            <Keys onSearch={() => setOpen({ kind: "search" })} />
            <div className="app">
              <Sidebar page={page} onSearch={() => setOpen({ kind: "search" })} />
              <div className="stage">
                <div className="messages">
                  {state.recovery && (
                    <div className="notice" role="alert">
                      <div>
                        <strong>{t(state.recovery === "lost" ? "dataLost" : "dataRestored")}</strong>
                        <p>{t(state.recovery === "lost" ? "dataLostHint" : "dataRestoredHint")}</p>
                      </div>
                      <button className="button" onClick={() => run(backend.openDataFolder)}>
                        {t("openFolder")}
                      </button>
                      <button
                        className="icon-button"
                        aria-label={t("close")}
                        onClick={() => run(backend.dismissRecovery)}
                      >
                        <X />
                      </button>
                    </div>
                  )}
                  {/* The guide installs agy too. The other ways are needed once that failed. */}
                  {!ready && !(guided && !agy && !problem) && (
                    <div className="notice" role="status">
                      <div>
                        <strong>{busyWith ?? (agy?.problem ? describe(t, agy.problem) : t("agyMissing"))}</strong>
                        <p>{checking ? t("detectingAgyHint") : state.installing ? t("installingAgyHint") : agy?.problem ? t(agy.problem.code === "agy_outdated" ? "agyOutdatedHint" : "agyProblemHint") : t("agyMissingHint")}</p>
                      </div>
                      <button
                        className="button primary"
                        disabled={state.installing || state.detecting}
                        onClick={() => run(backend.installAgy)}
                      >
                        {state.installing
                          ? t(agy ? "updatingAgy" : "installingAgy")
                          : t(agy ? "updateAgy" : "installAgy")}
                      </button>
                      {!agy && (
                        <button className="button" onClick={() => run(backend.openDownloadPage)}>
                          {t("download")}
                        </button>
                      )}
                      <button className="button" disabled={state.installing || state.detecting} onClick={() => run(backend.detectAgy)}>
                        {t("checkAgain")}
                      </button>
                    </div>
                  )}
                  {state.unexplained && (
                    <ProblemNote
                      problem={state.unexplained}
                      onDismiss={() => run(backend.explained)}
                    />
                  )}
                  {offered && (
                    <div className="notice" role="status">
                      <div>
                        <strong>{t("updateReady", { version: offered.update.version })}</strong>
                        <p>
                          {t(
                            offered.kind === "available" && offered.failed
                              ? "updateBroken"
                              : "updateReadyHint",
                          )}
                        </p>
                      </div>
                      <button
                        className="button primary"
                        disabled={offered.kind === "installing"}
                        onClick={() => updates.install(offered.update)}
                      >
                        {offered.kind !== "installing"
                          ? t(offered.failed ? "tryAgain" : "updateInstall")
                          : offered.progress === null
                            ? t("installing")
                            : t("updateProgress", { percent: offered.progress })}
                      </button>
                      <button
                        className="button"
                        onClick={() => run(() => backend.openReleaseNotes(offered.update.version))}
                      >
                        {t("updateNotes")}
                      </button>
                      <button
                        className="button"
                        disabled={offered.kind === "installing"}
                        onClick={() =>
                          run(() =>
                            backend.saveSettings({
                              ...state.settings,
                              skippedVersion: offered.update.version,
                            }),
                          )
                        }
                      >
                        {t("updateSkip")}
                      </button>
                    </div>
                  )}
                  {problem && <ProblemNote problem={problem} onDismiss={() => setProblem(null)} />}
                </div>
                {page.name === "home" && <Home steps={guided ? steps : null} />}
                {page.name === "projects" && <Projects id={page.id} steps={guided ? steps : null} />}
                {page.name === "talks" && (
                  // Another list starts from the beginning, another conversation doesn't.
                  <Talks
                    key={`${page.account} ${page.folder}`}
                    id={page.id}
                    account={page.account}
                    folder={page.folder}
                  />
                )}
                {page.name === "tasks" && <Tasks />}
                {page.name === "usage" && <Usage />}
                {page.name === "settings" && <Settings section={page.section} />}
                {account && page.name === "account" && (
                  <AccountPage key={account.id} account={account} tab={page.tab} />
                )}
                {/* Also when the account was removed. */}
                {(page.name === "accounts" || (page.name === "account" && !account)) && (
                  <Accounts from={page.name === "accounts" ? page.from : undefined} />
                )}
              </div>
            </div>

            {dropping && (
              <div className="dropping">
                <p>
                  <FolderPlus />
                  {t("dropFolders")}
                </p>
              </div>
            )}
            <NoticeBar notice={notice} onClose={closeNotice} />

            {open?.kind === "signIn" && <SignInDialog account={open.account} onClose={close} />}
            {open?.kind === "ssh" && (
              <SshDialog
                onClose={close}
                onAdded={(id) => {
                  close();
                  go({ name: "projects", id });
                }}
              />
            )}
            {open?.kind === "search" && <Palette onClose={close} />}
          </ShellContext>
        </Notify>
      </Privacy>
    </I18n>
  );
}

/** The shortcuts that work on every page. */
function Keys({ onSearch }: { onSearch: () => void }) {
  const { accounts, state, ready, run, save, go, signIn, addProject, open } = useShell();
  const projects = useProjects();
  const { zoom } = state.settings;
  const resize = (next: number | undefined) => next && save({ zoom: next });
  const larger = () => resize(ZOOMS.find((z) => z > zoom));
  const actions = useRef<Record<string, (() => void) | undefined>>({});
  actions.current = {
    "Mod+F": () => document.getElementById("page-search")?.focus(),
    "Mod+O": addProject,
    "Mod+K": onSearch,
    "Mod+N": ready ? () => signIn(null) : undefined,
    "Mod+R":
      ready && accounts.length > 0 && state.refreshing.length === 0
        ? () => run(backend.refreshAll)
        : undefined,
    "Mod+,": () => go({ name: "settings" }),
    // The plus sign shares its key with "=" on many keyboards.
    "Mod+=": larger,
    "Mod++": larger,
    "Mod+-": () => resize(ZOOMS.findLast((z) => z < zoom)),
    "Mod+0": () => resize(100),
  };
  for (let n = 1; n <= 9; n++) {
    const project = projects[n - 1];
    actions.current[`Mod+${n}`] = ready && project?.accountId ? () => open(project) : undefined;
  }
  useShortcuts(actions);
  return null;
}
