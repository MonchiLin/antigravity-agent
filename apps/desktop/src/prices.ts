import table from "../../../crates/core/src/prices.json";

/** What the tokens would have cost with an API key, or null when the price isn't known.
 * The table and what it leaves out are explained in `prices.rs` of the core. */
export function cost(
  model: string,
  used: { input: number; cached: number; output: number },
): number | null {
  const price = table.models.find(({ names }) =>
    // A level such as "-high" can follow the name.
    names.some((name) => model === name || model.startsWith(`${name}-`)),
  );
  if (!price) return null;
  return (used.input * price.input + used.cached * price.cached + used.output * price.output) / 1_000_000;
}
