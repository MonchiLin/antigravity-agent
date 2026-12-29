import {
  Button,
  Dialog,
  Empty,
  Group,
  Letter,
  Page,
  Segments,
  Select,
  Switch,
  Table as Lines,
  TextField,
} from "@antigravity-agent/ui";
import { save as pickTarget } from "@tauri-apps/plugin-dialog";
import { AppWindow, Download, Image } from "lucide-react";
import { type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { backend, type Problem, toProblem, type Used } from "../backend";
import { Bars, grouped, periods, sumOf } from "../components/Bars";
import { HeatMap } from "../components/HeatMap";
import { Review } from "../components/Review";
import { UsageComparison } from "../components/UsageComparison";
import { Notify, ProblemNote } from "../components/ui";
import { all, dayOf, formats, hits, later, missingReasons, priceOf, type Sum } from "../format";
import { ShowAll, useFilters } from "../filters";
import { moment, useI18n } from "../i18n";
import { type PriceSummary, usePrices } from "../prices";
import { isOther, ownersOf, REMOVED } from "../owners";
import { usePrivate } from "../privacy";
import { percent } from "../quota";
import { useShell } from "../shell";
import { folderName, placeOf, plainPath, projectOf, useTalks } from "../talks";
import { currentWeek, isGemini, isSince } from "../worth";

/** In days, or 0 for everything. */
const RANGES = [1, 7, 30, 90, 0];
const two = (n: number) => String(n).padStart(2, "0");
/** Such as "2026-12-23", whatever the language. */
const written = (time: number) => {
  const date = new Date(time);
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
};
/** The start of a written day in the user's time zone, or null while it isn't one. */
const dayFrom = (text: string) => {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  const time = parts && new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])).getTime();
  return time && written(time) === text ? time : null;
};
const WEEKS = 26;
/** Everything of the chosen time. */
const NONE = { account: "", folder: "", model: "" };
/** Conversations that are listed at first, and how many more each time. */
const TALKS = 5;

/** One field of a CSV file. */
function field(value: string | number): string {
  const text = String(value);
  // A spreadsheet would run a name that starts like a formula.
  const safe = typeof value === "string" && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** How many tokens the accounts used, and what they would have cost. */
export function Usage({ folder: inside }: { folder?: string }) {
  const { t, language } = useI18n();
  const { accounts, state, now, go, save } = useShell();
  const shown = usePrivate();
  const notify = useContext(Notify);
  const [snapshot, setSnapshot] = useState<{ list: Used[]; at: number } | null>(null);
  const used = snapshot?.list;
  const [problem, setProblem] = useState<Problem | null>(null);
  const [filters, choose] = useFilters(
    "usage",
    { ...NONE, range: 30 as number | "week" | "dates", dates: { from: "", to: "" } },
    inside === undefined ? undefined : { folder: plainPath(inside) },
  );
  /** The dates are as in the fields, also while they are being typed. */
  const { range: chosenRange, dates } = filters;

  const { projects } = state;
  /** Conversations without a folder are kept apart, those of a copy count for its project. */
  const folderKey = useCallback(
    (used: Used) => (used.folder === null ? "none" : placeOf(projects, used.folder)),
    [projects],
  );
  const prices = usePrices();
  const { usageEverywhere } = state.settings;
  const owners = ownersOf(accounts, t);
  const [forgotten, setForgotten] = useState(0);
  // biome-ignore lint: the core answers with other conversations and updated prices then
  useEffect(() => {
    let current = true;
    const at = Date.now();
    backend.tokenUsage().then(
      (list) => current && setSnapshot({ list, at }),
      (error) => current && setProblem(toProblem(error)),
    );
    return () => {
      current = false;
    };
  }, [usageEverywhere, forgotten, prices]);
  // Only those that were used are worth a choice.
  const active = owners.filter(({ id }) => !isOther(id) || used?.some((u) => u.accountId === id));
  const models = [...new Set((used ?? []).map((u) => u.model))].sort();
  // What was chosen may be gone by now.
  const account = active.some(({ id }) => id === filters.account) ? filters.account : "";
  const model = models.includes(filters.model) ? filters.model : "";
  const { folder } = filters;

  /** The current week of each weekly quota, by account and group of models. The hidden
   * groups count as well, because their usage is shown here. */
  const found = JSON.stringify(
    state.accounts.flatMap((a) =>
      [true, false].flatMap((gemini) => {
        const week = currentWeek(a, gemini, now);
        return week ? [[`${a.id} ${gemini}`, week]] : [];
      }),
    ),
  );
  // Only when one of them changes, because everything on the page is counted again then.
  const weeks = useMemo(() => new Map<string, { start: number; left: number | null }>(JSON.parse(found)), [found]);
  const range = chosenRange === "week" && weeks.size === 0 ? 7 : chosenRange;
  /** Such as "39% used · since Dec 22 4:33 PM", for each of the account's quotas that were used. */
  const weekOf = (id: string, used: Used[]) => {
    const own = [true, false].flatMap((gemini) => {
      const week = weeks.get(`${id} ${gemini}`);
      return week && used.some((u) => isGemini(u.model) === gemini) ? [{ ...week, gemini }] : [];
    });
    return own.map(({ start, left, gemini }) =>
      [
        own.length > 1 && (gemini ? "Gemini" : "Claude"),
        // Adds up with what is shown as left elsewhere.
        left !== null && t("quotaWeekUsed", { percent: 100 - percent(left) }),
        t("quotaWeekSince", { at: moment(language, start, now) }),
      ]
        .filter(Boolean)
        .join(" · "),
    );
  };

  const today = dayOf(Date.now());
  const [from, to] = useMemo(() => {
    const oldest = Math.min(today, used?.[0] ? dayOf(used[0].at * 1000) : today);
    if (range === "dates") {
      const last = Math.min(today, dayFrom(dates.to) ?? today);
      const first = Math.min(today, dayFrom(dates.from) ?? oldest);
      // The wrong way round it is still clear what is meant.
      return first <= last ? [first, last] : [last, first];
    }
    if (range === "week") {
      const chosen = [...weeks].filter(([key]) => !account || key.startsWith(`${account} `));
      return [dayOf(Math.min(Date.now(), ...chosen.map(([, { start }]) => start))), today];
    }
    return [range ? later(today, 1 - range) : oldest, today];
  }, [range, dates, used, today, weeks, account]);

  const view = useMemo(() => {
    const { list, step, end, place } = periods(from, to);
    const wanted = (used ?? []).filter(
      (u) =>
        (!account || u.accountId === account) &&
        (!model || u.model === model) &&
        (!folder || folderKey(u) === folder),
    );
    const inWeek = (u: Used) => {
      const week = weeks.get(`${u.accountId} ${isGemini(u.model)}`);
      return week !== undefined && isSince(u, week.start);
    };
    const inside = wanted.filter(range === "week" ? inWeek : (u) => u.at * 1000 >= from && u.at * 1000 < end);
    return { list, step, wanted, inside, bars: grouped(inside, (u) => place(u.at * 1000)) };
  }, [used, range, weeks, from, to, account, model, folder, folderKey]);

  const inYuan = state.settings.yuan;
  const { short, exact, money, share } = formats(language, inYuan ? prices.yuan : null);
  const total = sumOf(view.inside);
  const usedToday = sumOf(view.wanted.filter((u) => u.at * 1000 >= today));
  const spent = priceOf(view.inside);
  const spentDates = spent.dates.length > 0 ? spent.dates.join(", ") : prices.checked;
  const spentMissing = missingReasons(spent, t);
  const rate = hits(total);
  const byAccount = [...grouped(view.inside, (u) => u.accountId)]
    .map(([id, list]) => ({
      id,
      sum: sumOf(list),
      price: priceOf(list),
      since: range === "week" ? weekOf(id, list) : [],
    }))
    .sort((a, b) => all(b.sum) - all(a.sum));
  const byModel = [...grouped(view.inside, (u) => u.model)]
    .map(([id, list]) => ({ id, sum: sumOf(list), price: priceOf(list) }))
    .sort((a, b) => all(b.sum) - all(a.sum));

  const add = (list: Used[], key: "timed" | "waited" | "took" | "timedOutput") =>
    list.reduce((sum, u) => sum + u[key], 0);
  const speeds = [...grouped(view.inside, (u) => u.model)]
    .map(([id, list]) => ({
      id,
      answers: add(list, "timed"),
      wait: add(list, "waited") / 1000,
      took: add(list, "took") / 1000,
      output: add(list, "timedOutput"),
    }))
    .filter(({ answers }) => answers > 0)
    .sort((a, b) => b.output / b.took - a.output / a.took);
  const seconds = new Intl.NumberFormat(language, {
    style: "unit",
    unit: "second",
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });

  const { talks } = useTalks();
  const [most, setMost] = useState(TALKS);
  const byTalk = [...grouped(view.inside, (u) => u.conversationId)]
    .map(([id, list]) => ({
      id,
      account: list[0].accountId,
      sum: sumOf(list),
      helpers: all(sumOf(list.filter((u) => u.helper))),
      price: priceOf(list),
    }))
    .sort((a, b) => all(b.sum) - all(a.sum));

  const nameOf = (key: string, path: string | null) =>
    path === null ? t("noFolder") : (projectOf(state.projects, key)?.name ?? folderName(path));
  const byProject = [...grouped(view.inside, folderKey)]
    .map(([id, list]) => ({
      id,
      path: list[0].folder,
      name: nameOf(id, list[0].folder),
      talks: new Set(list.map((u) => u.conversationId)).size,
      sum: sumOf(list),
      price: priceOf(list),
    }))
    .sort((a, b) => all(b.sum) - all(a.sum));
  const folders = [...grouped(used ?? [], folderKey)]
    .map(([id, list]) => [id, nameOf(id, list[0].folder)])
    .sort((a, b) => a[1].localeCompare(b[1], language));
  const chosen = projectOf(state.projects, folder);

  const exportTable = async () => {
    setProblem(null);
    try {
      const path = await pickTarget({
        defaultPath: "antigravity-usage.csv",
        filters: [{ name: "CSV", extensions: ["csv"] }],
      });
      if (!path) return;
      const heads = [
        "date",
        "account",
        "project",
        "model",
        "tokensInput",
        "tokensCached",
        "tokensOutput",
        "costUsd",
        "cacheSavingsUsd",
        "priceDates",
        "missingItems",
      ] as const;
      const lines = [
        ...grouped(view.inside, (u) => `${dayOf(u.at * 1000)} ${u.accountId} ${u.model} ${folderKey(u)}`).values(),
      ].map((list) => {
        const sum = sumOf(list);
        const rowPrice = priceOf(list);
        const rowMissing = [
          rowPrice.missingModel && "model",
          rowPrice.missingHistory && "history",
          rowPrice.missingCacheWrite && "cache_write",
        ]
          .filter(Boolean)
          .join("; ");
        return [
          written(list[0].at * 1000),
          owners.find((a) => a.id === list[0].accountId)?.name ?? t("accountGone"),
          nameOf(folderKey(list[0]), list[0].folder),
          list[0].model,
          sum.input,
          sum.cached,
          sum.output,
          // Always with a point, whatever the language.
          rowPrice.hasCost ? rowPrice.value.toFixed(6) : "",
          rowPrice.hasSavings ? rowPrice.savings.toFixed(6) : "",
          rowPrice.dates.join("; "),
          rowMissing,
        ];
      });
      const table = [heads.map((key) => t(key)), ...lines];
      await backend.saveTable(path, table.map((line) => `${line.map(field).join(",")}\r\n`).join(""));
      notify({ text: t("exported") });
    } catch (error) {
      setProblem(toProblem(error));
    }
  };

  const [review, setReview] = useState(false);
  const day = new Intl.DateTimeFormat(language, { year: "numeric", month: "short", day: "numeric" });

  const [forgetting, setForgetting] = useState(false);
  const forget = async () => {
    setForgetting(false);
    try {
      await backend.forgetRemoved();
      setForgotten((n) => n + 1);
    } catch (error) {
      setProblem(toProblem(error));
    }
  };

  const partly = (summary: PriceSummary) => (summary.hasCost ? money(summary.value) : "–");
  /** With a sign when it leaves something out, as in the total. */
  const costOf = (summary: PriceSummary) => {
    const reasons = missingReasons(summary, t);
    if (reasons.length > 0 && summary.hasCost) {
      const tip = reasons.join(" ");
      return (
        <span title={tip}>
          {money(summary.value)}
          <span aria-hidden="true">*</span>
          <span className="ui-hidden"> {tip}</span>
        </span>
      );
    }
    if (!summary.hasCost && reasons.length > 0) {
      return <span title={reasons.join(" ")}>–</span>;
    }
    return partly(summary);
  };

  const comparison = snapshot && range !== 0 && range !== "week" && (
    <UsageComparison used={view.wanted} from={from} to={to} at={snapshot.at} />
  );

  return (
    <Page
      title={t("usage")}
      actions={
        <>
          <Button icon={<Image />} disabled={all(total) === 0} onClick={() => setReview(true)}>
            {t("reviewOpen")}
          </Button>
          <Button icon={<Download />} disabled={all(total) === 0} onClick={exportTable}>
            {t("exportCsv")}
          </Button>
        </>
      }
    >
      <div className="filters">
        <Segments
          label={t("period")}
          value={range}
          options={[
            ...RANGES.flatMap((n) => [
              { id: n, label: n === 1 ? t("todayShort") : n ? t("days", { n }) : t("allTime") },
              ...(n === 1 && weeks.size > 0 ? [{ id: "week" as const, label: t("quotaWeek") }] : []),
            ]),
            { id: "dates" as const, label: t("chooseDates") },
          ]}
          onChange={(next) => {
            // Goes on from what is shown now.
            const dates = { from: written(from), to: written(to) };
            choose(next === "dates" ? { range: next, dates } : { range: next });
          }}
        />
        {range === "dates" && (
          <span className="dates">
            {(["from", "to"] as const).map((end) => (
              <TextField
                key={end}
                hideLabel
                type="date"
                label={t(end === "from" ? "dateFrom" : "dateTo")}
                title={t(end === "from" ? "dateFrom" : "dateTo")}
                max={written(today)}
                value={dates[end]}
                onChange={(event) => choose({ dates: { ...dates, [end]: event.target.value } })}
              />
            ))}
          </span>
        )}
        {active.length > 1 && (
          <Select
            hideLabel
            label={t("account")}
            value={account}
            onChange={(event) => choose({ account: event.target.value })}
          >
            <option value="">{t("allAccounts")}</option>
            {active.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </Select>
        )}
        {folders.length > 1 && (
          <Select hideLabel label={t("project")} value={folder} onChange={(event) => choose({ folder: event.target.value })}>
            <option value="">{t("allProjects")}</option>
            {folders.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </Select>
        )}
        {models.length > 1 && (
          <Select hideLabel label={t("model")} value={model} onChange={(event) => choose({ model: event.target.value })}>
            <option value="">{t("allModels")}</option>
            {models.filter(Boolean).map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </Select>
        )}
        {(account || folder || model) && <ShowAll onClick={() => choose(NONE)} />}
      </div>
      {range === "week" && <p className="page-note">{t("quotaWeekHint")}</p>}
      {problem && <ProblemNote problem={problem} onDismiss={() => setProblem(null)} />}
      {review && all(total) > 0 && (
        <Review
          used={view.inside}
          period={[
            range === "week" && t("quotaWeek"),
            day.formatRange(from, to),
            // Whose they are stays a secret, but not that something is left out.
            account && t("reviewOneAccount"),
            folder && t("reviewOneProject"),
          ]
            .filter(Boolean)
            .join(" · ")}
          price={partly(spent)}
          notes={[
            t("reviewCost", { date: spentDates }),
            ...(spent.hasSavings && spent.savings > 0 ? [t("reviewSavings", { amount: money(spent.savings) })] : []),
            ...spentMissing,
          ]}
          projectName={(u) => nameOf(folderKey(u), u.folder)}
          onClose={() => setReview(false)}
        />
      )}
      {forgetting && (
        <Dialog
          title={t("forgetRemovedAsk")}
          close={t("close")}
          onClose={() => setForgetting(false)}
          actions={
            <>
              <Button data-autofocus="" onClick={() => setForgetting(false)}>
                {t("cancel")}
              </Button>
              <Button kind="danger" onClick={forget}>
                {t("forgetRemovedDo")}
              </Button>
            </>
          }
        >
          <p>{t("forgetRemovedHint")}</p>
        </Dialog>
      )}
      {!used && !problem && <p className="page-note">{t("loading")}</p>}
      {used && all(total) === 0 && (
        <>
          {comparison}
          <Empty title={t("usageNone")}>{t("usageHint")}</Empty>
        </>
      )}
      {used && all(total) > 0 && (
        <div className="usage">
          <dl className="numbers">
            <div>
              <dt>{t("todayShort")}</dt>
              <dd title={exact(all(usedToday))}>{short(all(usedToday))}</dd>
            </div>
            <div>
              <dt>{t("tokensAll")}</dt>
              <dd title={exact(all(total))}>{short(all(total))}</dd>
            </div>
            <div>
              <dt>{t("cost")}</dt>
              <dd title={spentMissing.length > 0 ? spentMissing.join(" ") : t("costEffectiveDates", { dates: spentDates })}>
                {partly(spent)}
                {spent.hasCost && spent.partly && "*"}
              </dd>
            </div>
            <div>
              <dt>{t("cacheSavings")}</dt>
              <dd title={t("cacheSavingsHint")}>{spent.hasSavings ? money(spent.savings) : "–"}</dd>
            </div>
            <div>
              <dt>{t("cacheHits")}</dt>
              <dd title={t("cacheHitsHint")}>{rate === null ? "–" : share(rate)}</dd>
            </div>
            <div>
              <dt>{t("tokensOutput")}</dt>
              <dd title={exact(total.output)}>{short(total.output)}</dd>
            </div>
          </dl>
          {comparison}
          <div className="usage-chart">
            <Bars view={view} />
          </div>
          {(byProject.length > 1 || folder) && (
            <Group
              title={t("byProject")}
              action={
                chosen && (
                  <Button small kind="quiet" onClick={() => go({ name: "projects", id: chosen.id })}>
                    {t("showProject")}
                  </Button>
                )
              }
            >
              <Table
                head={t("project")}
                rows={byProject.map(({ id, path, name, talks, sum, price }) => ({
                  id,
                  name: <span title={path === null ? undefined : shown(path)}>{name}</span>,
                  talks,
                  active: folder === id,
                  onChoose: () => choose({ folder: folder === id ? "" : id }),
                  sum,
                  price: costOf(price),
                }))}
              />
            </Group>
          )}
          <div className="usage-pair">
            <Group
              title={t("byAccount")}
              action={
                byAccount.some(({ id }) => id === REMOVED) && (
                  <Button small kind="quiet" onClick={() => setForgetting(true)}>
                    {t("forgetRemoved")}
                  </Button>
                )
              }
            >
              <Table
                head={t("account")}
                rows={byAccount.map(({ id, sum, price, since }) => {
                  const one = owners.find((a) => a.id === id);
                  return {
                    id,
                    name: one ? (
                      <span className="page-name">
                        {one.color === undefined ? <AppWindow className="line-icon" /> : <Letter name={one.name} hue={one.color} />}
                        <span title={[one.name, ...since].join("\n")}>
                          {one.name}
                          {since.length > 0 && <small> · {since.join(" · ")}</small>}
                        </span>
                      </span>
                    ) : (
                      t("accountGone")
                    ),
                    active: account === id,
                    onChoose: one && (() => choose({ account: account === id ? "" : id })),
                    sum,
                    price: costOf(price),
                  };
                })}
              />
            </Group>
            <Group title={t("byModel")}>
              <Table
                head={t("model")}
                rows={byModel.map(({ id, sum, price }) => ({
                  id: id || "-",
                  name: id || t("modelUnknown"),
                  active: model === id,
                  onChoose: id ? () => choose({ model: model === id ? "" : id }) : undefined,
                  sum,
                  price: costOf(price),
                }))}
              />
            </Group>
          </div>
          {speeds.length > 0 && (
            <Group title={t("speed")}>
              <Lines
                label={t("speed")}
                head={[t("model"), t("speedAnswers"), t("speedWait"), t("speedTokens")]}
                rows={speeds.map(({ id, answers, wait, took, output }) => ({
                  id: id || "-",
                  chosen: model === id,
                  choose: id ? () => choose({ model: model === id ? "" : id }) : undefined,
                  hint: t(model === id ? "showAll" : "showOnly"),
                  cells: [
                    id || t("modelUnknown"),
                    exact(answers),
                    seconds.format(wait / answers),
                    exact(Math.round(output / took)),
                  ],
                }))}
              />
              <p className="page-note">{t("speedHint")}</p>
            </Group>
          )}
          {byTalk.length > 1 && (
            <Group title={t("byTalk")} count={byTalk.length}>
              <Table
                head={t("conversation")}
                open
                rows={byTalk.slice(0, most).map(({ id, account, sum, helpers, price }) => {
                  const talk = talks?.find((x) => x.id === id);
                  const owner = accounts.find((a) => a.id === account);
                  return {
                    id,
                    name: (
                      <span className="page-name">
                        {isOther(account) && <AppWindow className="line-icon" />}
                        {owner && <Letter name={owner.name} hue={owner.color} />}
                        <span>
                          {talk
                            ? shown(talk.title) || t("untitled")
                            : isOther(account)
                              ? t("talkIn", { name: owners.find((o) => o.id === account)?.name ?? "" })
                              : t("talkDeleted")}
                          {helpers > 0 && <small> · {t("byHelpers", { part: share(helpers / all(sum)) })}</small>}
                        </span>
                      </span>
                    ),
                    onChoose: talk && (() => go({ name: "talks", id })),
                    sum,
                    price: costOf(price),
                  };
                })}
              />
              {byTalk.length > most && (
                <Button small onClick={() => setMost(most + TALKS * 4)}>
                  {t("showMoreTalks", { n: Math.min(TALKS * 4, byTalk.length - most) })}
                </Button>
              )}
            </Group>
          )}
          <Group title={t("heatTitle", { n: WEEKS })}>
            <div className="usage-heat">
              <HeatMap used={view.wanted} weeks={WEEKS} />
            </div>
          </Group>
          <p className="page-note">
            {t(usageEverywhere ? "usageHintEverywhere" : "usageHint")} {t("costHint", { date: spentDates })}{" "}
            {inYuan && `${t("yuanHint", { rate: prices.yuan })} `}
            {spentMissing.length > 0 && `* ${spentMissing.join(" ")}`}
          </p>
        </div>
      )}
      {used && (
        <div className="page-switch">
          <Switch
            label={t("usageEverywhere")}
            hint={t("usageEverywhereHint")}
            checked={usageEverywhere}
            onChange={(usageEverywhere) => save({ usageEverywhere })}
          />
        </div>
      )}
    </Page>
  );
}

function Table({ head, rows, open }: {
  head: string;
  /** A line leads somewhere instead of choosing what the page is about. */
  open?: boolean;
  rows: {
    id: string;
    name: ReactNode;
    /** How many conversations it was. */
    talks?: number;
    /** Everything else on the page is about this one. */
    active?: boolean;
    onChoose?: () => void;
    sum: Sum;
    price: ReactNode;
  }[];
}) {
  const { t, language } = useI18n();
  const { short, exact, share } = formats(language);
  const talks = rows.some((row) => row.talks !== undefined);
  return (
    <Lines
      label={head}
      head={[head, ...(talks ? [t("conversations")] : []), t("tokens"), t("cacheHits"), t("cost")]}
      rows={rows.map(({ id, name, talks: count, active, onChoose, sum, price }) => {
        const rate = hits(sum);
        return {
          id,
          chosen: active,
          choose: onChoose,
          hint: t(open ? "showTalk" : active ? "showAll" : "showOnly"),
          cells: [
            name,
            ...(talks ? [exact(count ?? 0)] : []),
            <span key="token" title={exact(all(sum))}>
              {short(all(sum))}
            </span>,
            rate === null ? "–" : share(rate),
            price,
          ],
        };
      })}
    />
  );
}
