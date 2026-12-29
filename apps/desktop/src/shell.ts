import { createContext, useContext } from "react";
import type { Account, Editor, Project, Settings, State } from "./backend";
import type { Availability, QuotaWindow } from "./quota";
import type { Updates } from "./updates";

export type AccountTab = "quota" | "health" | "conversations" | "extras" | "options";
export const SECTIONS = [
  "general",
  "look",
  "quota",
  "switching",
  "programs",
  "maintenance",
  "keys",
] as const;
export type Section = (typeof SECTIONS)[number];

export type Page =
  | { name: "home" | "tasks" }
  /** `folder` only chooses what is counted. */
  | { name: "usage"; folder?: string }
  /** `from` is the account whose page was just left. */
  | { name: "accounts"; from?: string; filter?: { model?: string; period?: QuotaWindow; group?: Availability | "all" } }
  | { name: "account"; id: string; tab?: AccountTab }
  /** `account` and `folder` only choose what is listed. */
  | { name: "talks"; id?: string; account?: string; folder?: string }
  | { name: "projects"; id?: string }
  | { name: "settings"; section?: Section };

/** What every page can use. */
export type Shell = {
  state: State;
  /** Only with the quota the user wants to see. */
  accounts: Account[];
  editors: Editor[];
  updates: Updates;
  /** The current time, renewed every half a minute. */
  now: number;
  /** agy can be used. */
  ready: boolean;
  go: (page: Page) => void;
  /** Shows the problem at the top when the action fails. */
  run: (action: () => Promise<unknown>) => Promise<void>;
  save: (settings: Partial<Settings>) => Promise<void>;
  copy: (text: string, done: string) => void;
  signIn: (account: Account | null) => void;
  addProject: () => void;
  addSshProject: () => void;
  open: (project: Project, how?: "resume") => Promise<void>;
  /** Asks for a first message, then opens it. */
  openWith: (project: Project, first?: string) => void;
  remove: (project: Project) => void;
};

export const ShellContext = createContext<Shell | null>(null);

export function useShell(): Shell {
  const shell = useContext(ShellContext);
  if (!shell) throw new Error("outside of the window");
  return shell;
}
