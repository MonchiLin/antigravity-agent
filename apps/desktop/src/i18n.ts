import { createContext, useContext, useEffect } from "react";
import type { Account, Problem } from "./backend";
import { dayOf } from "./format";
import { isOld } from "./quota";
import en from "./locales/en.json";
import zhCN from "./locales/zh-CN.json";
import zhTW from "./locales/zh-TW.json";

export type Key = keyof typeof en;

/** A text, or its forms for different numbers. `n` decides which one is used. The names of
 * the forms are those of `Intl.PluralRules`. */
type Text = string | ({ other: string } & Partial<Record<Intl.LDMLPluralRule, string>>);

/** To add a language, put its file into `locales` and list it here and in `lang.rs`.
 * Texts it doesn't have yet are shown in English. */
const locales = {
  en: { label: "English", texts: en },
  "zh-CN": { label: "简体中文", texts: zhCN },
  "zh-TW": { label: "繁體中文", texts: zhTW },
} satisfies Record<string, { label: string; texts: Partial<Record<Key, Text>> }>;
export type Language = keyof typeof locales;

const ids = Object.keys(locales) as Language[];
export const languages = ids.map((id) => ({ id, label: locales[id].label }));

/** With the script and region a language usually has. Linux can report names such as "C",
 * which aren't languages. */
function whole(id: string): Intl.Locale {
  try {
    return new Intl.Locale(id).maximize();
  } catch {
    return new Intl.Locale("en").maximize();
  }
}

export function resolveLanguage(saved: string | null): Language {
  if (saved && saved in locales) return saved as Language;
  // The script counts more than the region: zh-Hans-HK is Simplified, zh-HK is Traditional.
  const system = whole(navigator.language);
  const alike = ids.filter((id) => {
    const { language, script } = whole(id);
    return language === system.language && script === system.script;
  });
  return alike.find((id) => whole(id).region === system.region) ?? alike[0] ?? "en";
}

/** Tells the page its language, which decides about fonts and widths. Every window needs it. */
export function usePageLanguage(language: Language | undefined) {
  useEffect(() => {
    if (language) document.documentElement.lang = language;
  }, [language]);
}

export type Translate = (key: Key, values?: Record<string, string | number>) => string;

export function translator(language: Language): Translate {
  const texts: Partial<Record<Key, Text>> = locales[language].texts;
  return (key, values = {}) => {
    const own = texts[key];
    const text: Text = own ?? en[key];
    // English forms need English rules, also where they stand in for a missing text.
    const form = typeof text === "string" ? text : pick(text, own === undefined ? "en" : language, Number(values.n));
    return form.replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? ""));
  };
}

const pick = (forms: Exclude<Text, string>, language: Language, n: number) =>
  forms[new Intl.PluralRules(language).select(n)] ?? forms.other;

export function describe(t: Translate, problem: Problem): string {
  const key = `error.${problem.code}`;
  return t((key in en ? key : "error.unknown") as Key, { detail: problem.detail ?? "" });
}

/** Problems whose message already says everything the raw detail would. */
const selfExplanatory = new Set(["awake_refused", "already_added", "rules_changed", "rules_long", "rules_text", "message_empty", "message_long", "message_name", "message_taken", "message_many", "plugin_source", "folder_missing", "file_missing", "folder_taken", "folder_rule_taken", "server_name", "server_target", "server_kind", "server_values", "server_taken", "args_command", "args_dangerous", "args_managed", "signed_out", "wrong_account", "account_other", "account_paused", "switch_open", "switch_both", "mcp_kept", "ssh_key_missing", "ssh_key_invalid", "agy_outdated", "agy_shared"]);

export function detailOf(problem: Problem): string | null {
  return selfExplanatory.has(problem.code) ? null : problem.detail;
}

/** The largest two units, such as "2 days 21 hr". */
export function duration(language: Language, milliseconds: number): string {
  const minutes = Math.max(1, Math.round(milliseconds / 60_000));
  const parts: [number, string][] = [
    [Math.floor(minutes / 1440), "day"],
    [Math.floor((minutes % 1440) / 60), "hour"],
    [minutes % 60, "minute"],
  ];
  const first = parts.findIndex(([value]) => value > 0);
  return parts
    .slice(first, first + 2)
    .filter(([value]) => value > 0)
    .map(([value, unit]) =>
      new Intl.NumberFormat(language, { style: "unit", unit, unitDisplay: "short" }).format(value),
    )
    .join(" ");
}

/** How many days of the calendar a time is away, negative for one that is over. Rounded,
 * because days are an hour longer or shorter when the clocks change. */
export const daysTo = (time: number, now: number) => Math.round((dayOf(time) - dayOf(now)) / 86_400_000);

/** A time, such as "tomorrow 09:30", "Tue 09:30" or "Dec 3 09:30". A weekday is always
 * one to come. The short form has the weekday for tomorrow, too, because that word is long
 * in some languages. */
export function moment(language: Language, time: number, now: number, short = false): string {
  const days = daysTo(time, now);
  const clock = new Intl.DateTimeFormat(language, { hour: "numeric", minute: "2-digit" }).format(time);
  if (days === 0) return clock;
  const date =
    days === 1 && !short
      ? new Intl.RelativeTimeFormat(language, { numeric: "auto" }).format(1, "day")
      : new Intl.DateTimeFormat(
          language,
          days > 0 && days < 7 ? { weekday: "short" } : { month: "short", day: "numeric" },
        ).format(time);
  return `${date} ${clock}`;
}

/** Such as "5 hours ago" for the last 24 hours, and "yesterday" before that. */
export function ago(language: Language, seconds: number, now: number): string {
  const minutes = Math.round((now / 1000 - seconds) / 60);
  const format = new Intl.RelativeTimeFormat(language, { numeric: "auto" });
  if (minutes < 60) return format.format(-Math.max(0, minutes), "minute");
  if (minutes < 1440) return format.format(-Math.round(minutes / 60), "hour");
  // Words such as "yesterday" are about the calendar. A day with 25 hours has no yesterday
  // that is 24 hours ago.
  return format.format(Math.min(-1, daysTo(seconds * 1000, now)), "day");
}

/** Why the numbers of an account are old, or nothing while they aren't. */
export const oldBecause = (t: Translate, language: Language, account: Account, refreshMinutes: number, now: number) =>
  isOld(account, refreshMinutes, now)
    ? `${describe(t, account.problem ?? { code: "unknown", detail: null })} · ${t("oldSince", { time: ago(language, account.quota?.updatedAt ?? 0, now) })}`
    : null;

export const I18n = createContext<{ t: Translate; language: Language }>({
  t: translator("en"),
  language: "en",
});
export const useI18n = () => useContext(I18n);
