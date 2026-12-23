import { FolderPlus, Play, RefreshCw, SquareTerminal } from "lucide-react";
import { type ReactNode, useContext, useEffect, useState } from "react";
import { type Account, backend, type Project, type Used } from "../backend";
import { Limits, Who } from "../components/account";
import { Bars, grouped, periods } from "../components/Bars";
import { Guide, type Step } from "../components/Guide";
import { Figure, HelpLink, Notify, Page } from "../components/ui";
import { add, all, dayOf, formats, hits, none, price } from "../format";
import { describe, duration, moment, useI18n } from "../i18n";
import { usePrivate } from "../privacy";
import { left, needsUser, percent } from "../quota";
import { useShell } from "../shell";
import { shortcut } from "../shortcuts";
import { waiting } from "../tasks";
import { Doing, ShowTask } from "./Tasks";

const RECENT = 5;
/** The days next to today's numbers. */
const DAYS = 14;
/** More than this would push the rest of the page out of sight. */
const FIRST = 4;

type Item = { id: string; color?: number; title: string; text: ReactNode; action: ReactNode };

/** Everything the user should do something about, the most urgent first. */
function useTodo(): Item[] {
  const { t, language } = useI18n();
  const shown = usePrivate();
  const notify = useContext(Notify);
  const { accounts, state, now, ready, run, go, signIn } = useShell();
  const active = accounts.filter((a) => !a.paused);

  const asks = waiting(state.tasks).map((task): Item => {
    const account = accounts.find((a) => a.id === task.accountId);
    return {
      id: `asks ${task.id}`,
      color: account?.color,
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
      id: `problem ${account.id}`,
      color: account.color,
      title: account.name,
      text: shown(describe(t, account.problem ?? { code: "unknown", detail: null })),
      action: signedOut ? (
        <button className="button" onClick={() => signIn(account)}>
          {t("signInAgain")}
        </button>
      ) : account.problem?.code === "verify" || account.problem?.code === "blocked" ? (
        <HelpLink
          problem={account.problem}
          accountId={account.id}
          onProblem={(problem) => run(() => Promise.reject(problem))}
        />
      ) : (
        <button className="button" onClick={() => go({ name: "account", id: account.id })}>
          {t("details")}
        </button>
      ),
    };
  });

  const wrong = active.flatMap((account): Item[] => {
    const app = state.appAccounts[account.id];
    if (app?.kind !== "different" && app?.kind !== "stopped") return [];
    return [
      {
        id: `app ${account.id}`,
        color: account.color,
        title: account.name,
        text:
          app.kind === "different" ? t("appDifferent", { email: shown(app.email) }) : t("appStopped"),
        action: (
          <button className="button" onClick={() => go({ name: "account", id: account.id })}>
            {t("details")}
          </button>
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
        id: `move ${project.id}`,
        color: from.color,
        title: project.name,
        text: t("moveHintLow", { from: from.name, to: to.name, percent: percent(left(to)) }),
        action: (
          <button
            className="button"
            disabled={!ready}
            onClick={() =>
              run(async () => {
                await backend.switchProject(project.id);
                notify({ text: t("projectSwitched", { name: project.name, account: to.name }) });
              })
            }
          >
            {t("switchTo", { name: to.name })}
          </button>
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
        id: `ending ${account.id}`,
        color: account.color,
        title: account.name,
        text: t("runsOut", { time: duration(language, at - now), at: moment(language, at, now) }),
        action: (
          <button className="button" onClick={() => go({ name: "account", id: account.id })}>
            {t("details")}
          </button>
        ),
      },
    ];
  });

  const gone = state.projects.filter((p) => state.missing.includes(p.id)).map(
    (project): Item => ({
      id: `gone ${project.id}`,
      title: project.name,
      text: t("folderGone"),
      action: (
        <button className="button" onClick={() => go({ name: "projects", id: project.id })}>
          {t("details")}
        </button>
      ),
    }),
  );
  return [...asks, ...broken, ...wrong, ...moves, ...ending, ...gone];
}

export function Home({ steps }: { steps: Step[] | null }) {
  const { t } = useI18n();
  const { accounts, state, ready, run, save, go, addProject } = useShell();
  const todo = useTodo();
  const [whole, setWhole] = useState(false);
  const cut = !whole && todo.length > FIRST + 1;
  const refreshing = state.refreshing.length > 0;
  const active = accounts.filter((a) => !a.paused && a.quota && !needsUser(a));
  const recent = [...state.projects]
    .sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0))
    .slice(0, RECENT);
  return (
    <Page
      title={t("home")}
      actions={
        <>
          {accounts.length > 0 && (
            <button
              className="button"
              title={shortcut("Mod+R")}
              disabled={!ready || refreshing}
              onClick={() => run(backend.refreshAll)}
            >
              <RefreshCw className={refreshing ? "spin" : undefined} />
              {t("refreshAll")}
            </button>
          )}
          <button className="button" title={shortcut("Mod+O")} onClick={addProject}>
            <FolderPlus />
            {t("addProject")}
          </button>
        </>
      }
    >
      {steps && <Guide steps={steps} onHide={() => save({ guideDone: true })} />}
      {todo.length > 0 && (
        <section aria-labelledby="todo-title">
          <h2 id="todo-title">{t("todo")}</h2>
          <ul className="todo">
            {(cut ? todo.slice(0, FIRST) : todo).map(({ id, color, title, text, action }) => (
              <li key={id} data-color={color}>
                <i className="dot" data-empty={color === undefined || undefined} />
                <div>
                  <strong>{title}</strong>
                  <p>{text}</p>
                </div>
                {action}
              </li>
            ))}
          </ul>
          {cut && (
            <button className="link after" onClick={() => setWhole(true)}>
              {t("todoMore", { n: todo.length - FIRST })}
            </button>
          )}
        </section>
      )}
      <div className="home">
        {active.length > 0 && (
          <section aria-labelledby="quota-title">
            <header className="part-head">
              <h2 id="quota-title">{t("quotaOf")}</h2>
              <button className="link" onClick={() => go({ name: "accounts" })}>
                {t("allAccounts")}
              </button>
            </header>
            <ul className="lines">
              {active.map((account) => (
                <QuotaLine key={account.id} account={account} />
              ))}
            </ul>
          </section>
        )}
        {accounts.length > 0 && <Today />}
      </div>
      {recent.length > 0 && (
        <section aria-labelledby="recent-title">
          <header className="part-head">
            <h2 id="recent-title">{t("recentProjects")}</h2>
            <button className="link" onClick={() => go({ name: "projects" })}>
              {t("allProjects")}
            </button>
          </header>
          <ul className="lines">
            {recent.map((project) => (
              <ProjectLine key={project.id} project={project} />
            ))}
          </ul>
        </section>
      )}
    </Page>
  );
}

function QuotaLine({ account }: { account: Account }) {
  const { t } = useI18n();
  const { go } = useShell();
  return (
    <li className="line quota-line" data-color={account.color}>
      <button
        className="cover"
        aria-label={t("detailsOf", { name: account.name })}
        onClick={() => go({ name: "account", id: account.id })}
      >
        <Who account={account} />
      </button>
      <Limits account={account} first />
    </li>
  );
}

function ProjectLine({ project }: { project: Project }) {
  const { t } = useI18n();
  const shown = usePrivate();
  const { accounts, state, ready, open, go } = useShell();
  const [opening, setOpening] = useState(false);
  const account = accounts.find((a) => a.id === project.accountId);
  const usable = ready && !!account && !opening && !state.missing.includes(project.id);
  const start = async (how?: "resume") => {
    setOpening(true);
    await open(project, how);
    setOpening(false);
  };
  return (
    <li className="line project-line">
      <div className="line-main">
        <button className="cover" onClick={() => go({ name: "projects", id: project.id })}>
          {project.name}
        </button>
        <p title={shown(project.path)}>{shown(project.path)}</p>
      </div>
      {account && <Who account={account} />}
      <div className="line-actions">
        {state.resumable.includes(project.id) && (
          <button
            className="icon-button"
            title={t("resume")}
            aria-label={`${t("resume")}: ${project.name}`}
            disabled={!usable}
            onClick={() => start("resume")}
          >
            <Play />
          </button>
        )}
        <button
          className="button"
          aria-label={`${t("open")}: ${project.name}`}
          disabled={!usable}
          onClick={() => start()}
        >
          <SquareTerminal />
          {t("open")}
        </button>
      </div>
    </li>
  );
}

/** What was used since midnight. */
function Today() {
  const { t, language } = useI18n();
  const { go, state } = useShell();
  const [used, setUsed] = useState<Used[] | null>(null);
  // Checks of the quota are a good moment to look again.
  const checked = Math.max(0, ...state.accounts.map((a) => a.quota?.updatedAt ?? 0));
  useEffect(() => {
    backend.tokenUsage().then(setUsed, () => {});
  }, [checked]);
  if (!used) return null;
  const today = used.filter((u) => u.at * 1000 >= dayOf(Date.now()));
  const sum = none();
  for (const item of today) add(sum, item);
  const { short, exact, money, share } = formats(language);
  const rate = hits(sum);
  const spent = price(today);
  const { list } = periods(DAYS, undefined);
  const recent = used.filter((u) => u.at * 1000 >= list[0]);
  return (
    <section aria-labelledby="today-title">
      <header className="part-head">
        <h2 id="today-title">{t("today")}</h2>
        <button className="link" onClick={() => go({ name: "usage" })}>
          {t("allUsage")}
        </button>
      </header>
      {all(sum) === 0 ? (
        <p className="muted">{t("todayNone")}</p>
      ) : (
        <dl className="figures">
          <Figure name="token" hint={exact(all(sum))} value={short(all(sum))} />
          <Figure name={t("cost")} hint={t("costHint")} value={money(spent.value)} />
          <Figure name={t("cacheHits")} hint={t("cacheHitsHint")} value={rate === null ? "–" : share(rate)} />
        </dl>
      )}
      {recent.length > 0 && (
        <>
          <h3>{t("lastDays", { n: DAYS })}</h3>
          <Bars
            small
            view={{ list, monthly: false, bars: grouped(recent, (u) => dayOf(u.at * 1000)) }}
          />
        </>
      )}
    </section>
  );
}
