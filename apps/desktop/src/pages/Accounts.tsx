import {
  Button,
  Cell,
  Empty,
  Group,
  IconButton,
  IconSelect,
  Letter,
  Line,
  List,
  Page,
  SearchField,
  Segments,
  Select,
} from "@antigravity-agent/ui";
import { ArrowDownWideNarrow, ArrowRight, Clock, ListChecks, Plus, RefreshCw, Rows3 } from "lucide-react";
import { useContext, useRef, useState } from "react";
import { type Account, backend } from "../backend";
import { AccountDetails } from "../components/AccountDetails";
import { AccountList } from "../components/AccountList";
import { editOf } from "../components/AccountOptions";
import { ModelAvailability } from "../components/ModelAvailability";
import { allTags } from "../components/Tags";
import { Notify } from "../components/ui";
import { ShowAll, useFilters } from "../filters";
import { moment, useI18n } from "../i18n";
import {
  type Availability,
  availabilityOf,
  byQuota,
  comparedQuota,
  health,
  left,
  lowThresholdOf,
  type ModelWindow,
  needsSignIn,
  percent,
  type QuotaWindow,
} from "../quota";
import { useShell } from "../shell";
import { shortcut } from "../shortcuts";

const NONE = { search: "", group: "all" as Availability | "all", tag: "", model: "", period: "both" as QuotaWindow };
/** With fewer accounts than this, everything is visible anyway. */
const MANY = 5;

const byOrder = {
  quota: byQuota,
  recent: (a: Account, b: Account) => (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0),
};

/** Every word has to appear somewhere, in any order. */
export function matches(text: string, ...fields: (string | null | undefined)[]) {
  const all = fields.join("\n").toLowerCase();
  return text.toLowerCase().split(/\s+/).every((word) => all.includes(word));
}

export function Accounts({
  from,
  filter,
}: {
  from?: string;
  filter?: { model?: string; period?: QuotaWindow; group?: Availability | "all" };
}) {
  const { t } = useI18n();
  const { accounts, state, ready, run, save, signIn } = useShell();
  const [{ search, group, tag, model, period: requested }, choose] = useFilters("accounts", NONE, filter);
  const [open, setOpen] = useState<string | null>(from ?? null);
  const field = useRef<HTMLInputElement>(null);
  const [chosenIds, setChosen] = useState<Set<string> | null>(null);
  const [summaryModel, setSummaryModel] = useState("");
  const [summaryWindow, setSummaryWindow] = useState<ModelWindow>("weekly");
  const lowThreshold = lowThresholdOf(state.settings);
  const quotas = accounts.flatMap((a) => a.quota?.groups ?? []);
  const models = [...new Set(quotas.map((g) => g.name))];
  const pickedModel = models.length > 1 && models.includes(model) ? model : "";
  const effectiveSummaryModel = pickedModel || (models.includes(summaryModel) ? summaryModel : (models[0] ?? ""));
  const windows = new Set(quotas.flatMap((g) =>
    !pickedModel || g.name === pickedModel ? g.buckets.map((b) => b.window) : [],
  ));
  const both = windows.has("5h") && windows.has("weekly");
  // Some models have only a weekly limit. Don't offer an empty five-hour column.
  const period = both ? requested : !pickedModel ? "both" : windows.has("weekly") ? "weekly" : "5h";
  const effectiveSummaryWindow: ModelWindow = period === "5h" || period === "weekly" ? period : summaryWindow;
  const canCompare = accounts.length > 1 && (models.length > 1 || both);
  const comparing = canCompare && (!!pickedModel || period !== "both");
  const order = comparing ? "quota" : state.settings.accountOrder;
  const list = comparing
    ? accounts.map((a) => ({ ...a, quota: comparedQuota(a.quota, pickedModel, period) }))
    : accounts;
  const many = accounts.length >= MANY;
  // The field goes away with its text when enough accounts are removed.
  const wanted = many ? search.trim() : "";
  const active = accounts.filter((a) => !a.paused);
  const statusOf = (account: Account): Availability => {
    if (effectiveSummaryModel && (pickedModel || period !== "both" || group !== "all")) {
      return availabilityOf(account, effectiveSummaryModel, effectiveSummaryWindow, lowThreshold).status;
    }
    const h = health(account, lowThreshold);
    return h === "ready" ? "available" : h;
  };
  const count = (id: Availability) => active.filter((a) => statusOf(a) === id).length;
  const groups = (
    [
      ["low", t("groupLow", { n: count("low") })],
      ["attention", t("groupAttention", { n: count("attention") })],
      ["unknown", t("groupUnknown", { n: count("unknown") })],
    ] as [Availability, string][]
  ).filter(([id]) => count(id) > 0);
  // Keep any active status filter chosen from ModelAvailability or the Segments bar.
  const chosen: Availability | "all" =
    group !== "all" && (count(group) > 0 || models.length > 0) ? group : "all";
  const tags = allTags(accounts);
  // The last account with it may have lost it.
  const only = tags.includes(tag) ? tag : "";
  const shown = list.filter((a) => {
    const raw = accounts.find((orig) => orig.id === a.id) ?? a;
    return (
      matches(wanted, a.name, a.email, a.note, a.tags.join(" ")) &&
      (!only || a.tags.includes(only)) &&
      (chosen === "all" || (!a.paused && statusOf(raw) === chosen))
    );
  });
  if (order !== "manual") shown.sort(byOrder[order]);
  // A window that hasn't been reported or was just reset has no number to compare.
  if (comparing) shown.sort((a, b) => Number(left(a) === null) - Number(left(b) === null));
  // Stable, so each part keeps the order from above.
  shown.sort((a, b) => Number(a.paused) - Number(b.paused));
  // Positions in a filtered or sorted list say nothing about the real order.
  const picking = chosenIds !== null;
  const picked = shown.filter((a) => chosenIds?.has(a.id));
  const movable = accounts.length > 1 && !picking && !only && !wanted && chosen === "all" && order === "manual";

  const chooseOne = (id: string) => setOpen(id === open ? null : id);
  const account = picking ? undefined : accounts.find((a) => a.id === open);
  const reorder = (account: Account, index: number) => ({
    onMove: (step: -1 | 1) => {
      const other = shown[index + step];
      // Accounts in use stay above the paused ones.
      if (other && other.paused === account.paused)
        run(() => backend.moveAccount(account.id, accounts.indexOf(other)));
    },
    onDrop: (target: string) =>
      run(() => backend.moveAccount(account.id, accounts.findIndex((a) => a.id === target))),
  });

  const compact = state.settings.accountLayout === "compact";
  const resetDisplay = state.settings.resetDisplay;

  return (
    <Page
      title={t("accounts")}
      actions={
        <>
          {accounts.length > 0 && (
            <IconButton
              name={t(compact ? "layoutDetailed" : "layoutCompact")}
              aria-pressed={compact}
              onClick={() => save({ accountLayout: compact ? "detailed" : "compact" })}
            >
              <Rows3 />
            </IconButton>
          )}
          {accounts.length > 0 && (
            <IconSelect
              label={t("resetDisplay")}
              icon={<Clock />}
              value={resetDisplay}
              options={[
                { id: "always", label: t("resetDisplayAlways") },
                { id: "hover", label: t("resetDisplayHover") },
                { id: "hidden", label: t("resetDisplayHidden") },
              ]}
              onChange={(next) => save({ resetDisplay: next })}
            />
          )}
          {accounts.length > 1 && (
            <IconButton
              name={t("chooseSeveral")}
              aria-pressed={picking}
              onClick={() => setChosen(picking ? null : new Set())}
            >
              <ListChecks />
            </IconButton>
          )}
          {accounts.length > 1 && !comparing && (
            <IconSelect
              label={t("order")}
              icon={<ArrowDownWideNarrow />}
              value={order}
              options={[
                { id: "manual", label: t("orderManual") },
                { id: "quota", label: t("orderQuota") },
                { id: "recent", label: t("orderRecent") },
              ]}
              onChange={(accountOrder) => save({ accountOrder })}
            />
          )}
          {accounts.length > 0 && (
            <IconButton
              name={`${t("refreshAll")} (${shortcut("Mod+R")})`}
              disabled={!ready}
              busy={state.refreshing.length > 0}
              onClick={() => run(backend.refreshAll)}
            >
              <RefreshCw />
            </IconButton>
          )}
          <Button
            kind="main"
            icon={<Plus />}
            title={shortcut("Mod+N")}
            disabled={!ready}
            onClick={() => signIn(null)}
          >
            {t("addAccount")}
          </Button>
        </>
      }
      details={account && <AccountDetails key={account.id} account={account} onClose={() => setOpen(null)} />}
    >
      {accounts.length > 0 && models.length > 0 && (
        <ModelAvailability
          accounts={accounts}
          models={models}
          selectedModel={effectiveSummaryModel}
          selectedWindow={effectiveSummaryWindow}
          activeStatus={chosen}
          onSelectModel={(nextModel) => {
            setSummaryModel(nextModel);
            if (pickedModel) choose({ model: nextModel });
          }}
          onSelectWindow={(nextWindow) => {
            setSummaryWindow(nextWindow);
            if (period !== "both") choose({ period: nextWindow });
          }}
          onPickStatus={(nextStatus) => {
            if (nextStatus === "all") {
              choose({ group: "all" });
            } else {
              choose({
                group: nextStatus,
                model: models.length > 1 ? effectiveSummaryModel : "",
                period: effectiveSummaryWindow,
              });
            }
          }}
        />
      )}
      {(many || tags.length > 0 || canCompare) && (
        <div className="filters">
          {many && (
            <SearchField
              ref={field}
              label={t("searchAccounts")}
              title={`${t("searchAccounts")} (${shortcut("Mod+F")})`}
              clear={t("clearSearch")}
              value={search}
              onChange={(search) => choose({ search })}
            />
          )}
          {tags.length > 0 && (
            <Select hideLabel label={t("tags")} value={only} onChange={(event) => choose({ tag: event.target.value })}>
              <option value="">{t("allTags")}</option>
              {tags.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </Select>
          )}
          {many && groups.length > 0 && (
            <Segments
              label={t("overview")}
              value={chosen}
              options={[
                { id: "all", label: t("allOf", { n: accounts.length }) },
                ...groups.map(([id, label]) => ({ id, label })),
              ]}
              onChange={(group) => choose({ group })}
            />
          )}
          {canCompare && models.length > 1 && (
            <Select hideLabel label={t("model")} value={pickedModel} onChange={(event) => choose({ model: event.target.value })}>
              <option value="">{t("allModels")}</option>
              {models.map((name) => <option key={name}>{name}</option>)}
            </Select>
          )}
          {canCompare && both && (
            <Segments
              label={t("period")}
              value={period}
              options={[
                { id: "both", label: t("bothWindows") },
                { id: "5h", label: t("fiveHour") },
                { id: "weekly", label: t("weekly") },
              ]}
              onChange={(period) => choose({ period })}
            />
          )}
          {(wanted || only || chosen !== "all" || comparing) && <ShowAll onClick={() => choose(NONE)} />}
        </div>
      )}
      {accounts.length === 0 ? (
        <Empty
          title={t("noAccounts")}
          action={
            <Button kind="main" disabled={!ready} onClick={() => signIn(null)}>
              {t("addAccount")}
            </Button>
          }
        >
          {t("noAccountsHint")}
        </Empty>
      ) : shown.length === 0 ? (
        <Empty title={t("noResults", { text: wanted || only })} />
      ) : (
        <AccountList
          full
          compact={compact}
          resetDisplay={resetDisplay}
          comparison={comparing ? period : undefined}
          accounts={shown}
          chosen={open}
          onChoose={chooseOne}
          picked={chosenIds ?? undefined}
          onPick={(id) => {
            const next = new Set(chosenIds);
            if (!next.delete(id)) next.add(id);
            setChosen(next);
          }}
          reorder={movable ? reorder : undefined}
        />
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
  const usable = accounts.filter((a) => !a.paused && !needsSignIn(a));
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
    <div className="several" role="toolbar" aria-label={t("chooseSeveral")}>
      <p>{n > 0 ? t("chosenCount", { n }) : t("chooseHint")}</p>
      <Button small disabled={busy} onClick={() => onChoose(n === all.length ? [] : all)}>
        {t(n === all.length ? "chooseNone" : "chooseAll")}
      </Button>
      {n > 0 && (
        <>
          <Button
            small
            disabled={busy || active.length === 0}
            onClick={() => each(active, (a) => backend.refreshAccount(a.id))}
          >
            {t("refreshAll")}
          </Button>
          {state.app !== null && (
            <Button
              small
              disabled={busy || usable.length === 0}
              onClick={() => each(usable, (a) => backend.openApp(a.id))}
            >
              {t("openAppShort")}
            </Button>
          )}
          <Button
            small
            disabled={busy}
            onClick={() =>
              each(
                active.length > 0 ? active : accounts,
                (a) => backend.pauseAccount(a.id, active.length > 0),
              )
            }
          >
            {t(active.length > 0 ? "pause" : "unpause")}
          </Button>
          <span className="several-tag">
            <input
              className="ui-input"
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
              <Button small disabled={busy} onClick={() => changeTag(having.length < n)}>
                {t(having.length < n ? "add" : "remove")}
              </Button>
            )}
          </span>
        </>
      )}
      <Button small kind="main" disabled={busy} onClick={onClose}>
        {t("done")}
      </Button>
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
  const hue = (name: string) => accounts.find((a) => a.name === name)?.color ?? 7;
  const about = ({ left, auto, conversation }: (typeof switches)[number]) =>
    [
      left !== null && t("left", { percent: percent(left) }),
      t(auto ? "switchedAuto" : "switchedByUser"),
      conversation && t("switchedTalk"),
    ]
      .filter(Boolean)
      .join(" · ");
  return (
    <Group
      title={t("switchHistory")}
      count={switches.length}
      action={
        !whole &&
        switches.length > FEW && (
          <Button small kind="quiet" onClick={() => setWhole(true)}>
            {t("todoMore", { n: switches.length - FEW })}
          </Button>
        )
      }
    >
      <List
        label={t("switchHistory")}
        columns={[
          { id: "project", width: "minmax(0, 1fr)" },
          { id: "accounts", width: "minmax(0, 1.3fr)" },
          { id: "why", width: "minmax(0, 1.4fr)", from: 600 },
          { id: "at", width: "96px", from: 440 },
        ]}
      >
        {(whole ? switches : switches.slice(0, FEW)).map((entry) => (
          <Line key={`${entry.at} ${entry.project}`} name={entry.project}>
            <Cell>
              <strong title={entry.project}>{entry.project}</strong>
            </Cell>
            <Cell>
              <Letter name={entry.from} hue={hue(entry.from)} />
              <span title={entry.from}>{entry.from}</span>
              <ArrowRight className="line-icon" aria-label={t("switchedTo")} />
              <Letter name={entry.to} hue={hue(entry.to)} />
              <span title={entry.to}>{entry.to}</span>
            </Cell>
            <Cell soft from={600}>
              <span title={about(entry)}>{about(entry)}</span>
            </Cell>
            <Cell soft from={440}>
              {moment(language, entry.at * 1000, now)}
            </Cell>
          </Line>
        ))}
      </List>
    </Group>
  );
}
