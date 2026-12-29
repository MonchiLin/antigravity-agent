import type { Account, QuotaPoint } from "../backend";
import { formats, missingReasons, price, priceOf } from "../format";
import { useI18n } from "../i18n";
import { usePrices } from "../prices";
import { isUsedUp, percent as quotaPercent, wasReset } from "../quota";
import { useShell } from "../shell";
import { useUsed } from "../used";
import { isGemini, tokensLeft, weeksOf } from "../worth";

const DAYS = 30;

/** What the plan costs, and what the work of a month would have cost without it. */
export function PlanWorth({ account, price: paid }: { account: Account; price: NonNullable<Account["price"]> }) {
  const { t, language } = useI18n();
  const { now } = useShell();
  const prices = usePrices();
  const used = useUsed();
  const since = now / 1000 - DAYS * 86_400;
  const spent = priceOf(used.filter((u) => u.accountId === account.id && u.at >= since));
  const missing = missingReasons(spent, t);
  // Both in the currency the user pays in.
  const { money } = formats(language, paid.yuan ? prices.yuan : null);
  const dollars = paid.yuan ? paid.amount / prices.yuan : paid.amount;
  const times = new Intl.NumberFormat(language, { maximumFractionDigits: 1 });
  const costDates = spent.dates.length > 0 ? spent.dates.join(", ") : prices.checked;
  return (
    <section className="worth" aria-label={t("planWorth")}>
      <h3>{t("planWorth")}</h3>
      <dl className="numbers">
        <div>
          <dt>{t("planPaid")}</dt>
          <dd>{money(dollars)}</dd>
        </div>
        <div>
          <dt>{t("planUsed", { n: DAYS })}</dt>
          <dd title={missing.length > 0 ? missing.join(" ") : t("costEffectiveDates", { dates: costDates })}>
            {spent.hasCost ? money(spent.value) : "–"}
            {spent.hasCost && spent.partly && "*"}
          </dd>
        </div>
        <div>
          <dt>{t("planTimes")}</dt>
          <dd>{spent.hasCost ? t("times", { n: times.format(spent.value / dollars) }) : "–"}</dd>
        </div>
        {spent.hasSavings && spent.savings > 0 && (
          <div>
            <dt>{t("cacheSavings")}</dt>
            <dd title={t("cacheSavingsHint")}>{money(spent.savings)}</dd>
          </div>
        )}
      </dl>
      <p className="details-note">
        {t("planWorthHint")} {t("costEffectiveDates", { dates: costDates })}{" "}
        {missing.length > 0 && `* ${missing.join(" ")}`}
      </p>
    </section>
  );
}

/** How much work each percent of the weekly quota was good for, week by week. */
export function Worth({ account, points }: { account: Account; points: QuotaPoint[] }) {
  const { t, language } = useI18n();
  const { state } = useShell();
  const prices = usePrices();
  const used = useUsed();
  const { money, short } = formats(language, state.settings.yuan ? prices.yuan : null);
  const percent = new Intl.NumberFormat(language, { style: "percent", maximumFractionDigits: 0 });
  const day = new Intl.DateTimeFormat(language, { month: "short", day: "numeric" });
  const groups = (account.quota?.groups ?? []).flatMap((group) => {
    const bucket = group.buckets.find(({ window }) => window === "weekly");
    if (!bucket) return [];
    const weeks = weeksOf(points, used, account.id, bucket.id, isGemini(group.name));
    const estimate = isUsedUp(bucket.remaining) ? 0 : tokensLeft(weeks, bucket.remaining);
    return [{ name: group.name, weeks, bucket, estimate }];
  });
  const current = groups.filter(({ bucket }) => !account.paused && !account.problem && !wasReset(bucket));
  const history = groups.filter(({ weeks }) => weeks.some((week) => !week.little && week.used.length > 0));
  const past = history.length > 0 && (
    <section className="worth" aria-label={t("worth")}>
      <h3>{t("worth")}</h3>
      {history.map(({ name, weeks }) => (
        <table key={name} className="ui-table">
          <caption>{name}</caption>
          <thead>
            <tr>
              <th scope="col">{t("worthWeek")}</th>
              <th scope="col">{t("worthUsed")}</th>
              <th scope="col">{t("cost")}</th>
              <th scope="col">{t("worthEach")}</th>
            </tr>
          </thead>
          <tbody>
            {weeks.map((week) => {
              const { value, partly } = price(prices, week.used);
              const known = !week.little && value > 0;
              return (
                <tr key={week.from}>
                  <td>{day.formatRange(week.from * 1000, week.to * 1000)}</td>
                  <td>{percent.format(week.part)}</td>
                  <td title={partly ? t("costPart") : undefined}>
                    {money(value)}
                    {partly && "*"}
                  </td>
                  <td>{known ? money(value / (week.part * 100)) : <span title={t("worthLittle")}>–</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ))}
      <p className="details-note">{t("worthHint")}</p>
    </section>
  );
  return (
    <>
      {current.length > 0 && (
        <section className="worth" aria-label={t("tokensLeft")}>
          <h3>{t("tokensLeft")}</h3>
          <dl className="numbers token-estimates">
            {current.map(({ name, bucket, estimate }) => (
              <div key={name}>
                <dt>{name} · {quotaPercent(bucket.remaining)}%</dt>
                <dd>{estimate === null ? t("tokensUnknown") : short(estimate)}</dd>
              </div>
            ))}
          </dl>
          <p className="details-note">{t("tokensLeftHint")}</p>
        </section>
      )}
      {past}
    </>
  );
}
