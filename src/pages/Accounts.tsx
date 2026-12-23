import { Plus, RefreshCw } from "lucide-react";
import { useRef, useState } from "react";
import { type Account, backend } from "../backend";
import { AccountProblem, AppButton, AppState, Checked, Limits, Plan, useAccountMenu, Who } from "../components/account";
import { Grip, Menu, OrderMenu, Page, SearchField, Segments } from "../components/ui";
import { describe, useI18n } from "../i18n";
import { usePrivate } from "../privacy";
import { type Health, health, left, needsUser } from "../quota";
import { useShell } from "../shell";
import { shortcut } from "../shortcuts";

/** With fewer accounts than this, everything is visible anyway. */
const MANY = 5;

const byOrder = {
  quota: (a: Account, b: Account) => left(b) - left(a),
  recent: (a: Account, b: Account) => (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0),
};

/** Every word has to appear somewhere, in any order. */
export function matches(text: string, ...fields: (string | null | undefined)[]) {
  const all = fields.join("\n").toLowerCase();
  return text.toLowerCase().split(/\s+/).every((word) => all.includes(word));
}

export function Accounts({ from }: { from?: string }) {
  const { t } = useI18n();
  const { accounts, state, ready, run, save, signIn } = useShell();
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState<Health | "all">("all");
  const order = state.settings.accountOrder;
  const many = accounts.length >= MANY;
  // The field goes away with its text when enough accounts are removed.
  const wanted = many ? search.trim() : "";
  const active = accounts.filter((a) => !a.paused);
  const count = (id: Health) => active.filter((a) => health(a) === id).length;
  const groups = (
    [
      ["low", t("groupLow", { n: count("low") })],
      ["attention", t("groupAttention", { n: count("attention") })],
    ] as [Health, string][]
  ).filter(([id]) => count(id) > 0);
  // A group that has become empty would leave nothing to click to get back.
  const chosen = many && groups.some(([id]) => id === group) ? group : "all";
  const shown = accounts.filter(
    (a) =>
      matches(wanted, a.name, a.email, a.note) &&
      (chosen === "all" || (!a.paused && health(a) === chosen)),
  );
  if (order !== "manual") shown.sort(byOrder[order]);
  // Stable, so each part keeps the order from above.
  shown.sort((a, b) => Number(a.paused) - Number(b.paused));
  // Positions in a filtered or sorted list say nothing about the real order.
  const movable = accounts.length > 1 && !wanted && chosen === "all" && order === "manual";
  const refreshing = state.refreshing.length > 0;

  return (
    <Page
      title={t("accounts")}
      actions={
        <>
          {many && groups.length > 0 && (
            <Segments
              label={t("overview")}
              value={chosen}
              options={[
                { id: "all", label: t("allOf", { n: accounts.length }) },
                ...groups.map(([id, label]) => ({ id, label })),
              ]}
              onChange={setGroup}
            />
          )}
          {many && <SearchField label={t("searchAccounts")} value={search} onChange={setSearch} />}
          {accounts.length > 1 && (
            <OrderMenu
              value={order}
              options={[
                ["manual", t("orderManual")],
                ["quota", t("orderQuota")],
                ["recent", t("orderRecent")],
              ]}
              onChange={(accountOrder) => save({ accountOrder })}
            />
          )}
          {accounts.length > 0 && (
            <button
              className="icon-button"
              title={`${t("refreshAll")} (${shortcut("Mod+R")})`}
              aria-label={t("refreshAll")}
              disabled={!ready || refreshing}
              onClick={() => run(backend.refreshAll)}
            >
              <RefreshCw className={refreshing ? "spin" : undefined} />
            </button>
          )}
          <button
            className="button primary"
            title={shortcut("Mod+N")}
            disabled={!ready}
            onClick={() => signIn(null)}
          >
            <Plus />
            {t("addAccount")}
          </button>
        </>
      }
    >
      {accounts.length === 0 ? (
        <div className="empty">
          <h2>{t("noAccounts")}</h2>
          <p>{t("noAccountsHint")}</p>
        </div>
      ) : shown.length === 0 ? (
        <div className="empty">
          <p>{t("noResults", { text: wanted })}</p>
        </div>
      ) : (
        <ul className="lines">
          {shown.map((account, index) => (
            <Line
              key={account.id}
              account={account}
              focused={account.id === from}
              reorder={
                movable
                  ? {
                      onMove: (step) => {
                        const other = shown[index + step];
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
            />
          ))}
        </ul>
      )}
    </Page>
  );
}

function Line({
  account,
  focused,
  reorder,
}: {
  account: Account;
  /** Its page was just left. */
  focused: boolean;
  reorder: { onMove: (step: -1 | 1) => void; onDrop: (target: string) => void } | undefined;
}) {
  const { t } = useI18n();
  const shown = usePrivate();
  const { go, run, signIn } = useShell();
  const line = useRef<HTMLLIElement>(null);
  const menu = useAccountMenu(account);
  const signedOut = !account.paused && account.problem?.code === "signed_out";
  const wide = account.quota && !account.paused && !signedOut;
  return (
    <li
      ref={line}
      className="line account-line"
      data-color={account.color}
      data-paused={account.paused || undefined}
      data-item="account"
      data-id={account.id}
    >
      {reorder && <Grip name={account.name} {...reorder} />}
      <div className="line-main">
        <div className="line-name">
          <button
            className="cover"
            data-autofocus={focused || undefined}
            aria-label={t("detailsOf", { name: account.name })}
            onClick={() => go({ name: "account", id: account.id })}
          >
            <Who account={account} />
          </button>
          <Plan account={account} />
        </div>
        <p title={shown(account.note || (account.email ?? ""))}>
          {shown(account.note || (account.email ?? ""))}
        </p>
      </div>
      {wide ? (
        <Limits account={account} first />
      ) : (
        <p className="line-note" data-bad={signedOut || undefined}>
          {account.paused ? t("pausedHint") : signedOut && account.problem ? describe(t, account.problem) : null}
        </p>
      )}
      <div className="line-state">
        {!account.paused && (
          <>
            <AppState account={account} />
            {!needsUser(account) && <Checked account={account} />}
          </>
        )}
      </div>
      <div className="line-actions">
        {account.paused ? (
          <button
            className="button"
            onClick={() => run(() => backend.pauseAccount(account.id, false))}
          >
            {t("unpause")}
          </button>
        ) : signedOut ? (
          <button className="button" onClick={() => signIn(account)}>
            {t("signInAgain")}
          </button>
        ) : (
          <AppButton account={account} />
        )}
        <Menu label={t("accountActions", { name: account.name })} area={line} items={menu} />
      </div>
      <div className="line-more">
        <AccountProblem account={account} inLine />
      </div>
    </li>
  );
}
