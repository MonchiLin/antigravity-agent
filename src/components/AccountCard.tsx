import { AppWindow, Pencil, RefreshCw } from "lucide-react";
import { useState } from "react";
import { type Account, type AppAccount, backend, type Bucket } from "../backend";
import { ago, duration, useI18n } from "../i18n";
import { ProblemNote } from "./ui";

export function AccountCard({
  account,
  refreshing,
  now,
  appAccount,
  canOpenApp,
  run,
  onEdit,
  onSignIn,
}: {
  account: Account;
  refreshing: boolean;
  now: number;
  appAccount: AppAccount | undefined;
  canOpenApp: boolean;
  run: (action: () => Promise<unknown>) => Promise<void>;
  onEdit: () => void;
  onSignIn: () => void;
}) {
  const { t, language } = useI18n();
  const { quota, problem } = account;
  const signedOut = problem?.code === "signed_out";
  const [opening, setOpening] = useState(false);

  const openApp = async () => {
    setOpening(true);
    await run(() => backend.openApp(account.id));
    setOpening(false);
  };

  return (
    <article className="account" data-color={account.color}>
      <header>
        <div>
          <h2>{account.name}</h2>
          {account.email && <p title={account.email}>{account.email}</p>}
        </div>
        <button
          className="icon-button"
          title={t("refreshAccount", { name: account.name })}
          aria-label={t("refreshAccount", { name: account.name })}
          disabled={refreshing}
          // The result, including any problem, arrives with the next state.
          onClick={() => backend.refreshAccount(account.id).catch(() => {})}
        >
          <RefreshCw className={refreshing ? "spin" : undefined} />
        </button>
        <button
          className="icon-button"
          title={t("editAccount", { name: account.name })}
          aria-label={t("editAccount", { name: account.name })}
          onClick={onEdit}
        >
          <Pencil />
        </button>
      </header>

      {problem && <ProblemNote problem={problem} />}
      {signedOut && (
        <button className="button" onClick={onSignIn}>
          {t("signInAgain")}
        </button>
      )}
      {!signedOut &&
        quota?.groups.map((group) => (
          <div className="group" key={group.name}>
            <h3>{group.name}</h3>
            {group.buckets.map((bucket) => (
              <Meter key={bucket.id} bucket={bucket} now={now} />
            ))}
          </div>
        ))}
      {!problem && !quota && (
        <p className="muted">{refreshing ? t("checking") : t("quotaUnknown")}</p>
      )}
      {quota && !signedOut && (
        <p className="muted">
          {now / 1000 - quota.updatedAt < 60
            ? t("justNow")
            : t("updated", { time: ago(language, quota.updatedAt, now) })}
        </p>
      )}
      {canOpenApp && !signedOut && (
        <button className="button" disabled={opening} onClick={openApp}>
          <AppWindow />
          {t("openApp")}
        </button>
      )}
      {appAccount?.kind === "different" ? (
        <p className="problem" role="alert">
          {t("appDifferent", { email: appAccount.email })}
        </p>
      ) : (
        appAccount && (
          <p className="muted" role="status">
            {t(({ checking: "appChecking", match: "appMatch", unknown: "appUnknown" } as const)[appAccount.kind])}
          </p>
        )
      )}
    </article>
  );
}

function Meter({ bucket, now }: { bucket: Bucket; now: number }) {
  const { t, language } = useI18n();
  // Round down so an account never looks fuller than it is.
  const percent = Math.floor(bucket.remaining * 100);
  const label =
    bucket.window === "weekly" ? t("weekly") : bucket.window === "5h" ? t("fiveHour") : bucket.name;
  const until = bucket.resetsAt ? Date.parse(bucket.resetsAt) - now : Number.NaN;
  return (
    <div className="meter" data-level={percent < 10 ? "low" : percent < 30 ? "medium" : "high"}>
      <div>
        <span>{label}</span>
        <strong>{t("left", { percent })}</strong>
      </div>
      <progress max={100} value={percent} aria-label={label} />
      {!Number.isNaN(until) && percent < 100 && (
        <small>{until > 0 ? t("resetsIn", { time: duration(language, until) }) : t("resetDue")}</small>
      )}
    </div>
  );
}
