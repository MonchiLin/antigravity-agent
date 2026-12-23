import { Button, Note } from "@antigravity-agent/ui";
import {
  AppWindow,
  Copy,
  FileText,
  FolderOpen,
  MonitorUp,
  Pause,
  Play,
  RefreshCw,
  Settings2,
} from "lucide-react";
import { useContext, useState } from "react";
import { type Account, backend, type Bucket } from "../backend";
import { ago, describe, detailOf, useI18n } from "../i18n";
import { usePrivate } from "../privacy";
import { isStale } from "../quota";
import { useShell } from "../shell";
import { HelpLink, Limit, type MenuItem, Notify } from "./ui";

/** The account's colour and name. */
export function Who({ account }: { account: Account }) {
  return (
    <span className="who" data-color={account.color}>
      <i className="dot" />
      <span title={account.name}>{account.name}</span>
    </span>
  );
}

export function Plan({ account }: { account: Account }) {
  const { t } = useI18n();
  if (!account.plan) return null;
  // agy calls the free plan by the name of its quota.
  const name = account.plan.id === "free-tier" ? t("freePlan") : account.plan.name;
  // The part all plans share only takes up room.
  return (
    <span className="tag" title={name}>
      {name.replace(/^Google AI /, "")}
    </span>
  );
}

const find = (buckets: Bucket[], window: string) => buckets.find((b) => b.window === window);

/** The 5-hour and the weekly limit of each group of models, side by side. */
export function Limits({ account, first }: { account: Account; first?: boolean }) {
  const { t } = useI18n();
  const { now } = useShell();
  const groups = account.quota?.groups ?? [];
  return (
    <div className="limits">
      {(first ? groups.slice(0, 1) : groups).map((group) => (
        <div key={group.name} className="limit-group">
          {!first && <h3>{group.name}</h3>}
          <Limit bucket={find(group.buckets, "5h")} name={t("fiveHour")} now={now} short={first} />
          <Limit bucket={find(group.buckets, "weekly")} name={t("weekly")} now={now} short={first} />
          {group.buckets
            .filter((b) => b.window !== "5h" && b.window !== "weekly")
            .map((b) => (
              <Limit key={b.id} bucket={b} name={b.name} now={now} short={first} />
            ))}
        </div>
      ))}
    </div>
  );
}

/** When the quota was checked. Noticeable once that is too long ago. */
export function Checked({ account }: { account: Account }) {
  const { t, language } = useI18n();
  const { now, state } = useShell();
  const { quota } = account;
  if (state.refreshing.includes(account.id)) return <span className="muted">{t("checking")}</span>;
  if (!quota) return <span className="muted">{t("quotaUnknown")}</span>;
  const { refreshMinutes } = state.settings;
  const late = isStale(quota, refreshMinutes, now) && refreshMinutes > 0;
  return (
    <span className={late ? "stale" : "muted"}>
      {now / 1000 - quota.updatedAt < 60
        ? t("justNow")
        : t("updated", { time: ago(language, quota.updatedAt, now) })}
    </span>
  );
}

/** What is wrong with the account, with the way to solve it. */
export function AccountProblem({ account, inLine }: { account: Account; inLine?: boolean }) {
  const { t } = useI18n();
  const shown = usePrivate();
  const { run, signIn, state } = useShell();
  const { problem } = account;
  const app = state.appAccounts[account.id];
  const signedOut = problem?.code === "signed_out";
  const detail = problem && detailOf(problem);
  // A line of the list has its own place for being signed out.
  const wrong = problem && !account.paused && !(inLine && signedOut);
  if (!wrong && app?.kind !== "different" && app?.kind !== "stopped") return null;
  return (
    <div className="account-problems">
      {wrong && (
        <Note
          more={detail ? { label: t("details"), text: shown(detail) } : undefined}
          action={
            signedOut ? (
              <Button small kind="main" onClick={() => signIn(account)}>
                {t("signInAgain")}
              </Button>
            ) : (
              <HelpLink
                problem={problem}
                accountId={account.id}
                onProblem={(problem) => run(() => Promise.reject(problem))}
              />
            )
          }
        >
          {shown(describe(t, problem))}
        </Note>
      )}
      {app?.kind === "different" && <Note>{t("appDifferent", { email: shown(app.email) })}</Note>}
      {app?.kind === "stopped" && (
        <Note
          action={
            <Button small title={t("appLogsHint")} onClick={() => run(() => backend.openAppLogs(account.id))}>
              {t("appLogs")}
            </Button>
          }
        >
          {t("appStopped")}
        </Note>
      )}
    </div>
  );
}

/** Opens the account's desktop app, or closes it while it is open. */
export function AppButton({ account, small }: { account: Account; small?: boolean }) {
  const { t } = useI18n();
  const notify = useContext(Notify);
  const { state, run } = useShell();
  const [busy, setBusy] = useState(false);
  if (!state.app || account.paused || account.problem?.code === "signed_out") return null;
  const running = state.running.includes(account.id);
  const act = async () => {
    setBusy(true);
    await run(async () => {
      if (running) return backend.closeApp(account.id);
      await backend.openApp(account.id);
      notify({ text: t("appOpening", { name: account.name }) });
    });
    setBusy(false);
  };
  return (
    <button
      className={small ? "button small" : "button"}
      aria-label={t(running ? "closeAppFor" : "openAppFor", { name: account.name })}
      disabled={busy}
      onClick={act}
    >
      <AppWindow />
      {t(running ? "closeApp" : "openAppShort")}
    </button>
  );
}

/** The same with the new components. What is open says so, and can be closed. */
export function OpenApp({ account, kind, small }: {
  account: Account;
  kind?: "main" | "quiet";
  small?: boolean;
}) {
  const { t } = useI18n();
  const notify = useContext(Notify);
  const { state, run } = useShell();
  const [busy, setBusy] = useState(false);
  if (!state.app || account.paused || account.problem?.code === "signed_out") return null;
  const running = state.running.includes(account.id);
  const act = async () => {
    setBusy(true);
    await run(async () => {
      if (running) return backend.closeApp(account.id);
      await backend.openApp(account.id);
      notify({ text: t("appOpening", { name: account.name }) });
    });
    setBusy(false);
  };
  return (
    <Button
      kind={running ? "normal" : kind}
      small={small}
      busy={busy}
      icon={running ? <i className="open-dot" /> : undefined}
      aria-label={t(running ? "closeAppFor" : "openAppFor", { name: account.name })}
      title={running ? t("appRunning") : undefined}
      onClick={act}
    >
      {t(running ? "closeApp" : "openAppShort")}
    </Button>
  );
}

/** What the open app turned out to use, while it is open. */
export function AppState({ account }: { account: Account }) {
  const { t } = useI18n();
  const { state } = useShell();
  const kind = state.appAccounts[account.id]?.kind;
  if (!state.running.includes(account.id) && kind !== "checking") return null;
  const key = kind === "checking" ? "appChecking" : kind === "unknown" ? "appUnknown" : "appMatch";
  return (
    <span className="alive" role="status" title={t(key)}>
      {t(kind === "checking" ? "appCheckingShort" : kind === "unknown" ? "appUnknownShort" : "appRunning")}
    </span>
  );
}

/** The actions that aren't worth a button of their own. */
export function useAccountMenu(account: Account): (MenuItem | false | "" | null)[] {
  const { t } = useI18n();
  const notify = useContext(Notify);
  const { state, run, go, copy } = useShell();
  return [
    {
      label: t("tabOptions"),
      icon: <Settings2 />,
      onSelect: () => go({ name: "account", id: account.id, tab: "options" }),
    },
    !account.paused && {
      label: t("refreshAll"),
      icon: <RefreshCw />,
      disabled: state.refreshing.includes(account.id),
      // The result, including any problem, arrives with the next state.
      onSelect: () => backend.refreshAccount(account.id).catch(() => {}),
    },
    {
      label: t(account.paused ? "unpause" : "pause"),
      icon: account.paused ? <Play /> : <Pause />,
      onSelect: () => run(() => backend.pauseAccount(account.id, !account.paused)),
    },
    account.email && {
      label: t("copyEmail"),
      icon: <Copy />,
      onSelect: () => copy(account.email ?? "", t("emailCopied")),
    },
    state.app !== null &&
      !account.paused && {
        label: t("makeShortcut"),
        icon: <MonitorUp />,
        onSelect: () =>
          run(async () => {
            await backend.createShortcut(account.id);
            notify({ text: t("shortcutMade", { name: account.name }) });
          }),
      },
    {
      label: t("accountFolder"),
      icon: <FolderOpen />,
      onSelect: () => run(() => backend.openFolder(account.id)),
    },
    state.app !== null && {
      label: t("appLogs"),
      icon: <FileText />,
      onSelect: () => run(() => backend.openAppLogs(account.id)),
    },
  ];
}
