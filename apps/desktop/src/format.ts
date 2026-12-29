import type { Used } from "./backend";
import type { Language } from "./i18n";
import { cost, type PriceSummary, type Prices, summarizeQuotes } from "./prices";

export type Sum = { input: number; cached: number; output: number };
export const none = (): Sum => ({ input: 0, cached: 0, output: 0 });
export const add = (sum: Sum, used: Sum) => {
  sum.input += used.input;
  sum.cached += used.cached;
  sum.output += used.output;
};
export const all = (sum: Sum) => sum.input + sum.cached + sum.output;
/** The part of the input that came from the cache, or null without any input. */
export const hits = (sum: Sum) =>
  sum.input + sum.cached > 0 ? sum.cached / (sum.input + sum.cached) : null;

/** What the tokens would have cost at current flat list prices, and whether some have no
 * known price. Used where prices should stay constant across weeks. */
export function price(prices: Prices, used: Used[]) {
  let value = 0;
  let partly = false;
  for (const item of used) {
    const part = cost(prices, item.model, item);
    if (part === null) partly = true;
    else value += part;
  }
  return { value, partly };
}

/** Historical API-equivalent cost, cache read savings, effective dates, and missing items
 * computed by the core pricing engine. */
export function priceOf(used: Used[]): PriceSummary {
  return summarizeQuotes(used.map((item) => item.quote));
}

/** Human-readable missing-item reasons for a quoted price summary. */
export function missingReasons(
  summary: Pick<PriceSummary, "missingModel" | "missingHistory" | "missingCacheWrite">,
  t: (key: "costMissing" | "costMissingHistory" | "costMissingCacheWrite") => string,
): string[] {
  const reasons: string[] = [];
  if (summary.missingModel) reasons.push(t("costMissing"));
  if (summary.missingHistory) reasons.push(t("costMissingHistory"));
  if (summary.missingCacheWrite) reasons.push(t("costMissingCacheWrite"));
  return reasons;
}

/** The start of the day in the user's time zone. */
export const dayOf = (time: number) => new Date(time).setHours(0, 0, 0, 0);

/** The start of the day some days later. Not every day has 24 hours, and where the clocks
 * change at midnight one of them begins at 1:00. */
export const later = (day: number, days: number) => {
  const date = new Date(day);
  date.setDate(date.getDate() + days);
  return dayOf(date.getTime());
};

/** `yuan` for a US dollar, when prices are shown in Chinese yuan. They are always given in
 * dollars. */
export function formats(language: Language, yuan?: number | null) {
  const paid = new Intl.NumberFormat(language, { style: "currency", currency: yuan ? "CNY" : "USD" });
  const short = new Intl.NumberFormat(language, { notation: "compact", maximumFractionDigits: 1 });
  const exact = new Intl.NumberFormat(language);
  const share = new Intl.NumberFormat(language, { style: "percent" });
  return {
    short: short.format,
    exact: exact.format,
    share: share.format,
    money: (dollars: number) => {
      const value = dollars * (yuan || 1);
      // Small amounts would all look like nothing.
      return value > 0 && value < 0.01 ? `< ${paid.format(0.01)}` : paid.format(value);
    },
  };
}

export function sizeText(bytes: number): string {
  const [value, unit] =
    bytes >= 1024 ** 3
      ? [bytes / 1024 ** 3, "GB"]
      : bytes >= 1024 ** 2
        ? [bytes / 1024 ** 2, "MB"]
        : [bytes / 1024, "KB"];
  return `${value.toFixed(1)} ${unit}`;
}
