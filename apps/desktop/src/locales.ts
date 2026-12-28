import accounts from "./locales/en/accounts.json";
import app from "./locales/en/app.json";
import common from "./locales/en/common.json";
import conversations from "./locales/en/conversations.json";
import errors from "./locales/en/errors.json";
import extras from "./locales/en/extras.json";
import projects from "./locales/en/projects.json";
import settings from "./locales/en/settings.json";
import tasks from "./locales/en/tasks.json";
import usage from "./locales/en/usage.json";
import worktrees from "./locales/en/worktrees.json";

/** The English texts, which decide about the names of all texts. */
export const en = {
  ...common,
  ...app,
  ...accounts,
  ...extras,
  ...projects,
  ...worktrees,
  ...conversations,
  ...tasks,
  ...usage,
  ...settings,
  ...errors,
};
export type Key = keyof typeof en;

/** A text, or its forms for different numbers. `n` decides which one is used. The names of
 * the forms are those of `Intl.PluralRules`. */
export type Text = string | ({ other: string } & Partial<Record<Intl.LDMLPluralRule, string>>);

/** To add a language, put its folder into `locales`, its name here, and its file for the
 * core into `lang.rs`. Texts it doesn't have yet are shown in English. */
export const names = {
  en: "English",
  es: "Español",
  id: "Bahasa Indonesia",
  "pt-BR": "Português (Brasil)",
  ja: "日本語",
  ko: "한국어",
  "zh-CN": "简体中文",
  "zh-TW": "繁體中文",
};
export type Language = keyof typeof names;

type Texts = Partial<Record<Key, Text>>;
const files = import.meta.glob<Texts>("./locales/*/*.json", { eager: true, import: "default" });

/** The texts of each language, put together from the files in its folder. */
export const texts = {} as Record<Language, Texts>;
for (const [file, part] of Object.entries(files)) {
  const language = file.split("/")[2] as Language;
  texts[language] = { ...texts[language], ...part };
}
