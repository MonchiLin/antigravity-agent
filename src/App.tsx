import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open as pickPath } from "@tauri-apps/plugin-dialog";
import { ChartColumn, Eye, EyeOff, FolderPlus, MessageSquareText, Plus, RefreshCw, Search, Server, Settings as SettingsIcon, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type Account, backend, type Editor, type Problem, type Project, type Settings, type State, toProblem, ZOOMS } from "./backend";
import { AccountCard, tightest } from "./components/AccountCard";
import { AccountDialog } from "./components/AccountDialog";
import { ConversationsDialog } from "./components/ConversationsDialog";
import { ExtrasDialog } from "./components/ExtrasDialog";
import { Guide, type Step } from "./components/Guide";
import { HistoryDialog } from "./components/HistoryDialog";
import { ProjectRow } from "./components/ProjectRow";
import { SearchDialog } from "./components/SearchDialog";
import { SettingsDialog } from "./components/SettingsDialog";
import { SignInDialog } from "./components/SignInDialog";
import { SshDialog } from "./components/SshDialog";
import { UsageDialog } from "./components/UsageDialog";
import { type Notice, NoticeBar, Notify, OrderMenu, ProblemNote } from "./components/ui";
import { describe, I18n, type Key, resolveLanguage, translator } from "./i18n";
import { Privacy } from "./privacy";
import { shortcut, useShortcuts } from "./shortcuts";
import { useUpdates } from "./updates";

type Open =
  | { kind: "signIn"; account: Account | null }
  | { kind: "account"; id: string }
  | { kind: "conversations" | "extras" | "history"; id: string }
  | { kind: "settings" | "search" | "usage" | "ssh" }
  | null;

const EXPANDED = "expandedAccounts";
/** With fewer accounts and projects than this, everything is visible anyway. */
const SEARCH_FROM = 9;

/** What an account can still do. Accounts that can't be used come last. */
const left = (account: Account) =>
  account.problem || account.paused ? -2 : (tightest(account.quota)?.bucket.remaining ?? -1);
const byAccount = {
  quota: (a: Account, b: Account) => left(b) - left(a),
  recent: (a: Account, b: Account) => (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0),
};

/** With fewer accounts than this, counting them is no help. */
const OVERVIEW_FROM = 4;
/** The same limit as for the first notification. */
const LOW = 0.25;
type Group = "ready" | "low" | "attention";
const groups: [Group, Key][] = [
  ["ready", "groupReady"],
  ["low", "groupLow"],
  ["attention", "groupAttention"],
];

function groupOf(account: Account): Group {
  // A connection that is down says nothing about the account.
  if (account.problem && !["network", "proxy", "timeout"].includes(account.problem.code)) return "attention";
  const lowest = tightest(account.quota)?.bucket.remaining;
  return lowest !== undefined && lowest < LOW ? "low" : "ready";
}

/** Every word has to appear somewhere, in any order. */
function matches(text: string, ...fields: (string | null | undefined)[]) {
  const all = fields.join("\n").toLowerCase();
  return text.toLowerCase().split(/\s+/).every((word) => all.includes(word));
}

function savedExpanded(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(EXPANDED) ?? "[]");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

export function App() {
  const [state, setState] = useState<State | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [now, setNow] = useState(Date.now);
  const [expanded, setExpanded] = useState(savedExpanded);
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState<Group | null>(null);
  const [dropping, setDropping] = useState(false);
  const [editors, setEditors] = useState<Editor[]>([]);
  const searchField = useRef<HTMLInputElement>(null);

  useEffect(() => localStorage.setItem(EXPANDED, JSON.stringify(expanded)), [expanded]);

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

  // Set further down, once there is something to act on.
  const actions = useRef<Record<string, (() => void) | undefined>>({});
  useShortcuts(actions);

  const updates = useUpdates(state?.settings.checkUpdates ?? false);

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
  const editing = open?.kind === "account" && accounts.find((a) => a.id === open.id);

  const searchable = accounts.length + projects.length >= SEARCH_FROM;
  // The field goes away with its text when enough entries are removed.
  const wanted = searchable ? search.trim() : "";
  // Counting and grouping is about the accounts in use.
  const active = accounts.filter((a) => !a.paused);
  const { accountOrder, projectOrder, hidePrivate } = state.settings;
  const overview = active.length >= OVERVIEW_FROM;
  const members = new Map(
    groups.map(([id]) => [id, active.filter((a) => groupOf(a) === id).length]),
  );
  // A group that has become empty would leave nothing to click to get back.
  const chosen = overview && group && members.get(group) ? group : null;
  const shownAccounts = accounts.filter(
    (a) => matches(wanted, a.name, a.email, a.note) && (!chosen || (!a.paused && groupOf(a) === chosen)),
  );
  if (accountOrder !== "manual") shownAccounts.sort(byAccount[accountOrder]);
  // Stable, so each part keeps the order from above.
  shownAccounts.sort((a, b) => Number(a.paused) - Number(b.paused));
  const shownProjects = projects.filter((p) =>
    matches(wanted, p.name, p.path, accounts.find((a) => a.id === p.accountId)?.name),
  );
  if (projectOrder === "recent")
    shownProjects.sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0));
  if (projectOrder === "name")
    shownProjects.sort((a, b) => a.name.localeCompare(b.name, language, { numeric: true }));
  // Stable, so each part keeps the order from above.
  shownProjects.sort((a, b) => Number(b.pinned) - Number(a.pinned));
  const setOrder = (order: Partial<Settings>) =>
    run(() => backend.saveSettings({ ...state.settings, ...order }));
  const noResults = (
    <div className="empty">
      <p>{t("noResults", { text: wanted })}</p>
    </div>
  );

  const copy = (text: string, done: string) =>
    run(async () => {
      await backend.copyText(text);
      setNotice({ text: done });
    });

  const openProject = (project: Project) =>
    run(async () => {
      const values = { name: project.name, model: project.model?.name ?? "" };
      const complete = await backend.openProject(project.id);
      setNotice({ text: t(complete ? "projectOpened" : "openedWithoutModel", values) });
    });

  const equipped = open?.kind === "extras" && accounts.find((a) => a.id === open.id);
  const measured = open?.kind === "history" && accounts.find((a) => a.id === open.id);
  const talking = open?.kind === "conversations" && accounts.find((a) => a.id === open.id);

  const addProject = () =>
    run(async () => {
      const path = await pickPath({ directory: true });
      if (path) await backend.addProject(path);
    });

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

  const zoomBy = (step: -1 | 0 | 1) => {
    const { zoom } = state.settings;
    const next = step === 0 ? 100 : step > 0 ? ZOOMS.find((z) => z > zoom) : ZOOMS.findLast((z) => z < zoom);
    if (next) run(() => backend.saveSettings({ ...state.settings, zoom: next }));
  };
  actions.current = {
    "Mod+F": () => searchField.current?.focus(),
    "Mod+O": addProject,
    "Mod+K": () => setOpen({ kind: "search" }),
    "Mod+N": ready ? () => setOpen({ kind: "signIn", account: null }) : undefined,
    "Mod+R":
      ready && accounts.length > 0 && state.refreshing.length === 0
        ? () => run(backend.refreshAll)
        : undefined,
    "Mod+,": () => setOpen({ kind: "settings" }),
    // The plus sign shares its key with "=" on many keyboards.
    "Mod+=": () => zoomBy(1),
    "Mod++": () => zoomBy(1),
    "Mod+-": () => zoomBy(-1),
    "Mod+0": () => zoomBy(0),
  };
  for (let n = 1; n <= 9; n++) {
    const project = shownProjects[n - 1];
    actions.current[`Mod+${n}`] =
      ready && project?.accountId ? () => openProject(project) : undefined;
  }

  return (
    <I18n value={i18n}>
      <Privacy value={hidePrivate}>
      <Notify value={setNotice}>
      <div className="app">
        <button
          className="button skip"
          onClick={() => document.getElementById("projects-title")?.focus()}
        >
          {t("skipToProjects")}
        </button>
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

        <div className="columns">
          <section className="accounts" aria-labelledby="accounts-title">
            <header>
              <h1 id="accounts-title">{t("accounts")}</h1>
              {accounts.length > 1 && (
                <OrderMenu
                  value={accountOrder}
                  options={[
                    ["manual", t("orderManual")],
                    ["quota", t("orderQuota")],
                    ["recent", t("orderRecent")],
                  ]}
                  onChange={(accountOrder) => setOrder({ accountOrder })}
                />
              )}
              {accounts.length > 0 && (
                <button
                  className="icon-button"
                  title={`${t("refreshAll")} (${shortcut("Mod+R")})`}
                  aria-label={t("refreshAll")}
                  disabled={!ready || state.refreshing.length > 0}
                  onClick={() => run(backend.refreshAll)}
                >
                  <RefreshCw className={state.refreshing.length > 0 ? "spin" : undefined} />
                </button>
              )}
              {accounts.length > 0 && (
                <button
                  className="icon-button"
                  title={t("usage")}
                  aria-label={t("usage")}
                  onClick={() => setOpen({ kind: "usage" })}
                >
                  <ChartColumn />
                </button>
              )}
              {accounts.length > 0 && (
                <button
                  className="icon-button"
                  title={t(hidePrivate ? "showPrivate" : "hidePrivate")}
                  aria-label={t("hidePrivate")}
                  aria-pressed={hidePrivate}
                  onClick={() =>
                    run(() => backend.saveSettings({ ...state.settings, hidePrivate: !hidePrivate }))
                  }
                >
                  {hidePrivate ? <EyeOff /> : <Eye />}
                </button>
              )}
              <button
                className="icon-button"
                title={`${t("settings")} (${shortcut("Mod+,")})`}
                aria-label={t("settings")}
                onClick={() => setOpen({ kind: "settings" })}
              >
                <SettingsIcon />
              </button>
            </header>
            {overview && (
              <div className="overview" role="group" aria-label={t("overview")}>
                {groups.map(([id, label]) => {
                  const n = members.get(id) ?? 0;
                  return (
                    n > 0 && (
                      <button
                        key={id}
                        data-group={id}
                        aria-pressed={chosen === id}
                        onClick={() => setGroup(chosen === id ? null : id)}
                      >
                        {t(label, { n })}
                      </button>
                    )
                  );
                })}
              </div>
            )}
            <div className="scroll">
              {accounts.length === 0 && (
                <div className="empty">
                  <h2>{t("noAccounts")}</h2>
                  <p>{t("noAccountsHint")}</p>
                </div>
              )}
              {accounts.length > 0 && shownAccounts.length === 0 && noResults}
              {shownAccounts.map((account, index) => (
                <AccountCard
                  key={account.id}
                  account={account}
                  refreshing={state.refreshing.includes(account.id)}
                  refreshMinutes={state.settings.refreshMinutes}
                  now={now}
                  appAccount={state.appAccounts[account.id]}
                  canOpenApp={state.app !== null}
                  running={state.running.includes(account.id)}
                  expanded={expanded.includes(account.id)}
                  onExpand={(open) =>
                    setExpanded((ids) =>
                      open ? [...ids, account.id] : ids.filter((id) => id !== account.id),
                    )
                  }
                  run={run}
                  reorder={
                    // Positions in a filtered or sorted list say nothing about the real order.
                    accounts.length > 1 && !wanted && !chosen && accountOrder === "manual"
                      ? {
                          onMove: (step) => {
                            const other = shownAccounts[index + step];
                            // Accounts in use stay above the paused ones.
                            if (other && other.paused === account.paused)
                              run(() => backend.moveAccount(account.id, accounts.indexOf(other)));
                          },
                          onDrop: (target) =>
                            run(() =>
                              backend.moveAccount(
                                account.id,
                                accounts.findIndex((a) => a.id === target),
                              ),
                            ),
                        }
                      : undefined
                  }
                  onEdit={() => setOpen({ kind: "account", id: account.id })}
                  onExtras={() => setOpen({ kind: "extras", id: account.id })}
                  onHistory={() => setOpen({ kind: "history", id: account.id })}
                  onConversations={() => setOpen({ kind: "conversations", id: account.id })}
                  onSignIn={() => setOpen({ kind: "signIn", account })}
                  onCopy={copy}
                />
              ))}
            </div>
            <footer>
              <button
                className={accounts.length === 0 ? "button primary" : "button"}
                title={shortcut("Mod+N")}
                disabled={!ready}
                onClick={() => setOpen({ kind: "signIn", account: null })}
              >
                <Plus />
                {t("addAccount")}
              </button>
            </footer>
          </section>

          <section className="projects" aria-labelledby="projects-title">
            <header className="projects-header">
              <h1 id="projects-title" tabIndex={-1}>{t("projects")}</h1>
              {accounts.length > 0 && (
                <button
                  className="icon-button"
                  title={`${t("searchTalks")} (${shortcut("Mod+K")})`}
                  aria-label={t("searchTalks")}
                  onClick={() => setOpen({ kind: "search" })}
                >
                  <MessageSquareText />
                </button>
              )}
              {projects.length > 1 && (
                <OrderMenu
                  value={projectOrder}
                  options={[
                    ["manual", t("orderManual")],
                    ["recent", t("orderRecent")],
                    ["name", t("orderName")],
                  ]}
                  onChange={(projectOrder) => setOrder({ projectOrder })}
                />
              )}
              {searchable && (
                <div className="search">
                  <Search />
                  <input
                    ref={searchField}
                    title={`${t("search")} (${shortcut("Mod+F")})`}
                    type="search"
                    aria-label={t("search")}
                    placeholder={t("search")}
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    onKeyDown={(event) => event.key === "Escape" && setSearch("")}
                  />
                  {search && (
                    <button
                      className="icon-button"
                      aria-label={t("clearSearch")}
                      onClick={(event) => {
                        setSearch("");
                        event.currentTarget.parentElement?.querySelector("input")?.focus();
                      }}
                    >
                      <X />
                    </button>
                  )}
                </div>
              )}
              <button
                className="icon-button"
                title={t("addSsh")}
                aria-label={t("addSsh")}
                onClick={() => setOpen({ kind: "ssh" })}
              >
                <Server />
              </button>
              <button className="button" title={shortcut("Mod+O")} onClick={addProject}>
                <FolderPlus />
                {t("addProject")}
              </button>
            </header>
            <div className="scroll">
              {guided && (
                <Guide
                  steps={steps}
                  onHide={() =>
                    run(() => backend.saveSettings({ ...state.settings, guideDone: true }))
                  }
                />
              )}
              {projects.length === 0 && guided ? null : projects.length === 0 ? (
                <div className="empty">
                  <h2>{t("noProjects")}</h2>
                  <p>{t("noProjectsHint")}</p>
                </div>
              ) : shownProjects.length === 0 ? (
                noResults
              ) : (
                <ul>
                  {shownProjects.map((project, index) => (
                    <ProjectRow
                      key={project.id}
                      project={project}
                      accounts={accounts}
                      ready={ready}
                      canOpenApp={state.app !== null}
                      hasBrowser={state.hasBrowser}
                      resumable={state.resumable.includes(project.id)}
                      missing={state.missing.includes(project.id)}
                      editors={editors}
                      expected={accounts.find((a) => a.id === state.expected[project.id])}
                      suggestion={accounts.find((a) => a.id === state.suggestions[project.id])}
                      reorder={
                        projects.length > 1 && !wanted && projectOrder === "manual"
                          ? {
                              onMove: (step) => {
                                const other = shownProjects[index + step];
                                // Pinned projects stay above the others.
                                if (other && other.pinned === project.pinned)
                                  run(() => backend.moveProject(project.id, other.id));
                              },
                              onDrop: (target) =>
                                run(() => backend.moveProject(project.id, target)),
                            }
                          : undefined
                      }
                      run={run}
                      onRemoved={(removed) =>
                        setNotice({
                          text: t("projectRemoved", { name: removed.project.name }),
                          undo: () => run(() => backend.restoreProject(removed)),
                        })
                      }
                      onCopy={copy}
                    />
                  ))}
                </ul>
              )}
            </div>
          </section>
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
      {editing && (
        <AccountDialog
          account={editing}
          others={accounts.filter((a) => a.id !== editing.id)}
          onClose={close}
          onSignIn={() => setOpen({ kind: "signIn", account: editing })}
        />
      )}
      {equipped && <ExtrasDialog account={equipped} onClose={close} />}
      {measured && <HistoryDialog account={measured} onClose={close} />}
      {talking && <ConversationsDialog account={talking} onClose={close} />}
      {open?.kind === "ssh" && <SshDialog onClose={close} />}
      {open?.kind === "usage" && <UsageDialog accounts={accounts} onClose={close} />}
      {open?.kind === "search" && <SearchDialog accounts={accounts} onClose={close} />}
      {open?.kind === "settings" && (
        <SettingsDialog state={state} updates={updates} onClose={close} />
      )}
      </Notify>
      </Privacy>
    </I18n>
  );
}
