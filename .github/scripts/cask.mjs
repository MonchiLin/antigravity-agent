// Writes the Homebrew cask for a published release, with the checksums GitHub has of
// its files. Run by hand after publishing: node .github/scripts/cask.mjs v2.0.0
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const FILE = new URL("../../Casks/antigravity-agent.rb", import.meta.url);
const tag = process.argv[2];
if (!/^v\d+\.\d+\.\d+(-[\w.]+)?$/.test(tag ?? "")) throw new Error("Give the tag of a release, such as v2.0.0.");

const release = JSON.parse(
  execFileSync("gh", ["release", "view", tag, "--json", "assets,isDraft", "--repo", "MonchiLin/antigravity-agent"], {
    encoding: "utf8",
  }),
);
// The files of a draft can still be replaced, and nobody else can download them.
if (release.isDraft) throw new Error(`${tag} isn't published yet.`);

const version = tag.slice(1);
const checksum = (arch) => {
  const name = `Antigravity.Agent_${version}_${arch}.dmg`;
  const digest = release.assets.find((asset) => asset.name === name)?.digest;
  const sum = /^sha256:([0-9a-f]{64})$/.exec(digest ?? "")?.[1];
  if (!sum) throw new Error(`No checksum for ${name}.`);
  return sum;
};

const replace = (text, pattern, value) => {
  if (!pattern.test(text)) throw new Error(`${pattern} isn't in the cask.`);
  return text.replace(pattern, (_, before, after) => before + value + after);
};
let cask = readFileSync(FILE, "utf8");
cask = replace(cask, /(\n {2}version ")[^"]*(")/, version);
cask = replace(cask, /(\barm: {3}")[0-9a-f]*(")/, checksum("aarch64"));
cask = replace(cask, /(\bintel: ")[0-9a-f]{64}(")/, checksum("x64"));
writeFileSync(FILE, cask);
console.log(`The cask is for ${version} now.`);
