import type { Account } from "./backend";
import type { Translate } from "./i18n";

/** Somebody who used tokens: an account of this app, or another program. */
export type Owner = { id: string; name: string; color: number | undefined };

/** The other programs, by the ids the core gives them. */
const OTHERS = {
  "other:own": "ownAntigravity",
  "other:t3code": "t3Code",
  "other:orca": "orca",
} as const;

/** All accounts that were removed, as the core calls them. */
export const REMOVED = "removed";

export const isOther = (id: string): id is keyof typeof OTHERS => id in OTHERS;

/** Everybody whose usage has a name, accounts first. */
export const ownersOf = (accounts: Account[], t: Translate): Owner[] => [
  ...accounts.map(({ id, name, color }) => ({ id, name, color })),
  ...(Object.keys(OTHERS) as (keyof typeof OTHERS)[]).map((id) => ({ id, name: t(OTHERS[id]), color: undefined })),
];
