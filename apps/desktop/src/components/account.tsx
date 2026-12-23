import { Button, Note } from "@antigravity-agent/ui";
import {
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
import { type Account, backend } from "../backend";
import { describe, detailOf, useI18n } from "../i18n";
import { usePrivate } from "../privacy";
import { useShell } from "../shell";
import { HelpLink, type MenuItem, Notify } from "./ui";

/** The account's colour and name. */
export function Who({ account }: { account: Account }) {
  return (
    <span className="who" data-color={account.color}>
      <i className="dot" />
      <span title={account.name}>{account.name}</span>
    </span>
  );
}

/** What is wrong with the account, with the way to solve it. */
export function AccountProblem({ account }: { account: Account }) {
  const { t } = useI18n();
  const shown = usePrivate();
  const { run, signIn, state } = useShell();
  const { problem } = account;
  const app = state.appAccounts[account.id];
  const signedOut = problem?.code === "signed_out";
  const detail = problem && detailOf(problem);
  const wrong = problem && !account.paused;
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

/** Opens the account's desktop app. What is open says so, and can be closed. */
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
  const using = state.appAccounts[account.id]?.kind;
  const about = using === "checking" ? "appChecking" : using === "unknown" ? "appUnknown" : using ? "appMatch" : "appRunning";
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
      title={running ? t(about) : undefined}
      onClick={act}
    >
      {t(running ? "closeApp" : "openAppShort")}
    </Button>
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
