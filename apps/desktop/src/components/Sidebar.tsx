import {
  IconButton,
  Letter,
  levelOf,
  Ring,
  Sidebar as Bar,
  SidebarGroup,
  SidebarItem,
  SidebarSearch,
} from "@antigravity-agent/ui";
import {
  ChartColumn,
  Eye,
  EyeOff,
  Folder,
  LayoutDashboard,
  ListChecks,
  type LucideIcon,
  MessageSquareText,
  Plus,
  Settings,
  Users,
} from "lucide-react";
import type { Account } from "../backend";
import { describe, type Key, oldBecause, useI18n } from "../i18n";
import { usePrivate } from "../privacy";
import { needsUser, percent, tightest } from "../quota";
import { type Page, useShell } from "../shell";
import { shortcut } from "../shortcuts";
import { waiting } from "../tasks";
import { Old } from "./ui";

const PAGES: { page: Page; icon: LucideIcon; label: Key }[] = [
  { page: { name: "home" }, icon: LayoutDashboard, label: "home" },
  { page: { name: "tasks" }, icon: ListChecks, label: "tasks" },
  { page: { name: "projects" }, icon: Folder, label: "projects" },
  { page: { name: "talks" }, icon: MessageSquareText, label: "conversations" },
  { page: { name: "usage" }, icon: ChartColumn, label: "usage" },
];

/** The way to every page and every account. In a narrow window only the icons are left. */
export function Sidebar({ page, onSearch }: { page: Page; onSearch: () => void }) {
  const { t } = useI18n();
  const { go, state, save, accounts, ready, signIn } = useShell();
  const { hidePrivate } = state.settings;
  const waits = waiting(state.tasks).length;
  const unread = state.unreadTasks.filter((u) => accounts.some((a) => a.id === u.accountId)).length;
  const taskBadge = waits + unread;
  const taskAbout =
    waits > 0 && unread > 0
      ? t("waitingAndUnreadCount", { waiting: waits, unread })
      : waits > 0
        ? t("waitingCount", { n: waits })
        : unread > 0
          ? t("unreadCount", { n: unread })
          : undefined;
  return (
    <Bar
      label={t("pages")}
      foot={
        <>
          {accounts.length > 0 && (
            <SidebarItem
              name={t(hidePrivate ? "privateHidden" : "hidePrivate")}
              icon={hidePrivate ? <EyeOff /> : <Eye />}
              pressed={hidePrivate}
              onClick={() => save({ hidePrivate: !hidePrivate })}
            />
          )}
          <SidebarItem
            name={t("settings")}
            icon={<Settings />}
            current={page.name === "settings"}
            onClick={() => go({ name: "settings" })}
          />
        </>
      }
    >
      <SidebarSearch
        name={t("palette")}
        text={t("searchShort")}
        keys={shortcut("Mod+K")}
        onClick={onSearch}
      />
      {PAGES.map(({ page: to, icon: Icon, label }) => (
        <SidebarItem
          key={to.name}
          name={t(label)}
          about={to.name === "tasks" ? taskAbout : undefined}
          icon={<Icon />}
          count={to.name === "tasks" ? taskBadge : undefined}
          current={page.name === to.name}
          onClick={() => go(to)}
        />
      ))}
      <SidebarGroup
        title={t("accounts")}
        action={
          <IconButton small name={t("addAccount")} disabled={!ready} onClick={() => signIn(null)}>
            <Plus />
          </IconButton>
        }
      >
        <SidebarItem
          name={t("allAccounts")}
          icon={<Users />}
          current={page.name === "accounts"}
          onClick={() => go({ name: "accounts" })}
        />
        {accounts.map((account) => (
          <AccountItem
            key={account.id}
            account={account}
            current={page.name === "account" && page.id === account.id}
          />
        ))}
      </SidebarGroup>
    </Bar>
  );
}

function AccountItem({ account, current }: { account: Account; current: boolean }) {
  const { t, language } = useI18n();
  const shown = usePrivate();
  const { go, now, state } = useShell();
  const old = oldBecause(t, language, account, state.settings.refreshMinutes, now);
  const rest = account.paused || needsUser(account) ? undefined : tightest(account.quota)?.bucket.remaining;
  const stopped = account.paused
    ? t("paused")
    : needsUser(account) && account.problem
      ? shown(describe(t, account.problem))
      : null;
  const left = rest === undefined ? null : t("left", { percent: percent(rest) });
  return (
    <SidebarItem
      name={account.name}
      about={stopped ?? ([left, old].filter(Boolean).join("\n") || undefined)}
      icon={<Letter name={account.name} hue={account.color} />}
      current={current}
      end={
        rest !== undefined ? (
          <>
            {old ? <Old why={old} /> : <Ring name={left ?? ""} part={rest} level={levelOf(rest)} />}
            <span className="sidebar-left" data-level={levelOf(rest)}>
              {percent(rest)}
            </span>
          </>
        ) : account.paused ? (
          t("paused")
        ) : needsUser(account) ? (
          <span className="sidebar-left" data-level="least">
            !
          </span>
        ) : undefined
      }
      onClick={() => go({ name: "account", id: account.id })}
    />
  );
}
