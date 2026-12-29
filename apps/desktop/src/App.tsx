import { Button, Frame, type Message, Messages, Note } from "@antigravity-agent/ui";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open as pickPath } from "@tauri-apps/plugin-dialog";
import { FolderPlus } from "lucide-react";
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
import { MessageDialog } from "./components/MessageDialog";
import { Palette } from "./components/Palette";
import { Sidebar } from "./components/Sidebar";
import { SignInDialog } from "./components/SignInDialog";
import { SshDialog } from "./components/SshDialog";
import { Notify, ProblemNote } from "./components/ui";
import { describe, I18n, resolveLanguage, translator, usePageLanguage } from "./i18n";
import { AccountPage } from "./pages/AccountPage";
import { Accounts } from "./pages/Accounts";
import { Home } from "./pages/Home";
import { Projects, useProjects } from "./pages/Projects";
import { Settings } from "./pages/Settings";
import { Talks } from "./pages/Talks";
import { Tasks } from "./pages/Tasks";
import { Usage } from "./pages/Usage";
import { BUILT_IN, PricesContext } from "./prices";
import { Privacy } from "./privacy";
import { visibleQuota } from "./quota";
import { type Page, type Shell, ShellContext, useShell } from "./shell";
import { useShortcuts } from "./shortcuts";
import { updateLabel, useUpdates } from "./updates";

type Open =
  | { kind: "signIn"; account: Account | null }
  | { kind: "search" | "ssh" }
  | { kind: "message"; project: Project; first?: string }
  | null;

export function App() {
  const [state, setState] = useState<State | null>(null);
  const [page, setPage] = useState<Page>({ name: "home" });
  const [open, setOpen] = useState<Open>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [now, setNow] = useState(Date.now);
  const [dropping, setDropping] = useState(false);
  const [editors, setEditors] = useState<Editor[]>([]);
  const [prices, setPrices] = useState(BUILT_IN);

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
    const look = () => backend.listPrices().then((found) => found && setPrices(found), () => {});
    const stop = listen("prices", look);
    stop.then(look);
    return () => {
      stop.then((unlisten) => unlisten());
    };
  }, []);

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

  usePageLanguage(language);

  const close = useCallback(() => setOpen(null), []);
  const [notice, setNotice] = useState<Message | null>(null);
  const closeNotice = useCallback(() => setNotice(null), []);

  const updates = useUpdates(state?.settings.checkUpdates ?? false);
  const updateState = updates.state;
  const updating = updateState.kind === "downloading" || updateState.kind === "installing";

  // The window starts the installation after the download, even when hidden in the tray.
  const keepWindow = open !== null || updating;
  useEffect(() => {
    backend.keepWindow(keepWindow).catch(() => {});
  }, [keepWindow]);

  // The place in the last page says nothing about this one.
  const go = useCallback((next: Page) => {
    setProblem(null);
    setPage(next);
  }, []);

  // A click on a notification leads here, also when the window was closed until then. What
  // is being typed into a dialog is finished first.
  const free = open === null;
  useEffect(() => {
    if (!free) return;
    const look = () =>
      backend.takeGoal().then(
        (goal) => {
          // With its account it isn't hidden by filters that were chosen before.
          if (goal?.kind === "task") go({ name: "talks", id: goal.id, account: goal.accountId });
          if (goal?.kind === "account") go({ name: "account", id: goal.id });
          if (goal?.kind === "project") go({ name: "projects", id: goal.id });
        },
        () => {},
      );
    const stop = listen("goal", look);
    stop.then(look);
    return () => {
      stop.then((unlisten) => unlisten());
    };
  }, [go, free]);

  // A new page is announced, and the keyboard goes on from its start.
  const seen = useRef(page);
  useEffect(() => {
    const before = seen.current;
    seen.current = page;
    if (before === page || before.name === page.name) return;
    const back = document.querySelector<HTMLElement>("main [data-autofocus]");
    (back ?? document.querySelector<HTMLElement>("main h1"))?.focus({ focusVisible: false } as FocusOptions);
  }, [page]);

  if (!state) return problem && <ProblemNote problem={problem} />;

  const { projects, agy } = state;
  const { hiddenModels } = state.settings;
  // Everything below only sees the quota the user wants to see.
  const accounts = state.accounts.map((account) => ({
    ...account,
    quota: visibleQuota(account, hiddenModels),
  }));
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
    openWith: (project, first) => setOpen({ kind: "message", project, first }),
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
  // It has a new version almost every day, so only bigger ones are worth a word here.
  const series = (version: string) => version.split(".").slice(0, 2).join(".");
  const newer =
    agy && !agy.problem && state.newerAgy && !state.installing &&
    series(state.newerAgy) !== series(agy.version) &&
    series(state.newerAgy) !== state.settings.skippedAgy
      ? state.newerAgy
      : null;
  const offered =
    updating || (updateState.kind === "available" && updateState.update.version !== state.settings.skippedVersion)
      ? updateState
      : null;
  const updateFailed = offered?.kind === "available" && offered.failed;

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
          <PricesContext value={prices}>
          <ShellContext value={shell}>
            <Keys onSearch={() => setOpen({ kind: "search" })} />
            <Frame sidebar={<Sidebar page={page} onSearch={() => setOpen({ kind: "search" })} />}>
              <div className="stage">
                <div className="app-notes">
                  {state.recovery && (
                    <Note
                      kind="care"
                      title={t(state.recovery === "lost" ? "dataLost" : "dataRestored")}
                      action={
                        <Button small onClick={() => run(backend.openDataFolder)}>
                          {t("openFolder")}
                        </Button>
                      }
                      close={t("close")}
                      onClose={() => run(backend.dismissRecovery)}
                    >
                      {t(state.recovery === "lost" ? "dataLostHint" : "dataRestoredHint")}
                    </Note>
                  )}
                  {/* The guide installs agy too. The other ways are needed once that failed. */}
                  {!ready && !(guided && !agy && !problem) && (
                    <Note
                      kind="care"
                      title={busyWith ?? (agy?.problem ? describe(t, agy.problem) : t("agyMissing"))}
                      action={
                        <>
                          {!agy && (
                            <Button small onClick={() => run(backend.openDownloadPage)}>
                              {t("download")}
                            </Button>
                          )}
                          <Button
                            small
                            disabled={state.installing || state.detecting}
                            onClick={() => run(backend.detectAgy)}
                          >
                            {t("checkAgain")}
                          </Button>
                          <Button
                            small
                            kind="main"
                            busy={state.installing}
                            disabled={state.detecting}
                            onClick={() => run(backend.installAgy)}
                          >
                            {state.installing
                              ? t(agy ? "updatingAgy" : "installingAgy")
                              : t(agy ? "updateAgy" : "installAgy")}
                          </Button>
                        </>
                      }
                    >
                      {t(
                        checking
                          ? "detectingAgyHint"
                          : state.installing
                            ? "installingAgyHint"
                            : !agy?.problem
                              ? "agyMissingHint"
                              : agy.problem.code === "agy_outdated"
                                ? "agyOutdatedHint"
                                : "agyProblemHint",
                      )}
                    </Note>
                  )}
                  {state.unexplained && (
                    <ProblemNote
                      problem={state.unexplained}
                      onDismiss={() => run(backend.explained)}
                    />
                  )}
                  {newer && (
                    <Note
                      kind="care"
                      title={t("agyNewer", { version: newer })}
                      action={
                        <Button small kind="main" onClick={() => run(backend.installAgy)}>
                          {t("updateAgy")}
                        </Button>
                      }
                      close={t("agyNewerSkip", { version: series(newer) })}
                      onClose={() =>
                        run(() => backend.saveSettings({ ...state.settings, skippedAgy: series(newer) }))
                      }
                    >
                      {t("agyNewerHint", { version: agy?.version ?? "" })}
                    </Note>
                  )}
                  {offered && (
                    <Note
                      kind="care"
                      title={t("updateReady", { version: offered.update.version })}
                      action={
                        <>
                          <Button
                            small
                            onClick={() => run(() => backend.openReleaseNotes(offered.update.version))}
                          >
                            {t(updateFailed ? "download" : "updateNotes")}
                          </Button>
                          <Button
                            small
                            disabled={offered.kind !== "available"}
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
                          </Button>
                          <Button
                            small
                            kind="main"
                            busy={offered.kind !== "available"}
                            onClick={() => updates.install(offered.update)}
                          >
                            {offered.kind === "available"
                              ? t(updateFailed ? "tryAgain" : "updateInstall")
                              : updateLabel(t, offered)}
                          </Button>
                        </>
                      }
                    >
                      {t(updateFailed ? "updateBroken" : "updateReadyHint")}
                    </Note>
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
                {page.name === "usage" && <Usage key={page.folder} folder={page.folder} />}
                {page.name === "settings" && <Settings section={page.section} />}
                {account && page.name === "account" && (
                  <AccountPage key={account.id} account={account} tab={page.tab} />
                )}
                {/* Also when the account was removed. */}
                {(page.name === "accounts" || (page.name === "account" && !account)) && (
                  <Accounts
                    from={page.name === "accounts" ? page.from : undefined}
                    filter={page.name === "accounts" ? page.filter : undefined}
                  />
                )}
              </div>
            </Frame>

            {dropping && (
              <div className="dropping">
                <p>
                  <FolderPlus />
                  {t("dropFolders")}
                </p>
              </div>
            )}
            <Messages message={notice} undo={t("undo")} close={t("close")} onClose={closeNotice} />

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
            {open?.kind === "message" && <MessageDialog project={open.project} first={open.first} onClose={close} />}
            {open?.kind === "search" && <Palette onClose={close} />}
          </ShellContext>
          </PricesContext>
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
    "Mod+F": () => document.querySelector<HTMLElement>("main [type=search]")?.focus(),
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
