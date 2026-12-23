import {
  ChartColumn,
  Eye,
  EyeOff,
  Folder,
  LayoutDashboard,
  type LucideIcon,
  MessageSquareText,
  Search,
  Settings,
  Users,
} from "lucide-react";
import { type Key, useI18n } from "../i18n";
import { type Page, useShell } from "../shell";
import { shortcut } from "../shortcuts";

const PAGES: { page: Page; also?: Page["name"]; icon: LucideIcon; label: Key }[] = [
  { page: { name: "home" }, icon: LayoutDashboard, label: "home" },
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
          aria-label={t(label)}
          aria-current={page.name === to.name || page.name === also ? "page" : undefined}
          onClick={() => go(to)}
        >
          <Icon />
          <span>{t(label)}</span>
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
