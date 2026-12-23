import { ArrowRight, ListChecks, Plus, RefreshCw } from "lucide-react";
import { useContext, useRef, useState } from "react";
import { type Account, backend } from "../backend";
import { AccountProblem, AppButton, AppState, Checked, Limits, Plan, useAccountMenu, Who } from "../components/account";
import { editOf } from "../components/AccountOptions";
import { allTags } from "../components/Tags";
import { Grip, Menu, Notify, OrderMenu, Page, SearchField, Segments } from "../components/ui";
import { describe, moment, useI18n } from "../i18n";
import { usePrivate } from "../privacy";
import { type Health, health, left, needsUser, percent } from "../quota";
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
  const [tag, setTag] = useState("");
  const [chosenIds, setChosen] = useState<Set<string> | null>(null);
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
  const tags = allTags(accounts);
  // The last account with it may have lost it.
  const only = tags.includes(tag) ? tag : "";
  const shown = accounts.filter(
    (a) =>
      matches(wanted, a.name, a.email, a.note, a.tags.join(" ")) &&
      (!only || a.tags.includes(only)) &&
      (chosen === "all" || (!a.paused && health(a) === chosen)),
  );
  if (order !== "manual") shown.sort(byOrder[order]);
  // Stable, so each part keeps the order from above.
  shown.sort((a, b) => Number(a.paused) - Number(b.paused));
  // Positions in a filtered or sorted list say nothing about the real order.
  const picking = chosenIds !== null;
  const picked = shown.filter((a) => chosenIds?.has(a.id));
  const movable = accounts.length > 1 && !picking && !only && !wanted && chosen === "all" && order === "manual";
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
          {tags.length > 0 && (
            <select aria-label={t("tags")} value={only} onChange={(e) => setTag(e.target.value)}>
              <option value="">{t("allTags")}</option>
              {tags.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          )}
          {accounts.length > 1 && (
            <button
              className="icon-button"
              title={t("chooseSeveral")}
              aria-label={t("chooseSeveral")}
              aria-pressed={picking}
              onClick={() => setChosen(picking ? null : new Set())}
            >
              <ListChecks />
            </button>
          )}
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
              picked={chosenIds ? chosenIds.has(account.id) : undefined}
              onPick={() => {
                const next = new Set(chosenIds);
                if (!next.delete(account.id)) next.add(account.id);
                setChosen(next);
              }}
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
      {picking && (
        <Several
          accounts={picked}
          all={shown}
          onChoose={(list) => setChosen(new Set(list.map((a) => a.id)))}
          onClose={() => setChosen(null)}
        />
      )}
      <Switches />
    </Page>
  );
}

function Line({
  account,
  focused,
  picked,
  onPick,
  reorder,
}: {
  account: Account;
  /** Its page was just left. */
  focused: boolean;
  /** Undefined while accounts aren't being chosen. */
  picked: boolean | undefined;
  onPick: () => void;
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
      data-picked={picked || undefined}
      data-item="account"
      data-id={account.id}
    >
      {reorder && <Grip name={account.name} {...reorder} />}
      {picked !== undefined && (
        <input
          type="checkbox"
          aria-label={t("chooseNamed", { name: account.name })}
          checked={picked}
          onChange={onPick}
        />
      )}
      <div className="line-main">
        <div className="line-name">
          <button
            className="cover"
            data-autofocus={focused || undefined}
            aria-label={t(picked === undefined ? "detailsOf" : "chooseNamed", { name: account.name })}
            onClick={() => (picked === undefined ? go({ name: "account", id: account.id }) : onPick())}
          >
            <Who account={account} />
          </button>
          <Plan account={account} />
          {account.tags.slice(0, 2).map((tag) => (
            <span key={tag} className="tag">
              {tag}
            </span>
          ))}
          {account.tags.length > 2 && (
            <span className="tag" title={account.tags.slice(2).join(", ")}>
              +{account.tags.length - 2}
            </span>
          )}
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

/** What can be done with several accounts at once, always in sight. */
function Several({
  accounts,
  all,
  onChoose,
  onClose,
}: {
  accounts: Account[];
  all: Account[];
  onChoose: (accounts: Account[]) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const notify = useContext(Notify);
  const { state, run, accounts: every } = useShell();
  const [busy, setBusy] = useState(false);
  const [tag, setTag] = useState("");
  const n = accounts.length;
  const usable = accounts.filter((a) => !a.paused && a.problem?.code !== "signed_out");
  const active = accounts.filter((a) => !a.paused);
  /** One after the other. The first problem ends it and is shown. */
  const each = async (list: Account[], action: (account: Account) => Promise<unknown>) => {
    setBusy(true);
    await run(async () => {
      for (const account of list) await action(account);
      notify({ text: t("doneFor", { n: list.length }) });
    });
    setBusy(false);
  };
  const name = tag.trim();
  const having = accounts.filter((a) => a.tags.includes(name));
  const changeTag = async (add: boolean) => {
    await each(add ? accounts.filter((a) => !a.tags.includes(name)) : having, (a) =>
      backend.editAccount(a.id, {
        ...editOf(a),
        tags: add ? [...a.tags, name] : a.tags.filter((other) => other !== name),
      }),
    );
    setTag("");
  };
  return (
    <div className="bar several" role="toolbar" aria-label={t("chooseSeveral")}>
      <p>{n > 0 ? t("chosenCount", { n }) : t("chooseHint")}</p>
      <button className="button" disabled={busy} onClick={() => onChoose(n === all.length ? [] : all)}>
        {t(n === all.length ? "chooseNone" : "chooseAll")}
      </button>
      {n > 0 && (
        <>
          <button
            className="button"
            disabled={busy || active.length === 0}
            onClick={() => each(active, (a) => backend.refreshAccount(a.id))}
          >
            {t("refreshAll")}
          </button>
          {state.app !== null && (
            <button
              className="button"
              disabled={busy || usable.length === 0}
              onClick={() => each(usable, (a) => backend.openApp(a.id))}
            >
              {t("openAppShort")}
            </button>
          )}
          <button
            className="button"
            disabled={busy}
            onClick={() =>
              each(
                active.length > 0 ? active : accounts,
                (a) => backend.pauseAccount(a.id, active.length > 0),
              )
            }
          >
            {t(active.length > 0 ? "pause" : "unpause")}
          </button>
          <span className="several-tag">
            <input
              list="several-tags"
              maxLength={20}
              aria-label={t("tags")}
              placeholder={t("addTag")}
              value={tag}
              onChange={(event) => setTag(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing && name && having.length < n)
                  changeTag(true);
              }}
            />
            <datalist id="several-tags">
              {allTags(every).map((tag) => (
                <option key={tag} value={tag} />
              ))}
            </datalist>
            {name && (
              <button className="button" disabled={busy} onClick={() => changeTag(having.length < n)}>
                {t(having.length < n ? "add" : "remove")}
              </button>
            )}
          </span>
        </>
      )}
      <button className="button primary" disabled={busy} onClick={onClose}>
        {t("done")}
      </button>
    </div>
  );
}

const FEW = 5;

/** Which projects went on with another account, when and why. */
function Switches() {
  const { t, language } = useI18n();
  const { state, now, accounts } = useShell();
  const [whole, setWhole] = useState(false);
  const { switches } = state;
  if (switches.length === 0) return null;
  const color = (name: string) => accounts.find((a) => a.name === name)?.color;
  return (
    <section className="switches" aria-labelledby="switches-title">
      <h2 id="switches-title">{t("switchHistory")}</h2>
      <ul>
        {(whole ? switches : switches.slice(0, FEW)).map((entry) => (
          <li key={`${entry.at} ${entry.project}`}>
            <time>{moment(language, entry.at * 1000, now)}</time>
            <strong>{entry.project}</strong>
            <span className="who" data-color={color(entry.from)}>
              <i className="dot" />
              <span>{entry.from}</span>
            </span>
            <ArrowRight aria-label={t("switchedTo")} />
            <span className="who" data-color={color(entry.to)}>
              <i className="dot" />
              <span>{entry.to}</span>
            </span>
            <small>
              {[
                entry.left !== null && t("left", { percent: percent(entry.left) }),
                t(entry.auto ? "switchedAuto" : "switchedByUser"),
                entry.conversation && t("switchedTalk"),
              ]
                .filter(Boolean)
                .join(" · ")}
            </small>
          </li>
        ))}
      </ul>
      {!whole && switches.length > FEW && (
        <button className="link after" onClick={() => setWhole(true)}>
          {t("todoMore", { n: switches.length - FEW })}
        </button>
      )}
    </section>
  );
}
