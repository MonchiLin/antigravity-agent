import { CommandPalette } from "@antigravity-agent/ui";
import {
  AppWindow,
  Bookmark,
  ChartColumn,
  CodeXml,
  Eye,
  Folder,
  FolderPlus,
  LayoutDashboard,
  ListChecks,
  LogIn,
  type LucideIcon,
  MessageSquareText,
  PictureInPicture2,
  MessageSquarePlus,
  Play,
  RefreshCw,
  Server,
  Settings,
  SquareTerminal,
  SunMoon,
  UserPlus,
  Users,
} from "lucide-react";
import { useContext, useEffect, useMemo, useState } from "react";
import { backend, type Found, onSsh, type Problem, toProblem } from "../backend";
import { type Key, translator, useI18n } from "../i18n";
import { usePrivate } from "../privacy";
import { byQuota, left, needsUser, percent } from "../quota";
import { score } from "../score";
import { type Section, useShell } from "../shell";
import { idIn, isWhole } from "../talks";
import { Notify, ProblemNote } from "./ui";

type Group = "projects" | "accounts" | "actions" | "goTo" | "conversations";
type Command = {
  id: string;
  group: Group;
  icon: LucideIcon;
  title: string;
  /** At the end of the line. */
  hint?: string;
  /** The colour of the account it is about. */
  color?: number;
  /** Finds it too, without being shown. */
  also?: string;
  /** Offered before anything is typed. */
  first?: boolean;
  run: () => unknown;
};

/** Of groups that fit equally well, the first one is more likely meant. */
const NAMES: Record<Group, Key> = {
  projects: "projects",
  accounts: "accounts",
  actions: "actions",
  goTo: "goTo",
  conversations: "conversations",
};
/** More of one kind would hide the others. */
const MOST = 7;

/** Where each setting is. */
const SETTINGS: [Key, Section][] = [
  ["language", "general"],
  ["terminal", "general"],
  ["startAtLogin", "general"],
  ["closeToTray", "general"],
  ["stayAwake", "general"],
  ["hotkey", "general"],
  ["theme", "look"],
  ["zoom", "look"],
  ["refreshEvery", "quota"],
  ["quotaAlerts", "quota"],
  ["accountAlerts", "quota"],
  ["taskAlerts", "quota"],
  ["shownModels", "quota"],
  ["switchMode", "switching"],
  ["agyLocation", "programs"],
  ["backup", "maintenance"],
  ["checkUpdates", "maintenance"],
  ["shortcuts", "keys"],
];

/** Everything that can be done right now. */
function useCommands(): Command[] {
  const { t, language } = useI18n();
  const notify = useContext(Notify);
  const shell = useShell();
  return useMemo(() => {
    const { state, accounts, editors, ready, go, run, save, signIn, open, openWith } = shell;
    // Many know the English words, whatever language they read.
    const english = language === "en" ? null : translator("en");
    const also = (key: Key) => english?.(key) ?? "";
    const { settings } = state;
    const usable = accounts
      .filter((a) => !a.paused && !needsUser(a))
      .sort(byQuota);
    const quota = (id: string | null) => {
      const account = accounts.find((a) => a.id === id);
      const rest = account ? left(account) : null;
      return rest === null ? null : percent(rest);
    };

    const recent = [...state.projects].sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0));
    const projects = recent.flatMap((project, i): Command[] => {
      const { id, name, path } = project;
      const own = accounts.find((a) => a.id === project.accountId);
      const missing = state.missing.includes(id);
      const list: Command[] = [];
      if (ready && own && !missing) {
        list.push({
          id: `open ${id}`,
          group: "projects",
          icon: SquareTerminal,
          title: t("openNamed", { name }),
          hint: own.name,
          color: own.color,
          also: `${path} ${t("openNamedWith", { name, account: own.name })} ${english?.("openNamedAs", { name, account: own.name }) ?? ""}`,
          first: i < 5,
          run: () => open(project),
        });
        list.push({
          id: `tell ${id}`,
          group: "projects",
          icon: MessageSquarePlus,
          title: t("openNamedMessage", { name }),
          hint: own.name,
          color: own.color,
          also: english?.("openNamedMessage", { name }),
          run: () => openWith(project),
        });
        for (const m of state.messages) {
          if (m.projectId !== null && m.projectId !== id) continue;
          list.push({
            id: `say ${id} ${m.id}`,
            group: "projects",
            icon: Bookmark,
            title: t("openNamedSaved", { name, message: m.name }),
            hint: own.name,
            color: own.color,
            also: english?.("openNamedSaved", { name, message: m.name }),
            run: () => openWith(project, m.text),
          });
        }
        if (state.resumable.includes(id))
          list.push({
            id: `resume ${id}`,
            group: "projects",
            icon: Play,
            title: t("resumeNamed", { name }),
            hint: own.name,
            color: own.color,
            also: english?.("resumeNamed", { name }),
            first: i === 0,
            run: () => open(project, "resume"),
          });
      }
      if (ready && !missing)
        for (const account of usable) {
          if (account.id === own?.id) continue;
          const rest = quota(account.id);
          list.push({
            id: `as ${id} ${account.id}`,
            group: "projects",
            icon: SquareTerminal,
            title: t("openNamedAs", { name, account: account.name }),
            hint: rest === null ? t("onlyThisTime") : t("onlyThisTimeLeft", { percent: rest }),
            color: account.color,
            also: `${t("openNamedWith", { name, account: account.name })} ${english?.("openNamedAs", { name, account: account.name }) ?? ""}`,
            run: () =>
              run(async () => {
                await backend.openProject(id, account.id);
                notify({ text: t("projectOpenedAs", { name, account: account.name }) });
              }),
          });
        }
      if (!missing && !onSsh(path))
        for (const editor of editors)
          list.push({
            id: `edit ${id} ${editor.id}`,
            group: "projects",
            icon: CodeXml,
            title: t("openNamedIn", { name, editor: editor.label }),
            run: () => run(() => backend.openInEditor(id, editor.id)),
          });
      list.push({
        id: `project ${id}`,
        group: "goTo",
        icon: Folder,
        title: name,
        hint: t("projects"),
        also: path,
        run: () => go({ name: "projects", id }),
      });
      return list;
    });

    // What is done most comes first, for all projects.
    const kinds = ["open", "resume", "tell", "say", "as", "edit", "project"];
    const kind = ({ id }: Command) => kinds.indexOf(id.split(" ")[0]);
    projects.sort((a, b) => kind(a) - kind(b));

    const people = accounts.flatMap((account): Command[] => {
      const { id, name, color, paused } = account;
      const rest = quota(id);
      const hint = rest === null ? undefined : t("left", { percent: rest });
      const signedOut = account.problem?.code === "signed_out";
      const running = state.running.includes(id);
      const about = `${account.email ?? ""} ${account.note}`;
      return [
        ...(state.app && !paused && !signedOut
          ? [
              {
                id: `app ${id}`,
                group: "accounts" as const,
                icon: AppWindow,
                title: t(running ? "closeAppFor" : "openAppFor", { name }),
                hint,
                color,
                also: about,
                first: !running,
                run: () =>
                  run(async () => {
                    if (running) return backend.closeApp(id);
                    await backend.openApp(id);
                    notify({ text: t("appOpening", { name }) });
                  }),
              },
            ]
          : []),
        ...(ready && signedOut && !paused
          ? [
              {
                id: `sign in ${id}`,
                group: "accounts" as const,
                icon: LogIn,
                title: `${t("signInAgain")}: ${name}`,
                color,
                also: about,
                first: true,
                run: () => signIn(account),
              },
            ]
          : []),
        {
          id: `account ${id}`,
          group: "goTo",
          icon: Users,
          title: name,
          hint: t("accounts"),
          color,
          also: about,
          run: () => go({ name: "account", id }),
        },
      ];
    });

    const action = (key: Key, icon: LucideIcon, run: () => unknown, more = ""): Command => ({
      id: `do ${key}`,
      group: "actions",
      icon,
      title: t(key),
      also: `${also(key)} ${more}`,
      run,
    });
    const actions: Command[] = [
      ...(ready && accounts.length > 0 && state.refreshing.length === 0
        ? [{ ...action("refreshAll", RefreshCw, () => run(backend.refreshAll)), first: true }]
        : []),
      ...(ready ? [action("addAccount", UserPlus, () => signIn(null))] : []),
      action("addProject", FolderPlus, shell.addProject),
      action("addSsh", Server, shell.addSshProject),
      ...(accounts.length > 0
        ? [
            action(settings.hidePrivate ? "showPrivate" : "hidePrivate", Eye, () =>
              save({ hidePrivate: !settings.hidePrivate }),
            ),
            action(settings.miniWindow ? "hideMini" : "showMini", PictureInPicture2, () =>
              save({ miniWindow: !settings.miniWindow }),
            ),
          ]
        : []),
      ...(
        [
          ["system", "themeSystem"],
          ["light", "themeLight"],
          ["dark", "themeDark"],
        ] as const
      )
        .filter(([theme]) => theme !== settings.theme)
        .map(([theme, key]) => ({
          ...action(key, SunMoon, () => save({ theme })),
          title: `${t("theme")}: ${t(key)}`,
          also: `${also("theme")} ${also(key)}`,
        })),
    ];

    const page = (key: Key, icon: LucideIcon, name: "home" | "tasks" | "accounts" | "projects" | "talks" | "usage" | "settings"): Command => ({
      id: `page ${name}`,
      group: "goTo",
      icon,
      title: t(key),
      also: also(key),
      first: true,
      run: () => go({ name }),
    });
    const places: Command[] = [
      page("home", LayoutDashboard, "home"),
      page("tasks", ListChecks, "tasks"),
      page("accounts", Users, "accounts"),
      page("projects", Folder, "projects"),
      page("conversations", MessageSquareText, "talks"),
      page("usage", ChartColumn, "usage"),
      page("settings", Settings, "settings"),
      ...SETTINGS.map(
        ([key, section]): Command => ({
          id: `setting ${key}`,
          group: "goTo",
          icon: Settings,
          title: t(key),
          hint: t("settings"),
          also: also(key),
          run: () => go({ name: "settings", section }),
        }),
      ),
    ];
    return [...projects, ...people, ...actions, ...places];
  }, [shell, t, language, notify]);
}

/** Finds everything and does it: opens projects, goes to pages, goes on with conversations. */
export function Palette({ onClose }: { onClose: () => void }) {
  const { t, language } = useI18n();
  const shown = usePrivate();
  const notify = useContext(Notify);
  const { accounts, ready, run, go } = useShell();
  const commands = useCommands();
  const [text, setText] = useState("");
  const { found, problem, searching } = useConversations(text.trim());
  const wanted = text.trim();

  const groups = useMemo(() => {
    const rated = commands
      .map((command) => ({
        command,
        score: wanted ? score(wanted, command.title, command.also) : command.first ? 1 : 0,
      }))
      .filter(({ score }) => score > 0);
    // Stable, so equal ones stay in their order: the projects used last come first.
    rated.sort((a, b) => b.score - a.score);
    const order = Object.keys(NAMES);
    const best = (group: Group) => rated.find((r) => r.command.group === group)?.score ?? 0;
    const names = [...new Set(rated.map((r) => r.command.group))].sort(
      (a, b) => best(b) - best(a) || order.indexOf(a) - order.indexOf(b),
    );
    const groups = new Map<Group, Command[]>(names.map((name) => [name, []]));
    for (const { command } of rated) {
      const list = groups.get(command.group);
      if (list && list.length < MOST) list.push(command);
    }
    const talks = found.flatMap((item): Command[] => {
      const account = accounts.find((a) => a.id === item.accountId);
      if (!account) return [];
      const { folder } = item;
      // The terminal can only go on with its own, and needs the folder.
      const usable = ready && item.place === "terminal" && folder !== null && !account.paused;
      return [
        {
          id: `talk ${item.accountId} ${item.conversationId}`,
          group: "conversations",
          icon: MessageSquareText,
          title: shown(item.title) || t("untitled"),
          hint: `${account.name} · ${new Date(item.changed.replace(" ", "T")).toLocaleDateString(language)}`,
          color: account.color,
          run: () =>
            usable
              ? run(async () => {
                  // The page says why it can't go on, and what helps.
                  if (await backend.lostFolder(item.accountId, item.conversationId, folder))
                    return go({ name: "talks", id: item.conversationId });
                  await backend.resumeFound(item.accountId, item.conversationId, folder);
                  notify({ text: t("continued", { name: account.name }) });
                })
              : go({ name: "talks", id: item.conversationId }),
        },
      ];
    });
    if (wanted && talks.length > 0) groups.set("conversations", talks);
    return [...groups];
  }, [commands, wanted, found, accounts, ready, shown, t, language, run, go, notify]);

  const snippets = new Map(found.map((f) => [`talk ${f.accountId} ${f.conversationId}`, f]));
  const about = (command: Command) => {
    const item = snippets.get(command.id);
    if (!item?.snippet || item.snippet.join("") === item.title) return undefined;
    const [before, match, after] = item.snippet;
    return (
      <>
        {shown(before)}
        <mark>{match}</mark>
        {shown(after)}
      </>
    );
  };
  return (
    <CommandPalette
      label={t("palette")}
      placeholder={t("paletteHint")}
      text={text}
      onText={setText}
      onClose={onClose}
      groups={groups.map(([group, list]) => ({
        id: group,
        title: t(NAMES[group]),
        commands: list.map((command) => {
          const { icon: Icon, hint, color } = command;
          return {
            id: command.id,
            icon: <Icon />,
            title: command.title,
            about: about(command),
            hint: hint && (
              <>
                {color !== undefined && <i className="hue" style={{ background: `var(--ui-hue-${color})` }} />}
                {hint}
              </>
            ),
            run: () => {
              command.run();
            },
          };
        }),
      }))}
      status={
        problem ? (
          <ProblemNote problem={problem} />
        ) : searching ? (
          t("searchingTalks")
        ) : groups.length === 0 ? (
          isWhole(idIn(wanted)) ? t("noTalkWithId") : t("noResults", { text: wanted })
        ) : (
          t(wanted ? "searchedTalks" : "paletteKeys")
        )
      }
    />
  );
}

/** The conversations with the text in them. With an ID, the one that has it comes first. */
async function search(wanted: string): Promise<Found[]> {
  const id = idIn(wanted);
  const [talks, found] = await Promise.all([
    id === null ? [] : backend.listTalks(),
    backend.searchConversations(id ?? wanted, "palette"),
  ]);
  const own = talks
    .filter((talk) => id !== null && talk.id.startsWith(id))
    .map((talk) => ({ ...talk, conversationId: talk.id, snippet: null }));
  return [...own, ...found.filter((f) => !own.some((talk) => talk.id === f.conversationId))];
}

/** Conversations of all accounts with the text in them, shortly after typing. */
function useConversations(wanted: string) {
  const [result, setResult] = useState<{ text: string; list: Found[] }>({ text: "", list: [] });
  const [problem, setProblem] = useState<Problem | null>(null);
  // One letter is in everything, but one Chinese character can be a word.
  const enough = wanted.length > 1 || /[^\p{ASCII}]/u.test(wanted);
  useEffect(() => {
    setProblem(null);
    if (!enough) return;
    let current = true;
    const timer = setTimeout(() => {
      search(wanted).then(
        (list) => current && setResult({ text: wanted, list: list.slice(0, 20) }),
        (error) => current && setProblem(toProblem(error)),
      );
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [wanted, enough]);
  const fits = enough && result.text === wanted;
  return { found: fits ? result.list : [], problem, searching: enough && !fits && !problem };
}
