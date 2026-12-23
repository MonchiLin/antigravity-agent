import { Button, IconButton, Letter, Menu, Page, Tabs } from "@antigravity-agent/ui";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { useRef } from "react";
import { type Account, backend } from "../backend";
import { AccountOptions } from "../components/AccountOptions";
import { AccountQuota } from "../components/AccountQuota";
import { AccountProblem, OpenApp, useAccountMenu } from "../components/account";
import { Conversations } from "../components/Conversations";
import { Extras } from "../components/Extras";
import { HealthCheck } from "../components/HealthCheck";
import { useI18n } from "../i18n";
import { usePrivate } from "../privacy";
import { type AccountTab, useShell } from "../shell";

/** One account with everything that belongs to it. */
export function AccountPage({ account, tab = "quota" }: { account: Account; tab?: AccountTab }) {
  const { t } = useI18n();
  const shown = usePrivate();
  const { go, run, state } = useShell();
  const page = useRef<HTMLDivElement>(null);
  const menu = useAccountMenu(account);
  // agy calls the free plan by the name of its quota.
  const plan = account.plan && (account.plan.id === "free-tier" ? t("freePlan") : account.plan.name);
  const using = state.appAccounts[account.id]?.kind;

  return (
    <Page
      title={
        <span className="page-name">
          <Letter name={account.name} hue={account.color} />
          <span title={account.name}>{account.name}</span>
        </span>
      }
      back={
        <IconButton name={t("back")} onClick={() => go({ name: "accounts", from: account.id })}>
          <ArrowLeft />
        </IconButton>
      }
      actions={
        <>
          {account.paused ? (
            <Button onClick={() => run(() => backend.pauseAccount(account.id, false))}>{t("unpause")}</Button>
          ) : (
            <>
              <IconButton
                name={t("refreshAll")}
                busy={state.refreshing.includes(account.id)}
                onClick={() => backend.refreshAccount(account.id).catch(() => {})}
              >
                <RefreshCw />
              </IconButton>
              <OpenApp account={account} kind="main" />
            </>
          )}
          <Menu label={t("accountActions", { name: account.name })} area={page} items={menu} />
        </>
      }
    >
      <div ref={page} className="account-page">
        <div className="account-about">
          {plan && <span>{plan}</span>}
          {account.email && <span>{shown(account.email)}</span>}
          {account.tags.map((tag) => (
            <small key={tag} className="tag-small">
              {tag}
            </small>
          ))}
          {(using === "checking" || using === "unknown") && (
            <span role="status" title={t(using === "checking" ? "appChecking" : "appUnknown")}>
              {t(using === "checking" ? "appCheckingShort" : "appUnknownShort")}
            </span>
          )}
        </div>
        {account.note && <p className="account-note">{shown(account.note)}</p>}
        <AccountProblem account={account} />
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
        >
          <div key={account.id}>
            {tab === "quota" && <AccountQuota account={account} />}
            {tab === "health" && <HealthCheck account={account} />}
            {tab === "conversations" && <Conversations account={account} />}
            {tab === "extras" && <Extras account={account} />}
            {tab === "options" && <AccountOptions account={account} />}
          </div>
        </Tabs>
      </div>
    </Page>
  );
}
