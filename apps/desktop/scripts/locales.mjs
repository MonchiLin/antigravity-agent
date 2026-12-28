// Checks the texts of all languages: those of the window, of the core, and of the VS Code
// extension. Fails on mistakes. A text that isn't translated yet is only counted, because
// English stands in for it.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const read = (file) => JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
const problems = [];

const forms = (text) => (typeof text === "string" ? { other: text } : text);
const names = (text) => [...new Set(text.match(/\{\w+\}/g) ?? [])].sort().join(" ");

function compare(place, english, texts) {
  for (const [key, text] of Object.entries(texts)) {
    const at = `${place}: ${key}`;
    if (!(key in english)) {
      problems.push(`${at} isn't in the English file`);
      continue;
    }
    const all = forms(text);
    if (!all.other) problems.push(`${at} has no text for "other"`);
    const wanted = names(forms(english[key]).other);
    for (const [form, value] of Object.entries(all)) {
      if (names(value) !== wanted) problems.push(`${at} (${form}) has "${names(value)}" instead of "${wanted}"`);
      if (value.includes("...")) problems.push(`${at} has three dots instead of …`);
    }
  }
  const missing = Object.keys(english).filter((key) => !(key in texts));
  if (missing.length > 0) console.log(`${place}: ${missing.length} not translated yet, such as ${missing[0]}`);
}

const list = (folder) => fs.readdirSync(path.join(root, folder));

// The window has a folder for each language, with a file for each part of the app.
const windowTexts = "apps/desktop/src/locales";
const parts = list(`${windowTexts}/en`);
const partOf = {};
for (const part of parts) {
  for (const key of Object.keys(read(`${windowTexts}/en/${part}`))) {
    if (key in partOf) problems.push(`${windowTexts}/en: ${key} is in ${partOf[key]} and in ${part}`);
    partOf[key] = part;
  }
}
for (const language of list(windowTexts)) {
  const own = list(`${windowTexts}/${language}`);
  for (const part of own) if (!parts.includes(part)) problems.push(`${windowTexts}/${language}/${part} isn't in English`);
  for (const part of parts) {
    const file = `${windowTexts}/${language}/${part}`;
    compare(file, read(`${windowTexts}/en/${part}`), own.includes(part) ? read(file) : {});
  }
}

const coreTexts = "crates/core/locales";
const rust = read(`${coreTexts}/en.json`);
for (const file of list(coreTexts)) compare(`${coreTexts}/${file}`, rust, read(`${coreTexts}/${file}`));

// Each language has to be listed for the window and for the core.
const same = (place, found, wanted) => {
  for (const id of wanted) if (!found.includes(id)) problems.push(`${place} doesn't have ${id}`);
  for (const id of found) if (!wanted.includes(id)) problems.push(`${place} has ${id}, which has no folder in ${windowTexts}`);
};
const source = (file) => fs.readFileSync(path.join(root, file), "utf8");
const languages = list(windowTexts);
const namesOf = source("apps/desktop/src/locales.ts").match(/export const names = \{([^}]*)\}/)?.[1] ?? "";
same("apps/desktop/src/locales.ts", [...namesOf.matchAll(/^\s*"?([\w-]+)"?:/gm)].map(([, id]) => id), languages);
same("crates/core/src/lang.rs", [...source("crates/core/src/lang.rs").matchAll(/locales\/([\w-]+)\.json"/g)].map(([, id]) => id), languages);
same(coreTexts, list(coreTexts).map((file) => path.parse(file).name), languages);

// Rust doesn't check the names of its texts.
const walk = (folder) =>
  fs.readdirSync(path.join(root, folder), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(`${folder}/${entry.name}`) : entry.name.endsWith(".rs") ? [`${folder}/${entry.name}`] : [],
  );
const used = new Set();
for (const file of ["crates/core/src", "apps/desktop/src-tauri/src"].flatMap(walk)) {
  for (const [, key] of fs.readFileSync(path.join(root, file), "utf8").matchAll(/"((?:alert|problem|switch|task|awake|remote|tray|export)\.\w+)"/g)) {
    used.add(key);
    if (!(key in rust)) problems.push(`${file} uses ${key}, which isn't in crates/core/locales/en.json`);
  }
}
for (const key of Object.keys(rust)) if (!used.has(key)) problems.push(`crates/core/locales/en.json: ${key} isn't used`);

// The extension's texts have their English words as keys.
const vscode = "apps/vscode";
const spoken = fs.readFileSync(path.join(root, vscode, "extension.js"), "utf8");
for (const file of fs.readdirSync(path.join(root, vscode, "l10n"))) {
  for (const [key, text] of Object.entries(read(`${vscode}/l10n/${file}`))) {
    if (!spoken.includes(JSON.stringify(key))) problems.push(`${vscode}/l10n/${file}: "${key}" isn't used`);
    if (names(key) !== names(text)) problems.push(`${vscode}/l10n/${file}: "${key}" has other placeholders`);
  }
}
const manifest = read(`${vscode}/package.nls.json`);
for (const file of fs.readdirSync(path.join(root, vscode)).filter((name) => /^package\.nls\..+\.json$/.test(name)))
  compare(`${vscode}/${file}`, manifest, read(`${vscode}/${file}`));

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`Texts: ${Object.keys(partOf).length + Object.keys(rust).length} in the app, all languages match`);
