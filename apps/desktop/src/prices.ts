/**
 * What the models cost with an API key, in US dollars for a million tokens: input,
 * cached input and output. Standard prices, checked on 2026-12-23.
 * https://ai.google.dev/gemini-api/docs/pricing
 * https://platform.claude.com/docs/en/about-claude/pricing
 *
 * Only models whose price is known for sure. The orchestrators mix several models, and
 * the transcripts don't say how much each one did.
 */
const PRICES: [RegExp, [number, number, number]][] = [
  [/^gemini-4-carbon(-|$)/, [4, 0.2, 20]],
  [/^gemini-4-neon(-|$)/, [3, 0.15, 15]],
  [/^gemini-(4-)?helium(-|$)/, [1.5, 0.075, 7.5]],
  [/^gemini-4-hydrogen(-|$)/, [1.5, 0.075, 7.5]],
  [/^claude-opus-5-5(-|$)/, [4, 0.2, 20]],
  [/^claude-sonnet-5-5(-|$)/, [2, 0.1, 10]],
];

/** What the tokens would have cost, or null when the price isn't known. */
export function cost(
  model: string,
  used: { input: number; cached: number; output: number },
): number | null {
  const price = PRICES.find(([name]) => name.test(model))?.[1];
  if (!price) return null;
  const [input, cached, output] = price;
  return (used.input * input + used.cached * cached + used.output * output) / 1_000_000;
}
