import { createContext, useContext } from "react";
import builtIn from "../../../crates/core/src/prices.json";

/** The prices as the core knows them, in US dollars for a million tokens. */
export type Prices = {
  checked: string;
  /** Chinese yuan for a US dollar. */
  yuan: number;
  models: { names: string[]; input: number; cached: number; output: number }[];
};
export const BUILT_IN: Prices = builtIn;
export const PricesContext = createContext<Prices>(BUILT_IN);
export const usePrices = () => useContext(PricesContext);

/** What the tokens would have cost with an API key, or null when the price isn't known.
 * What the table leaves out is explained in `prices.rs` of the core. */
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
