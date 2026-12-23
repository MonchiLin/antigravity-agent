import { RefreshCw } from "lucide-react";
import { useRef } from "react";
import { type Account, backend } from "../backend";
import { AccountOptions } from "../components/AccountOptions";
import { AccountProblem, AppButton, AppState, Checked, Limits, Plan, useAccountMenu, Who } from "../components/account";
import { Conversations } from "../components/Conversations";
import { Extras } from "../components/Extras";
import { HealthCheck } from "../components/HealthCheck";
import { History } from "../components/History";
import { Menu, Page, Tabs } from "../components/ui";
import { useI18n } from "../i18n";
import { usePrivate } from "../privacy";
import { type AccountTab, useShell } from "../shell";

/** One account with everything that belongs to it. */
export function AccountPage({ account, tab = "quota" }: { account: Account; tab?: AccountTab }) {
  const { t, language } = useI18n();
  const shown = usePrivate();
  const { go, run, state } = useShell();
  const page = useRef<HTMLDivElement>(null);
  const menu = useAccountMenu(account);
  const signedOut = account.problem?.code === "signed_out";
  const refreshing = state.refreshing.includes(account.id);

  return (
    <Page
      title={<Who account={account} />}
      lead={
        <>
          <Plan account={account} />
          {account.tags.map((tag) => (
            <span key={tag} className="tag">
              {tag}
            </span>
          ))}
          {account.email && <span>{shown(account.email)}</span>}
          <AppState account={account} />
        </>
      }
      onBack={{ label: t("back"), go: () => go({ name: "accounts", from: account.id }) }}
      actions={
        <>
          {account.paused ? (
            <button
              className="button"
              onClick={() => run(() => backend.pauseAccount(account.id, false))}
            >
              {t("unpause")}
            </button>
          ) : (
            <>
              <button
                className="icon-button"
                title={t("refreshAll")}
                aria-label={t("refreshAll")}
                disabled={refreshing}
                onClick={() => backend.refreshAccount(account.id).catch(() => {})}
              >
                <RefreshCw className={refreshing ? "spin" : undefined} />
              </button>
              <AppButton account={account} />
            </>
          )}
          <Menu label={t("accountActions", { name: account.name })} area={page} items={menu} />
        </>
      }
    >
      <div ref={page} className="account-page" data-color={account.color}>
        <AccountProblem account={account} />
        {account.note && <p className="note">{shown(account.note)}</p>}
        <Tabs
          label={account.name}
          value={tab}
          tabs={[
            { id: "quota", label: t("tabQuota") },
            { id: "health", label: t("health") },
            { id: "conversations", label: t("conversations") },
            { id: "extras", label: t("extras") },
            { id: "options", label: t("tabOptions") },
          ]}
          onChange={(tab) => go({ name: "account", id: account.id, tab })}
        />
        <div key={account.id} id="tab-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
          {tab === "quota" && (
            <>
              {account.paused && <p className="muted">{t("pausedHint")}</p>}
              {!signedOut && account.quota && <Limits account={account} />}
              {account.credits !== null && account.credits > 0 && !signedOut && (
                <p>
                  {t("credits")} <strong>{account.credits.toLocaleString(language)}</strong>
                </p>
              )}
              {!signedOut && <Checked account={account} />}
              <History account={account} />
            </>
          )}
          {tab === "health" && <HealthCheck account={account} />}
          {tab === "conversations" && <Conversations account={account} />}
          {tab === "extras" && <Extras account={account} />}
          {tab === "options" && <AccountOptions account={account} />}
        </div>
      </div>
    </Page>
  );
}
