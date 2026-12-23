import {
  AppWindow,
  Blocks,
  ChartLine,
  ChevronDown,
  Copy,
  FileText,
  FolderOpen,
  MessagesSquare,
  MonitorUp,
  Pause,
  Pencil,
  Play,
  RefreshCw,
} from "lucide-react";
import { useContext, useId, useRef, useState } from "react";
import { type Account, type AppAccount, backend, type Bucket, type Quota } from "../backend";
import { ago, duration, moment, useI18n } from "../i18n";
import { usePrivate } from "../privacy";
import { Grip, HelpLink, Menu, Notify, ProblemNote } from "./ui";

/** The tightest limit decides whether the account can still be used. */
export function tightest(quota: Quota | null) {
  return quota?.groups
    .flatMap((group) => group.buckets.map((bucket) => ({ group: group.name, bucket })))
    // After its reset the old number says nothing any more.
    .filter(({ bucket }) => !bucket.resetsAt || Date.parse(bucket.resetsAt) > Date.now())
    .reduce<{ group: string; bucket: Bucket } | undefined>(
      (low, next) => (low && low.bucket.remaining <= next.bucket.remaining ? low : next),
      undefined,
    );
}

export function AccountCard({
  account,
  refreshing,
  refreshMinutes,
  now,
  appAccount,
  canOpenApp,
  running,
  expanded,
  onExpand,
  run,
  reorder,
  onEdit,
  onConversations,
  onHistory,
  onExtras,
  onSignIn,
  onCopy,
}: {
  account: Account;
  refreshing: boolean;
  /** Time between automatic checks, or 0 without them. */
  refreshMinutes: number;
  now: number;
  appAccount: AppAccount | undefined;
  canOpenApp: boolean;
  /** Its desktop app is open. */
  running: boolean;
  expanded: boolean;
  onExpand: (expanded: boolean) => void;
  run: (action: () => Promise<unknown>) => Promise<void>;
  /** Missing when there is nothing to reorder. */
  reorder: { onMove: (step: -1 | 1) => void; onDrop: (target: string) => void } | undefined;
  onEdit: () => void;
  onConversations: () => void;
  onHistory: () => void;
  onExtras: () => void;
  onSignIn: () => void;
  onCopy: (text: string, done: string) => void;
}) {
  const { t, language } = useI18n();
  const { quota, problem } = account;
  const signedOut = problem?.code === "signed_out";
  const [opening, setOpening] = useState(false);
  const [closing, setClosing] = useState(false);
  const card = useRef<HTMLElement>(null);
  const shown = usePrivate();
  const notify = useContext(Notify);
  const details = useId();
  const low = tightest(quota);
  const age = quota ? now / 1000 - quota.updatedAt : 0;
  // Two checks in a row are missing. Without automatic checks an hour is worth a
  // mention, but nothing is wrong.
  const stale = age > (refreshMinutes > 0 ? 2 * refreshMinutes + 5 : 60) * 60;
  const checkedAgo =
    age < 60 ? t("justNow") : t("updated", { time: ago(language, quota?.updatedAt ?? 0, now) });


  const openApp = async () => {
    setOpening(true);
    await run(async () => {
      await backend.openApp(account.id);
      notify({ text: t("appOpening", { name: account.name }) });
    });
    setOpening(false);
  };

  const openLogs = () => run(() => backend.openAppLogs(account.id));

  const closeApp = async () => {
    setClosing(true);
    await run(() => backend.closeApp(account.id));
    setClosing(false);
  };

  return (
    <article
      ref={card}
      className="account"
      data-color={account.color}
      data-paused={account.paused || undefined}
      data-item="account"
      data-id={account.id}
    >
      <header>
        {reorder && (
          <Grip name={account.name} {...reorder} />
        )}
        <div>
          <h2>
            <span className="name" title={account.name}>
              {account.name}
            </span>
            {account.plan && (
              // agy calls the free plan by the name of its quota.
              <span className="plan">
                {account.plan.id === "free-tier" ? t("freePlan") : account.plan.name}
              </span>
            )}
          </h2>
        </div>
        {canOpenApp && !signedOut && !account.paused && (
          <button
            className="icon-button"
            title={t("openApp")}
            aria-label={t("openAppFor", { name: account.name })}
            disabled={opening}
            onClick={openApp}
          >
            <AppWindow />
          </button>
        )}
        <Menu
          label={t("accountActions", { name: account.name })}
          area={card}
          items={[
            { label: t("edit"), icon: <Pencil />, onSelect: onEdit },
            {
              label: t(account.paused ? "unpause" : "pause"),
              icon: account.paused ? <Play /> : <Pause />,
              onSelect: () => run(() => backend.pauseAccount(account.id, !account.paused)),
            },
            !account.paused && {
              label: t("refreshAll"),
              icon: <RefreshCw />,
              disabled: refreshing,
              // The result, including any problem, arrives with the next state.
              onSelect: () => backend.refreshAccount(account.id).catch(() => {}),
            },
            account.email && {
              label: t("copyEmail"),
              icon: <Copy />,
              onSelect: () => onCopy(account.email ?? "", t("emailCopied")),
            },
            quota && { label: t("history"), icon: <ChartLine />, onSelect: onHistory },
            { label: t("extras"), icon: <Blocks />, onSelect: onExtras },
            { label: t("conversations"), icon: <MessagesSquare />, onSelect: onConversations },
            {
              label: t("accountFolder"),
              icon: <FolderOpen />,
              onSelect: () => run(() => backend.openFolder(account.id)),
            },
            canOpenApp &&
              !account.paused && {
                label: t("makeShortcut"),
                icon: <MonitorUp />,
                onSelect: () =>
                  run(async () => {
                    await backend.createShortcut(account.id);
                    notify({ text: t("shortcutMade", { name: account.name }) });
                  }),
              },
            canOpenApp && { label: t("appLogs"), icon: <FileText />, onSelect: openLogs },
          ]}
        />
        <button
          className="icon-button"
          title={t(expanded ? "showLess" : "showMore")}
          aria-label={t("detailsOf", { name: account.name })}
          aria-expanded={expanded}
          aria-controls={details}
          onClick={() => onExpand(!expanded)}
        >
          <ChevronDown className="chevron" />
        </button>
      </header>

      {account.paused ? (
        <div className="running">
          <p className="muted">{t("pausedHint")}</p>
          <button
            className="button small"
            onClick={() => run(() => backend.pauseAccount(account.id, false))}
          >
            {t("unpause")}
          </button>
        </div>
      ) : (
        <>
          {problem && <ProblemNote problem={problem} />}
          <HelpLink
            problem={problem}
            accountId={account.id}
            onProblem={(problem) => run(() => Promise.reject(problem))}
          />
          {signedOut && (
            <button className="button" onClick={onSignIn}>
              {t("signInAgain")}
            </button>
          )}
          {!signedOut && !expanded && low && <Meter bucket={low.bucket} group={low.group} now={now} />}
          {!expanded && !signedOut && quota && (stale || !low) && (
            <p className={stale && refreshMinutes > 0 ? "stale" : "muted"}>
              {low ? checkedAgo : `${t("wasReset")} · ${checkedAgo}`}
            </p>
          )}
          {!problem && !quota && (
            <p className="muted">{refreshing ? t("checking") : t("quotaUnknown")}</p>
          )}
        </>
      )}
      <div className="details" id={details} hidden={!expanded}>
        {account.email && <p title={shown(account.email)}>{shown(account.email)}</p>}
        {account.note && <p className="note">{shown(account.note)}</p>}
        {!signedOut &&
          quota?.groups.map((group) => (
            <div className="group" key={group.name}>
              <h3>{group.name}</h3>
              {group.buckets.map((bucket) => (
                <Meter key={bucket.id} bucket={bucket} now={now} />
              ))}
            </div>
          ))}
        {account.credits !== null && account.credits > 0 && !signedOut && (
          <div className="credits">
            <span>{t("credits")}</span>
            <strong>{account.credits.toLocaleString(language)}</strong>
          </div>
        )}
        {quota && !signedOut && (
          <p className={stale && refreshMinutes > 0 ? "stale" : "muted"}>{checkedAgo}</p>
        )}
      </div>
      {appAccount?.kind === "different" && (
        <p className="problem" role="alert">
          {t("appDifferent", { email: shown(appAccount.email) })}
        </p>
      )}
      {appAccount?.kind === "stopped" && (
        <div className="problem" role="alert">
          <div>
            <p>{t("appStopped")}</p>
          </div>
          <button className="button small" title={t("appLogsHint")} onClick={openLogs}>
            {t("appLogs")}
          </button>
        </div>
      )}
      {(running || (appAccount && appAccount.kind !== "stopped")) && (
        <div className="running">
          <p className="muted" role="status">
            {t(appAccount?.kind === "checking" ? "appChecking" : appAccount?.kind === "unknown" ? "appUnknown" : "appMatch")}
          </p>
          {running && (
            <button
              className="button small"
              aria-label={t("closeAppFor", { name: account.name })}
              disabled={closing}
              onClick={closeApp}
            >
              {t("close")}
            </button>
          )}
        </div>
      )}
    </article>
  );
}

function Meter({ bucket, group, now }: { bucket: Bucket; group?: string; now: number }) {
  const { t, language } = useI18n();
  // Round down so an account never looks fuller than it is.
  const percent = Math.floor(bucket.remaining * 100);
  const window =
    bucket.window === "weekly" ? t("weekly") : bucket.window === "5h" ? t("fiveHour") : bucket.name;
  const label = group ?? window;
  const left = t("left", { percent });
  const until = bucket.resetsAt ? Date.parse(bucket.resetsAt) - now : Number.NaN;
  const runsOut = bucket.runsOut ? bucket.runsOut * 1000 : 0;
  // After its reset the old number says nothing any more.
  if (until <= 0) {
    return (
      <div className="meter">
        <div>
          <span title={group}>{label}</span>
          <span className="muted">{t("wasReset")}</span>
        </div>
      </div>
    );
  }
  return (
    <div className="meter" data-level={percent < 10 ? "low" : percent < 30 ? "medium" : "high"}>
      <div>
        <span title={group}>{label}</span>
        <strong>{group ? `${window} · ${left}` : left}</strong>
      </div>
      <progress max={100} value={percent} aria-label={group ? `${group} · ${window}` : window} />
      {/* A closed card only makes room for this when the account is about to run out. */}
      {!Number.isNaN(until) && percent < (group ? 10 : 100) && (
        <small>
          {t("resetsIn", {
            time: duration(language, until),
            at: moment(language, now + until, now),
          })}
        </small>
      )}
      {runsOut > now && (
        <small className="forecast">
          {t("runsOut", {
            time: duration(language, runsOut - now),
            at: moment(language, runsOut, now),
          })}
        </small>
      )}
    </div>
  );
}
