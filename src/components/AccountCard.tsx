import { AppWindow, ChevronDown, FileText, GripVertical, Pencil, RefreshCw } from "lucide-react";
import { useId, useRef, useState } from "react";
import { type Account, type AppAccount, backend, type Bucket, type Quota } from "../backend";
import { ago, duration, useI18n } from "../i18n";
import { HelpLink, ProblemNote } from "./ui";

const DRAGGED = "application/x-antigravity-account";

/** The tightest limit decides whether the account can still be used. */
export function tightest(quota: Quota | null) {
  return quota?.groups
    .flatMap((group) => group.buckets.map((bucket) => ({ group: group.name, bucket })))
    .reduce<{ group: string; bucket: Bucket } | undefined>(
      (low, next) => (low && low.bucket.remaining <= next.bucket.remaining ? low : next),
      undefined,
    );
}

export function AccountCard({
  account,
  refreshing,
  now,
  appAccount,
  canOpenApp,
  running,
  expanded,
  onExpand,
  run,
  reorder,
  onEdit,
  onSignIn,
}: {
  account: Account;
  refreshing: boolean;
  now: number;
  appAccount: AppAccount | undefined;
  canOpenApp: boolean;
  /** Its desktop app is open. */
  running: boolean;
  expanded: boolean;
  onExpand: (expanded: boolean) => void;
  run: (action: () => Promise<unknown>) => Promise<void>;
  /** Missing when there is nothing to reorder. */
  reorder: { onMove: (step: -1 | 1) => void; onDrop: (id: string) => void } | undefined;
  onEdit: () => void;
  onSignIn: () => void;
}) {
  const { t, language } = useI18n();
  const { quota, problem } = account;
  const signedOut = problem?.code === "signed_out";
  const [opening, setOpening] = useState(false);
  const [closing, setClosing] = useState(false);
  const details = useId();
  const low = tightest(quota);
  const card = useRef<HTMLElement>(null);
  const [target, setTarget] = useState(false);

  const openApp = async () => {
    setOpening(true);
    await run(() => backend.openApp(account.id));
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
      data-drop={target || undefined}
      onDragOver={(event) => {
        if (!reorder || !event.dataTransfer.types.includes(DRAGGED)) return;
        event.preventDefault();
        setTarget(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setTarget(false);
      }}
      onDrop={(event) => {
        setTarget(false);
        const id = event.dataTransfer.getData(DRAGGED);
        if (!reorder || !id) return;
        event.preventDefault();
        if (id !== account.id) reorder.onDrop(id);
      }}
    >
      <header>
        {reorder && (
          <button
            className="grip"
            draggable
            title={t("moveHint")}
            aria-label={t("moveAccount", { name: account.name })}
            onDragStart={(event) => {
              event.dataTransfer.setData(DRAGGED, account.id);
              event.dataTransfer.effectAllowed = "move";
              if (card.current) event.dataTransfer.setDragImage(card.current, 12, 20);
            }}
            onKeyDown={(event) => {
              if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
              event.preventDefault();
              reorder.onMove(event.key === "ArrowUp" ? -1 : 1);
            }}
          >
            <GripVertical />
          </button>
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
        {canOpenApp && !signedOut && (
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
      {!problem && !quota && (
        <p className="muted">{refreshing ? t("checking") : t("quotaUnknown")}</p>
      )}
      <div className="details" id={details} hidden={!expanded}>
        {account.email && <p title={account.email}>{account.email}</p>}
        {account.note && <p className="note">{account.note}</p>}
        {!signedOut &&
          quota?.groups.map((group) => (
            <div className="group" key={group.name}>
              <h3>{group.name}</h3>
              {group.buckets.map((bucket) => (
                <Meter key={bucket.id} bucket={bucket} now={now} />
              ))}
            </div>
          ))}
        {quota && !signedOut && (
          <p className="muted">
            {now / 1000 - quota.updatedAt < 60
              ? t("justNow")
              : t("updated", { time: ago(language, quota.updatedAt, now) })}
          </p>
        )}
        <div className="actions">
          <button className="button" onClick={onEdit}>
            <Pencil />
            {t("edit")}
          </button>
          <button
            className="button"
            disabled={refreshing}
            // The result, including any problem, arrives with the next state.
            onClick={() => backend.refreshAccount(account.id).catch(() => {})}
          >
            <RefreshCw className={refreshing ? "spin" : undefined} />
            {t("refreshAll")}
          </button>
          {canOpenApp && (
            <button className="button" title={t("appLogsHint")} onClick={openLogs}>
              <FileText />
              {t("appLogs")}
            </button>
          )}
        </div>
      </div>
      {appAccount?.kind === "different" && (
        <p className="problem" role="alert">
          {t("appDifferent", { email: appAccount.email })}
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
  return (
    <div className="meter" data-level={percent < 10 ? "low" : percent < 30 ? "medium" : "high"}>
      <div>
        <span title={group}>{label}</span>
        <strong>{group ? `${window} · ${left}` : left}</strong>
      </div>
      <progress max={100} value={percent} aria-label={group ? `${group} · ${window}` : window} />
      {/* A closed card only makes room for this when the account is about to run out. */}
      {!Number.isNaN(until) && percent < (group ? 10 : 100) && (
        <small>{until > 0 ? t("resetsIn", { time: duration(language, until) }) : t("resetDue")}</small>
      )}
    </div>
  );
}
