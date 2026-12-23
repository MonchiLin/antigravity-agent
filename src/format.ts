import type { Used } from "./backend";
import type { Language } from "./i18n";
import { cost } from "./prices";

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

/** What the tokens would have cost, and whether some of them have no known price. */
export function price(used: Used[]) {
  let value = 0;
  let partly = false;
  for (const item of used) {
    const part = cost(item.model, item);
    if (part === null) partly = true;
    else value += part;
  }
  return { value, partly };
}

/** The start of the day in the user's time zone. */
export const dayOf = (time: number) => new Date(time).setHours(0, 0, 0, 0);

export function formats(language: Language) {
  const dollars = new Intl.NumberFormat(language, { style: "currency", currency: "USD" });
  const short = new Intl.NumberFormat(language, { notation: "compact", maximumFractionDigits: 1 });
  const exact = new Intl.NumberFormat(language);
  const share = new Intl.NumberFormat(language, { style: "percent" });
  return {
    short: short.format,
    exact: exact.format,
    share: share.format,
    money: (value: number) =>
      // Small amounts would all look like nothing.
      value > 0 && value < 0.01 ? `< ${dollars.format(0.01)}` : dollars.format(value),
  };
}
