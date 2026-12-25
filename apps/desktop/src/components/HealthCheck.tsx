import { Button } from "@antigravity-agent/ui";
import { Check, CircleAlert, TriangleAlert } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { type Account, backend, type Finding, type Problem, toProblem } from "../backend";
import { describe, type Key, useI18n } from "../i18n";
import { usePrivate } from "../privacy";
import { needsSignIn, needsUser } from "../quota";
import { useShell } from "../shell";
import { HelpLink, ProblemNote } from "./ui";

/** How it reads when it is fine, and when it isn't. */
const NAMES: Record<string, [Key, Key]> = {
  agy: ["checkAgy", "checkAgyBad"],
  signIn: ["checkSignIn", "checkSignInBad"],
  folder: ["checkFolder", "checkFolderBad"],
  app: ["checkApp", "checkAppBad"],
  proxy: ["checkProxy", "checkProxyBad"],
  ssh: ["checkSsh", "checkSshBad"],
  sshKey: ["checkSshKey", "checkSshKeyBad"],
  git: ["checkGit", "checkGitBad"],
  folders: ["checkFolders", "checkFoldersBad"],
};
const ICONS = { good: Check, notice: TriangleAlert, bad: CircleAlert };

/** Whether the account has everything it needs, with the way to fix what is wrong. */
export function HealthCheck({ account }: { account: Account }) {
  const { t } = useI18n();
  const shown = usePrivate();
  const { go, run, signIn, state } = useShell();
  const [findings, setFindings] = useState<Finding[] | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const look = useCallback(() => {
    setBusy(true);
    backend
      .checkAccount(account.id)
      .then(setFindings, (error) => setProblem(toProblem(error)))
      .finally(() => setBusy(false));
  }, [account.id]);
  // Again after something was changed or the quota was asked for.
  // biome-ignore lint: these are what the result depends on
  useEffect(look, [look, account.quota?.updatedAt, account.problem?.code, account.sshKey, account.proxy, account.shareSsh, state.app, state.agy?.version]);

  const options = () => go({ name: "account", id: account.id, tab: "options" });
  const programs = () => go({ name: "settings", section: "programs" });
  const fixes: Record<string, [Key, () => void]> = {
    agy: ["settings", programs],
    app: ["settings", programs],
    signIn: ["signInAgain", () => signIn(account)],
    folder: ["openFolder", () => run(() => backend.openFolder(account.id))],
    proxy: ["tabOptions", options],
    ssh: ["tabOptions", options],
    sshKey: ["tabOptions", options],
    git: ["tabOptions", options],
    folders: ["tabOptions", options],
  };
  const line = (
    id: string,
    kind: Finding["state"],
    label: string,
    detail: string | null,
    action?: ReactNode,
  ) => {
    const Icon = ICONS[kind];
    return (
      <li key={id} data-state={kind}>
        <Icon aria-label={t(kind === "good" ? "checkGood" : kind === "bad" ? "checkBad" : "checkNotice")} />
        <div>
          <span>{label}</span>
          {detail && <small>{shown(detail)}</small>}
        </div>
        {kind !== "good" && action}
      </li>
    );
  };
  return (
    <section aria-label={t("health")}>
      <div className="tab-head">
        <p>{t("healthHint")}</p>
        <Button small busy={busy} onClick={look}>
          {t("checkAgain")}
        </Button>
      </div>
      {problem && <ProblemNote problem={problem} />}
      {!findings && !problem && <p className="details-note">{t("loading")}</p>}
      {findings && (
        <ul className="checks" aria-busy={busy}>
          {/* What Google said when the quota was asked for. */}
          {!needsSignIn(account) && (account.quota || account.problem)
            ? line(
                "google",
                needsUser(account) ? "bad" : account.problem ? "notice" : "good",
                account.problem
                  ? describe(t, account.problem)
                  : t("checkGoogle"),
                null,
                <HelpLink
                  problem={account.problem}
                  accountId={account.id}
                  onProblem={(problem) => run(() => Promise.reject(problem))}
                />,
              )
            : null}
          {findings.map(({ id, state, detail }) => {
            const [label, fix] = fixes[id] ?? [];
            const name = NAMES[id] ? t(NAMES[id][state === "good" ? 0 : 1]) : id;
            return line(
              id,
              state,
              // It can also be somebody else who is signed in.
              id === "signIn" && account.problem && needsSignIn(account) ? shown(describe(t, account.problem)) : name,
              detail,
              label && fix && (
                <Button small onClick={fix}>
                  {t(label)}
                </Button>
              ),
            );
          })}
        </ul>
      )}
    </section>
  );
}
