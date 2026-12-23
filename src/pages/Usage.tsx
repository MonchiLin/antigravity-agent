import { save as pickTarget } from "@tauri-apps/plugin-dialog";
import { Download } from "lucide-react";
import { useContext, useEffect, useMemo, useState } from "react";
import { backend, type Problem, toProblem, type Used } from "../backend";
import { Who } from "../components/account";
import { Bars, grouped, periods, sumOf } from "../components/Bars";
import { Figure, Notify, Page, ProblemNote, Segments } from "../components/ui";
import { all, dayOf, formats, hits, price, type Sum } from "../format";
import { useI18n } from "../i18n";
import { cost } from "../prices";
import { useShell } from "../shell";

const RANGES = [7, 30, 90, 0];
/** One field of a CSV file. */
function field(value: string | number): string {
  const text = String(value);
  // A spreadsheet would run a name that starts like a formula.
  const safe = typeof value === "string" && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** How many tokens the accounts used, and what they would have cost. */
export function Usage() {
  const { t, language } = useI18n();
  const { accounts } = useShell();
  const notify = useContext(Notify);
  const [used, setUsed] = useState<Used[] | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [range, setRange] = useState(30);
  const [account, setAccount] = useState("");
  const [model, setModel] = useState("");

  useEffect(() => {
    backend.tokenUsage().then(setUsed, (error) => setProblem(toProblem(error)));
  }, []);

  const view = useMemo(() => {
    const { list, monthly } = periods(range, used?.[0]?.at);
    const place = (at: number) => {
      const day = new Date(dayOf(at * 1000));
      if (monthly) day.setDate(1);
      return day.getTime();
    };
    const inside = (used ?? []).filter(
      (u) =>
        u.at * 1000 >= list[0] &&
        (!account || u.accountId === account) &&
        (!model || u.model === model),
    );
    return { list, monthly, inside, bars: grouped(inside, (u) => place(u.at)) };
  }, [used, range, account, model]);

  const { short, exact, money, share } = formats(language);
  const total = sumOf(view.inside);
  const spent = price(view.inside);
  const rate = hits(total);
  const models = [...new Set((used ?? []).map((u) => u.model))].sort();
  const byAccount = [...grouped(view.inside, (u) => u.accountId)]
    .map(([id, list]) => ({ id, sum: sumOf(list), price: price(list) }))
    .sort((a, b) => all(b.sum) - all(a.sum));
  const byModel = [...grouped(view.inside, (u) => u.model)]
    .map(([id, list]) => ({ id, sum: sumOf(list), price: cost(id, sumOf(list)) }))
    .sort((a, b) => all(b.sum) - all(a.sum));

  const exportTable = async () => {
    setProblem(null);
    try {
      const path = await pickTarget({
        defaultPath: "antigravity-usage.csv",
        filters: [{ name: "CSV", extensions: ["csv"] }],
      });
      if (!path) return;
      const heads = ["date", "account", "model", "tokensInput", "tokensCached", "tokensOutput", "costUsd"] as const;
      const two = (n: number) => String(n).padStart(2, "0");
      const lines = [
        ...grouped(view.inside, (u) => `${dayOf(u.at * 1000)} ${u.accountId} ${u.model}`).values(),
      ].map((list) => {
        const date = new Date(list[0].at * 1000);
        const sum = sumOf(list);
        return [
          `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`,
          accounts.find((a) => a.id === list[0].accountId)?.name ?? "",
          list[0].model,
          sum.input,
          sum.cached,
          sum.output,
          // Always with a point, whatever the language.
          cost(list[0].model, sum)?.toFixed(6) ?? "",
        ];
      });
      const table = [heads.map((key) => t(key)), ...lines];
      await backend.saveTable(path, table.map((line) => `${line.map(field).join(",")}\r\n`).join(""));
      notify({ text: t("exported") });
    } catch (error) {
      setProblem(toProblem(error));
    }
  };

  return (
    <Page
      title={t("usage")}
      actions={
        <>
          <Segments
            label={t("period")}
            value={range}
            options={RANGES.map((n) => ({ id: n, label: n ? t("days", { n }) : t("allTime") }))}
            onChange={setRange}
          />
          {accounts.length > 1 && (
            <select
              aria-label={t("account")}
              value={account}
              onChange={(event) => setAccount(event.target.value)}
            >
              <option value="">{t("allAccounts")}</option>
              {accounts.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          )}
          {models.length > 1 && (
            <select
              aria-label={t("model")}
              value={model}
              onChange={(event) => setModel(event.target.value)}
            >
              <option value="">{t("allModels")}</option>
              {models.filter(Boolean).map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
          )}
          <button className="button" disabled={all(total) === 0} onClick={exportTable}>
            <Download />
            {t("exportCsv")}
          </button>
        </>
      }
    >
      {problem && <ProblemNote problem={problem} onDismiss={() => setProblem(null)} />}
      {!used && !problem && <p className="muted">{t("loading")}</p>}
      {used && all(total) === 0 && (
        <div className="empty">
          <h2>{t("usageNone")}</h2>
          <p>{t("usageHint")}</p>
        </div>
      )}
      {used && all(total) > 0 && (
        <>
          <dl className="figures">
            <Figure name={t("tokensAll")} hint={exact(all(total))} value={short(all(total))} />
            <Figure
              name={t("cost")}
              hint={spent.partly ? t("costPart") : undefined}
              value={`${money(spent.value)}${spent.partly ? "*" : ""}`}
            />
            <Figure name={t("cacheHits")} hint={t("cacheHitsHint")} value={rate === null ? "–" : share(rate)} />
            <Figure name={t("tokensOutput")} hint={exact(total.output)} value={short(total.output)} />
          </dl>
          <Bars view={view} />
          <div className="pair">
            <section>
              <h2>{t("byAccount")}</h2>
              <Table
                head={t("account")}
                rows={byAccount.map(({ id, sum, price }) => {
                  const one = accounts.find((a) => a.id === id);
                  return {
                    id,
                    name: one ? <Who account={one} /> : t("accountGone"),
                    sum,
                    price: price.value > 0 || !price.partly ? money(price.value) : "–",
                  };
                })}
              />
            </section>
            <section>
              <h2>{t("byModel")}</h2>
              <Table
                head={t("model")}
                rows={byModel.map(({ id, sum, price }) => ({
                  id: id || "-",
                  name: id || t("modelUnknown"),
                  sum,
                  price: price === null ? "–" : money(price),
                }))}
              />
            </section>
          </div>
          <p className="muted foot">
            {t("usageHint")} {t("costHint")} {spent.partly && `* ${t("costPart")}`}
          </p>
        </>
      )}
    </Page>
  );
}

function Table({
  head,
  rows,
}: {
  head: string;
  rows: { id: string; name: React.ReactNode; sum: Sum; price: string }[];
}) {
  const { t, language } = useI18n();
  const { short, exact, share } = formats(language);
  return (
    <table>
      <thead>
        <tr>
          <th>{head}</th>
          <th>token</th>
          <th>{t("cacheHits")}</th>
          <th>{t("cost")}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ id, name, sum, price }) => {
          const rate = hits(sum);
          return (
            <tr key={id}>
              <th scope="row">{name}</th>
              <td title={exact(all(sum))}>{short(all(sum))}</td>
              <td>{rate === null ? "–" : share(rate)}</td>
              <td>{price}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
