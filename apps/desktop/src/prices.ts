import { createContext, useContext } from "react";
import builtIn from "../../../crates/core/src/prices.json";

export type Rate = {
  from: string;
  tier?: string;
  input: number;
  cached: number;
  output: number;
  cacheWrite?: number | null;
};

/** The prices as the core knows them, in US dollars for a million tokens. */
export type Prices = {
  checked: string;
  /** Chinese yuan for a US dollar. */
  yuan: number;
  models: { names: string[]; input: number; cached: number; output: number; rates?: Rate[] }[];
};

export type Quote = {
  cost: number | null;
  cacheSavings: number | null;
  effectiveDates: string[];
  tier?: string | null;
  missingModel: boolean;
  missingHistory: boolean;
  missingCacheWrite: boolean;
};

export type PriceSummary = {
  /** API-equivalent cost in US dollars (0 when nothing could be priced). */
  value: number;
  /** True when at least one item produced a priced cost. */
  hasCost: boolean;
  /** Estimated savings from reading cache instead of regular input, in US dollars. */
  savings: number;
  /** True when at least one item produced a cache-savings estimate. */
  hasSavings: boolean;
  /** Unique sorted UTC effective dates (`YYYY-MM-DD`) applied. */
  dates: string[];
  partly: boolean;
  missingModel: boolean;
  missingHistory: boolean;
  missingCacheWrite: boolean;
};

export const BUILT_IN: Prices = builtIn;
export const PricesContext = createContext<Prices>(BUILT_IN);
export const usePrices = () => useContext(PricesContext);

/** Aggregates core-computed quotes across buckets, models, or conversation turns. */
export function summarizeQuotes(quotes: Quote[]): PriceSummary {
  let value = 0;
  let hasCost = false;
  let savings = 0;
  let hasSavings = false;
  const dateSet = new Set<string>();
  let missingModel = false;
  let missingHistory = false;
  let missingCacheWrite = false;
  for (const q of quotes) {
    if (q.cost !== null) {
      value += q.cost;
      hasCost = true;
    }
    if (q.cacheSavings !== null) {
      savings += q.cacheSavings;
      hasSavings = true;
    }
    for (const d of q.effectiveDates) dateSet.add(d);
    if (q.missingModel) missingModel = true;
    if (q.missingHistory) missingHistory = true;
    if (q.missingCacheWrite) missingCacheWrite = true;
  }
  const dates = [...dateSet].sort();
  return {
    value,
    hasCost,
    savings,
    hasSavings,
    dates,
    partly: missingModel || missingHistory || missingCacheWrite,
    missingModel,
    missingHistory,
    missingCacheWrite,
  };
}

/** What the tokens would have cost with an API key at the current flat list prices, or null
 * when the price isn't known. Kept constant across weeks for per-1% quota trend comparisons. */
export function cost(
  { models }: Prices,
  model: string,
  used: { input: number; cached: number; output: number },
): number | null {
  const price = models.find(({ names }) =>
    // A level such as "-high" can follow the name.
    names.some((name) => model === name || model.startsWith(`${name}-`)),
  );
  if (!price) return null;
  return (used.input * price.input + used.cached * price.cached + used.output * price.output) / 1_000_000;
}
