import {
  ChartColumn,
  Eye,
  EyeOff,
  Folder,
  LayoutDashboard,
  ListChecks,
  type LucideIcon,
  MessageSquareText,
  Search,
  Settings,
  Users,
} from "lucide-react";
import { type Key, useI18n } from "../i18n";
import { type Page, useShell } from "../shell";
import { shortcut } from "../shortcuts";
import { waiting } from "../tasks";

const PAGES: { page: Page; also?: Page["name"]; icon: LucideIcon; label: Key }[] = [
  { page: { name: "home" }, icon: LayoutDashboard, label: "home" },
  { page: { name: "tasks" }, icon: ListChecks, label: "tasks" },
  { page: { name: "accounts" }, also: "account", icon: Users, label: "accounts" },
  { page: { name: "projects" }, icon: Folder, label: "projects" },
  { page: { name: "talks" }, icon: MessageSquareText, label: "conversations" },
  { page: { name: "usage" }, icon: ChartColumn, label: "usage" },
];

/** The way to every page. In a narrow window only the icons are left. */
export function Sidebar({ page, onSearch }: { page: Page; onSearch: () => void }) {
  const { t } = useI18n();
  const { go, state, save, accounts } = useShell();
  const { hidePrivate } = state.settings;
  const waits = waiting(state.tasks).length;
  return (
    <nav className="sidebar" aria-label={t("pages")}>
      <p className="brand">Antigravity Agent</p>
      <button
        className="find"
        title={`${t("palette")} (${shortcut("Mod+K")})`}
        aria-label={t("palette")}
        onClick={onSearch}
      >
        <Search />
        <span>{t("searchShort")}</span>
        <kbd>{shortcut("Mod+K")}</kbd>
      </button>
      {PAGES.map(({ page: to, also, icon: Icon, label }) => (
        <button
          key={to.name}
          title={t(label)}
          aria-label={
            to.name === "tasks" && waits > 0 ? `${t(label)}, ${t("waitingCount", { n: waits })}` : t(label)
          }
          aria-current={page.name === to.name || page.name === also ? "page" : undefined}
          onClick={() => go(to)}
        >
          <Icon />
          <span>{t(label)}</span>
          {to.name === "tasks" && waits > 0 && <b className="badge">{waits}</b>}
        </button>
      ))}
      <div className="low">
        {accounts.length > 0 && (
          <button
            title={t(hidePrivate ? "showPrivate" : "hidePrivate")}
            aria-label={t("hidePrivate")}
            aria-pressed={hidePrivate}
            onClick={() => save({ hidePrivate: !hidePrivate })}
          >
            {hidePrivate ? <EyeOff /> : <Eye />}
            <span>{t(hidePrivate ? "privateHidden" : "hidePrivate")}</span>
          </button>
        )}
        <button
          title={`${t("settings")} (${shortcut("Mod+,")})`}
          aria-label={t("settings")}
          aria-current={page.name === "settings" ? "page" : undefined}
          onClick={() => go({ name: "settings" })}
        >
          <Settings />
          <span>{t("settings")}</span>
        </button>
      </div>
    </nav>
  );
}
