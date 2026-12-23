// Fails when a text colour is hard to read on a ground it is used on.
import fs from "node:fs";

const LEAST = 4.5;
const css = fs.readFileSync(new URL("../src/tokens.css", import.meta.url), "utf8");
const colors = Object.fromEntries(
  [...css.matchAll(/--ui-([\w-]+): light-dark\((#\w{6}), (#\w{6})\);/g)].map(([, name, ...both]) => [name, both]),
);

const grounds = ["ground", "panel", "lift", "hover", "pick", "need"];
const pairs = [
  ...["ink", "mid", "soft", "teal", "gold", "red"].flatMap((text) => grounds.map((on) => [text, on])),
  ["on-teal", "teal"],
];

const light = (hex) =>
  [1, 3, 5]
    .map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);

let lowest = Infinity;
let failed = false;
function check(what, text, ground) {
  const [a, b] = [text, ground].map(light);
  const contrast = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  lowest = Math.min(lowest, contrast);
  if (contrast >= LEAST) return;
  failed = true;
  console.error(`${what} is ${contrast.toFixed(2)}, and needs ${LEAST}`);
}

for (const [text, on] of pairs) {
  for (const [i, theme] of ["light", "dark"].entries()) check(`${theme}: ${text} on ${on}`, colors[text][i], colors[on][i]);
}
// A letter in the colour of an account, on a light version of the same colour.
const mix = (a, b, share) =>
  "#" +
  [1, 3, 5]
    .map((at) => Math.round(parseInt(a.slice(at, at + 2), 16) * share + parseInt(b.slice(at, at + 2), 16) * (1 - share)))
    .map((c) => c.toString(16).padStart(2, "0"))
    .join("");
const hues = Object.keys(colors).filter((name) => name.startsWith("hue-"));
for (const hue of hues) {
  for (const [i, theme] of ["light", "dark"].entries()) {
    check(
      `${theme}: ${hue} on its tint`,
      mix(colors[hue][i], colors.ink[i], 0.88),
      mix(colors[hue][i], colors.panel[i], [0.13, 0.2][i]),
    );
  }
}
if (failed) process.exit(1);
console.log(`Text contrast: ${(pairs.length + hues.length) * 2} pairs, the lowest is ${lowest.toFixed(2)}`);
