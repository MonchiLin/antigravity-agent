import {
  Button,
  Cell,
  Details,
  Dialog,
  Empty,
  Group,
  IconSelect,
  Letter,
  Line,
  List,
  Menu,
  type MenuItem,
  Note,
  Page,
  SearchField,
  Select,
} from "@antigravity-agent/ui";
import { save as pickTarget } from "@tauri-apps/plugin-dialog";
import {
  AppWindow,
  Archive,
  ArchiveRestore,
  CalendarDays,
  ChevronRight,
  Copy,
  Code,
  Download,
  FileText,
  FolderOpen,
  Folder,
  ListChecks,
  LoaderCircle,
  MessageSquareText,
  Pin,
  PinOff,
  Play,
  Search,
  SquareTerminal,
  Tag,
  Trash2,
  Users,
} from "lucide-react";
import { createContext, Fragment, type ReactNode, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  backend,
  type Block,
  type Found,
  type Lost,
  type Problem,
  type Talk,
  type TalkTokens,
  type Tool,
  type TalkContent,
  toProblem,
} from "../backend";
import { Diff } from "../components/Diff";
import { FindBar } from "../components/FindBar";
import { ContextParts, ContextRing } from "../components/Context";
import { CopyButton, Markdown } from "../components/Markdown";
import { allTags, TagField } from "../components/Tags";
import { Named, Notify, ProblemNote } from "../components/ui";
import { add, all, dayOf, formats, later, missingReasons, none } from "../format";
import { ShowAll, useFilters } from "../filters";
import { ago, daysTo, type Language, type Translate, useI18n } from "../i18n";
import { summarizeQuotes, usePrices } from "../prices";
import { usePrivate } from "../privacy";
import { useShell } from "../shell";
import { shortcut } from "../shortcuts";
import { changedAt, folderName, idIn, isWhole, placeOf, plainPath, projectOf, useTalks } from "../talks";

/** More are added when the end of the list comes into sight. */
const STEP = 60;
/** The end of a conversation matters most; the rest is one click away. */
const LAST = 60;

const key = (talk: Talk) => `${talk.accountId} ${talk.place} ${talk.id}`;

/** What the list calls the time a conversation was used. */
function span(t: Translate, language: Language, time: number, now: number): string {
  const days = -daysTo(time, now);
  if (days <= 1) {
    const text = new Intl.RelativeTimeFormat(language, { numeric: "auto" }).format(-Math.max(0, days), "day");
    return text[0].toUpperCase() + text.slice(1);
  }
  if (days < 7) return t("lastDays", { n: 7 });
  return new Date(time).toLocaleDateString(language, { year: "numeric", month: "long" });
}

/** Whether a time is in the chosen last days, or before all of them. */
function inTime(when: string, time: number, today: number) {
  if (!when) return true;
  const days = when === "older" ? 30 : Number(when);
  const start = later(today, 1 - days);
  return when === "older" ? time < start : time >= start;
}

const NONE = { text: "", account: "", folder: "", place: "", when: "", tag: "" };

/** The conversations of all accounts, and one of them next to the list. */
export function Talks({ id, account: from, folder: inside }: { id?: string; account?: string; folder?: string }) {
  const { t, language } = useI18n();
  const { accounts, state, now, go, run } = useShell();
  const notify = useContext(Notify);
  // Stays, so closing a conversation keeps the filters.
  const page = { account: from, folder: inside };
  const { talks, problem, look } = useTalks();
  const linked = id !== undefined || from !== undefined || inside !== undefined;
  const [filters, choose] = useFilters(
    "talks",
    NONE,
    linked ? { account: from ?? "", folder: inside === undefined ? "" : plainPath(inside) } : undefined,
  );
  const { text, when, tag } = filters;
  const [most, setMost] = useState(STEP);
  const wanted = text.trim();
  const wantedId = idIn(wanted);
  // It can also be in a message.
  const { found, problem: broken } = useFound(wantedId ?? wanted);

  const folders = useMemo(() => {
    const names = new Map<string, string>();
    for (const talk of talks ?? [])
      if (talk.folder !== null && !names.has(placeOf(state.projects, talk.folder)))
        names.set(
          placeOf(state.projects, talk.folder),
          projectOf(state.projects, talk.folder)?.name ?? folderName(talk.folder),
        );
    return [...names].sort((a, b) => a[1].localeCompare(b[1], language));
  }, [talks, state.projects, language]);

  const today = dayOf(now);
  // One that went on since is listed again, and so is one that was archived while it is at work.
  const away = useMemo(() => {
    const times = new Map(state.away.map(({ id, changed }) => [id, changed]));
    const isAway = (talk: Talk) =>
      (talk.archived && talk.state === "idle") || times.get(talk.id) === talk.changed;
    return new Set((talks ?? []).filter(isAway).map((talk) => talk.id));
  }, [talks, state.away]);
  // Only those of conversations that are still there.
  const tags = useMemo(
    () => allTags((talks ?? []).map(({ id }) => ({ tags: state.talkTags[id] ?? [] }))),
    [talks, state.talkTags],
  );
  // What was chosen may be gone by now, such as the last conversation with a tag.
  const tagged = tags.includes(tag) ? tag : "";
  const account = accounts.some((a) => a.id === filters.account) ? filters.account : "";
  const known = filters.folder === "none" || folders.some(([id]) => id === filters.folder);
  const folder = !talks || known ? filters.folder : "";
  const mixed = new Set((talks ?? []).map((talk) => talk.place)).size > 1;
  const place = mixed || away.size > 0 ? filters.place : "";
  const list = useMemo(
    () =>
      (talks ?? []).filter(
        (talk) =>
          accounts.some((a) => a.id === talk.accountId) &&
          // Whoever has the ID of one doesn't know where it is.
          ((wantedId !== null && talk.id.startsWith(wantedId)) ||
            // Searching finds them, too, and so does a link from another page.
            ((place === "away" ? away.has(talk.id) : !away.has(talk.id) || !!wanted || talk.id === id) &&
              (!account || talk.accountId === account) &&
              (!place || place === "away" || talk.place === place) &&
              inTime(when, changedAt(talk), today) &&
              (!tagged || state.talkTags[talk.id]?.includes(tagged)) &&
              (!folder ||
                (folder === "none"
                  ? talk.folder === null
                  : talk.folder !== null && placeOf(state.projects, talk.folder) === folder)) &&
              (!wanted || found?.has(talk.id)))),
      ),
    [talks, accounts, state.projects, account, place, when, today, folder, wanted, wantedId, found, away, id, tagged, state.talkTags],
  );
  const chosen = list.find((talk) => talk.id === id);
  const pins = state.pinnedTalks;
  const pinned = pins.flatMap((pin) => list.find((talk) => talk.id === pin) ?? []);
  const rest = list.filter((talk) => !pins.includes(talk.id));
  const visible = rest.slice(0, Math.max(most, rest.findIndex((talk) => talk === chosen) + 1));

  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const target = end.current;
    if (!target) return;
    const watch = new IntersectionObserver(
      ([entry]) => entry.isIntersecting && setMost((n) => n + STEP),
      { root: target.closest("[data-scroll]"), rootMargin: "300px" },
    );
    watch.observe(target);
    return () => watch.disconnect();
  });
  // It may have been opened from another page.
  const ready = !!talks;
  // biome-ignore lint: only when another one was chosen
  useEffect(() => {
    document.querySelector("main .ui-line[data-chosen]")?.scrollIntoView({ block: "nearest" });
  }, [id, ready]);

  const groups: { title: string; talks: Talk[] }[] = pinned.length > 0 ? [{ title: t("pinned"), talks: pinned }] : [];
  for (const talk of visible) {
    const title = span(t, language, changedAt(talk), now);
    if (groups.at(-1)?.title !== title) groups.push({ title, talks: [] });
    groups.at(-1)?.talks.push(talk);
  }
  return (
    <Page
      reading
      title={t("conversations")}
      details={
        chosen && (
          <Reading key={key(chosen)} talk={chosen} onChanged={look} onClose={() => go({ ...page, name: "talks", id: undefined })} />
        )
      }
    >
      {talks && talks.length > 0 && (
        <div className="filters">
          <SearchField
            label={t("searchTalks")}
            title={`${t("searchTalks")} (${shortcut("Mod+F")})`}
            clear={t("clearSearch")}
            value={text}
            onChange={(text) => choose({ text })}
          />
          {accounts.length > 1 && (
            <Filter
              small={!!chosen}
              icon={<Users />}
              label={t("account")}
              value={account}
              options={[{ id: "", label: t("allAccounts") }, ...accounts.map(({ id, name }) => ({ id, label: name }))]}
              onChange={(account) => choose({ account })}
            />
          )}
          {folders.length > 0 && (
            <Filter
              small={!!chosen}
              icon={<Folder />}
              label={t("project")}
              value={folder}
              options={[
                { id: "", label: t("allProjects") },
                ...folders.map(([id, label]) => ({ id, label })),
                ...(talks.some((talk) => talk.folder === null) ? [{ id: "none", label: t("noFolder") }] : []),
              ]}
              onChange={(folder) => choose({ folder })}
            />
          )}
          {(mixed || away.size > 0) && (
            <Filter
              small={!!chosen}
              icon={<AppWindow />}
              label={t("place")}
              value={place}
              options={[
                { id: "", label: t("allPlaces") },
                { id: "terminal", label: t("terminal") },
                { id: "app", label: t("desktopApp") },
                ...(away.size > 0 || place === "away" ? [{ id: "away", label: t("awayTalks", { n: away.size }) }] : []),
              ]}
              onChange={(place) => choose({ place })}
            />
          )}
          {tags.length > 0 && (
            <Filter
              small={!!chosen}
              icon={<Tag />}
              label={t("tags")}
              value={tagged}
              options={[{ id: "", label: t("allTags") }, ...tags.map((one) => ({ id: one, label: one }))]}
              onChange={(tag) => choose({ tag })}
            />
          )}
          <Filter
            small={!!chosen}
            icon={<CalendarDays />}
            label={t("lastUsed")}
            value={when}
            options={[
              { id: "", label: t("anyTime") },
              { id: "1", label: t("todayShort") },
              { id: "7", label: t("lastDays", { n: 7 }) },
              { id: "30", label: t("lastDays", { n: 30 }) },
              { id: "older", label: t("olderDays", { n: 30 }) },
            ]}
            onChange={(when) => choose({ when })}
          />
          {(wanted || account || folder || place || tagged || when) && (
            <ShowAll small={!!chosen} onClick={() => choose(NONE)} />
          )}
        </div>
      )}
      {broken && <ProblemNote problem={broken} />}
      {!talks ? (
        problem ? (
          <ProblemNote problem={problem} />
        ) : (
          <p className="page-note">{t("loading")}</p>
        )
      ) : talks.length === 0 ? (
        <Empty title={t("noConversations")}>{t("talksNone")}</Empty>
      ) : list.length === 0 ? (
        <div role="status">
          <Empty
            title={
              wanted && !found
                ? t("searchingTalks")
                : isWhole(wantedId)
                  ? t("noTalkWithId")
                  : wanted
                    ? t("noResults", { text: wanted })
                    : t("talksFiltered")
            }
          />
        </div>
      ) : (
        <div aria-busy={!!wanted && !found}>
          {groups.map(({ title, talks }) => (
            <Group key={title} title={title}>
              <List
                tall
                label={title}
                columns={[
                  { id: "title", width: "minmax(0, 2.2fr)" },
                  { id: "account", width: "minmax(0, 1fr)", from: 600 },
                  { id: "context", width: "52px", from: 440 },
                  { id: "at", width: "84px", end: true, from: 440 },
                ]}
              >
                {talks.map((talk) => (
                  <TalkLine
                    key={key(talk)}
                    talk={talk}
                    snippet={wanted ? found?.get(talk.id)?.snippet : null}
                    away={away.has(talk.id)}
                    chosen={talk === chosen}
                    onOpen={() => go({ ...page, name: "talks", id: talk === chosen ? undefined : talk.id })}
                  />
                ))}
              </List>
            </Group>
          ))}
          {place !== "away" && !wanted && when === "older" && rest.some((talk) => talk.state === "idle") && (
            <Button
              small
              icon={<Archive />}
              onClick={() => {
                const old = rest.filter((talk) => talk.state === "idle").map(({ id, changed }) => ({ id, changed }));
                run(async () => {
                  await backend.putAway(old, true);
                  notify({
                    text: t("putAwayDone", { n: old.length }),
                    undo: () => run(() => backend.putAway(old, false)),
                  });
                });
              }}
            >
              {t("putAwayAll", { n: rest.filter((talk) => talk.state === "idle").length })}
            </Button>
          )}
          {visible.length < rest.length && <div ref={end} className="page-end" />}
        </div>
      )}
    </Page>
  );
}

/** Only an icon while a conversation is open, because the list is narrow then. */
function Filter({ small, icon, label, value, options, onChange }: {
  small: boolean;
  icon: ReactNode;
  label: string;
  value: string;
  options: { id: string; label: string }[];
  onChange: (value: string) => void;
}) {
  if (small) return <IconSelect label={label} icon={icon} value={value} options={options} onChange={onChange} />;
  return (
    <Select hideLabel label={label} value={value} onChange={(event) => onChange(event.target.value)}>
      {options.map((option) => (
        <option key={option.id} value={option.id}>
          {option.label}
        </option>
      ))}
    </Select>
  );
}

function TalkLine({ talk, snippet, away, chosen, onOpen }: {
  talk: Talk;
  /** Only here because it was searched for or chosen in the filter. */
  away: boolean;
  /** Where the text was found. */
  snippet: Found["snippet"] | undefined;
  chosen: boolean;
  onOpen: () => void;
}) {
  const { t, language } = useI18n();
  const shown = usePrivate();
  const { accounts, state, now } = useShell();
  const owner = accounts.find((a) => a.id === talk.accountId);
  const title = shown(talk.title) || t("untitled");
  const place = talk.folder === null ? null : (projectOf(state.projects, talk.folder)?.name ?? folderName(talk.folder));
  const Icon = talk.state === "waiting" ? ListChecks : talk.state === "working" ? LoaderCircle : talk.place === "app" ? AppWindow : MessageSquareText;
  const when = ago(language, changedAt(talk) / 1000, now);
  return (
    <Line name={title} chosen={chosen} open={onOpen}>
      <Cell>
        <Icon
          className={talk.state === "waiting" ? "need-icon" : talk.state === "working" ? "work-icon" : "line-icon"}
          aria-label={t(talk.state === "waiting" ? "talkWaiting" : talk.state === "working" ? "talkWorking" : talk.place === "app" ? "desktopApp" : "terminal")}
        />
        <span className="two-rows">
          <span>
            <strong title={title}>{title}</strong>
            {away && (
              <small className="tag-small" title={talk.archived ? t("archivedHint") : undefined}>
                {t(talk.archived ? "archivedTalk" : "awayTalk")}
              </small>
            )}
            {(state.talkTags[talk.id] ?? []).slice(0, 2).map((one) => (
              <small key={one} className="tag-small project-tag">
                {one}
              </small>
            ))}
          </span>
          <span>
            {snippet ? (
              <small>
                {shown(snippet[0])}
                <mark>{snippet[1]}</mark>
                {shown(snippet[2])}
              </small>
            ) : (
              <>
                {/* What the other columns say, while there is no room for them. */}
                <small className="talk-more" title={[owner?.name, when].filter(Boolean).join(" · ")}>
                  {owner && <span>{owner.name}</span>}
                  <b>{owner ? ` · ${when}` : when}</b>
                </small>
                {place && <small title={shown(talk.folder ?? "")}>{place}</small>}
              </>
            )}
          </span>
        </span>
      </Cell>
      <Cell from={600}>
        {owner && (
          <>
            <Letter name={owner.name} hue={owner.color} />
            <span title={owner.name}>{owner.name}</span>
          </>
        )}
      </Cell>
      <Cell from={440}>
        <ContextRing context={talk.context} />
      </Cell>
      <Cell soft end from={440}>
        {talk.state === "idle" ? (
          when
        ) : (
          <span className={talk.state === "waiting" ? "soon" : "at-work"}>
            {t(talk.state === "waiting" ? "talkWaiting" : "talkWorking")}
          </span>
        )}
      </Cell>
    </Line>
  );
}

/** Which branch a copy gets when it is made again. */
const AGAIN = { old: "copyAgainOld", beside: "copyAgainBeside", new: "copyAgainNew" } as const;

/** One conversation, from its end. */
function Reading({ talk, onChanged, onClose }: { talk: Talk; onChanged: () => void; onClose: () => void }) {
  const { t, language } = useI18n();
  const shown = usePrivate();
  const notify = useContext(Notify);
  const { accounts, state, now, ready, go, run, copy } = useShell();
  const [content, setContent] = useState<TalkContent | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [asking, setAsking] = useState(false);
  const [importing, setImporting] = useState(false);
  const [busy, setBusy] = useState(false);
  /** Its folder is gone. */
  const [lost, setLost] = useState<Lost | null>(null);
  const looks = useRef(0);
  /** Files that couldn't be brought to the copy that was made again. */
  const [missed, setMissed] = useState<string[]>([]);
  const [whole, setWhole] = useState(false);
  const [finding, setFinding] = useState(false);
  const prices = usePrices();
  const text = useRef<HTMLDivElement>(null);
  const search = () => {
    // The earlier part is searched, too.
    setWhole(true);
    setFinding(true);
  };
  useEffect(() => {
    const keys = (event: globalThis.KeyboardEvent) => {
      const wanted = (event.ctrlKey || event.metaKey) && event.shiftKey && event.code === "KeyF";
      if (!wanted || document.querySelector("dialog[open]")) return;
      event.preventDefault();
      setWhole(true);
      setFinding(true);
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, []);
  const pane = useRef<HTMLElement>(null);
  const account = accounts.find((a) => a.id === talk.accountId);
  const project = projectOf(state.projects, talk.folder);

  // Again whenever something was added to it.
  // biome-ignore lint: the talk itself is a new object after each look
  useEffect(() => {
    let current = true;
    backend.readTalk(talk).then(
      (content) => {
        if (!current) return;
        setProblem(null);
        setContent(content);
      },
      (error) => current && setProblem(toProblem(error)),
    );
    return () => {
      current = false;
    };
  }, [talk.accountId, talk.place, talk.id, talk.changed]);

  useEffect(() => {
    if (talk.place !== "terminal" || talk.folder === null) return;
    const { accountId, id, folder } = talk;
    const look = () => {
      const mine = ++looks.current;
      backend.lostFolder(accountId, id, folder).then((lost) => mine === looks.current && setLost(lost), () => {});
    };
    look();
    // It may have been put back in the meantime.
    window.addEventListener("focus", look);
    return () => {
      looks.current++;
      window.removeEventListener("focus", look);
    };
  }, [talk]);

  const written = useMemo(() => writtenIn(content?.blocks ?? []), [content]);

  if (!account) return null;
  const { short, exact, money } = formats(language, state.settings.yuan ? prices.yuan : null);
  const { sum, summary } = worthOf(content?.tokens ?? []);
  const talkMissing = missingReasons(summary, t);
  const idle = talk.state === "idle";
  const terminal = talk.place === "terminal";
  const act = async (action: () => Promise<unknown>) => {
    setBusy(true);
    await run(action);
    setBusy(false);
  };
  const goOn = async () => {
    await backend.resumeFound(talk.accountId, talk.id, talk.folder ?? "");
    notify({ text: t("continued", { name: account.name }) });
    onChanged();
  };
  const usable = ready && idle && !account.paused && talk.folder !== null;
  const makeAgain = () =>
    act(async () => {
      const { missed } = await backend.makeCopyAgain(talk.accountId, talk.id, talk.folder ?? "");
      // An answer from before doesn't count any more.
      looks.current++;
      setLost(null);
      setMissed(missed);
      // The user may want to copy them first.
      if (missed.length === 0) await goOn();
    });
  const openApp = () =>
    act(async () => {
      await backend.openApp(account.id);
      notify({ text: t("appOpening", { name: account.name }) });
    });
  const remove = () =>
    act(async () => {
      await backend.deleteConversations(account.id, [talk.id]);
      notify({ text: t("conversationsDeleted", { n: 1 }) });
      onChanged();
    });
  const exportText = () =>
    run(async () => {
      const name = (talk.title || "conversation").split("\n")[0].replace(/[\\/:*?"<>|]+/g, " ").trim();
      const path = await pickTarget({
        defaultPath: `${name.slice(0, 60)}.md`,
        filters: [{ name: "Markdown", extensions: ["md"] }],
      });
      if (!path) return;
      await backend.exportTalk(talk, path);
      notify({ text: t("exported") });
    });

  const isPinned = state.pinnedTalks.includes(talk.id);
  const isAway = state.away.some((a) => a.id === talk.id && a.changed === talk.changed);
  const items: (MenuItem | false)[] = [
    !terminal && talk.folder !== null && {
      label: t("importTalk"),
      icon: <SquareTerminal />,
      disabled: !ready || !idle || account.paused,
      onSelect: () => setImporting(true),
    },
    !!project && {
      label: t("showProject"),
      icon: <Folder />,
      onSelect: () => go({ name: "projects", id: project.id }),
    },
    // One that was archived in Antigravity is away already, and only comes back from there.
    !talk.archived && {
      label: t(isAway ? "bringBack" : "putAway"),
      icon: isAway ? <ArchiveRestore /> : <Archive />,
      // Nobody loses sight of something that is still at work.
      disabled: !isAway && talk.state !== "idle",
      onSelect: () =>
        run(async () => {
          await backend.putAway([{ id: talk.id, changed: talk.changed }], !isAway);
          if (isAway) return;
          onClose();
          notify({
            text: t("putAwayDone", { n: 1 }),
            undo: () => run(() => backend.putAway([{ id: talk.id, changed: talk.changed }], false)),
          });
        }),
    },
    {
      label: t(isPinned ? "unpin" : "pin"),
      icon: isPinned ? <PinOff /> : <Pin />,
      onSelect: () => run(() => backend.pinTalk(talk.id, !isPinned)),
    },
    { label: `${t("findInTalk")} (${shortcut("Mod+Shift+F")})`, icon: <Search />, onSelect: search },
    { label: t("exportMarkdown"), icon: <Download />, onSelect: exportText },
    talk.folder !== null && {
      label: t("copyPath"),
      icon: <Copy />,
      onSelect: () => copy(talk.folder ?? "", t("pathCopied")),
    },
    { label: t("copyId"), icon: <Copy />, onSelect: () => copy(talk.id, t("idCopied")) },
    // Only agy can delete one completely, and only those of the terminal.
    terminal && {
      label: t("deleteThese"),
      icon: <Trash2 />,
      danger: true,
      disabled: !idle,
      onSelect: () => setAsking(true),
    },
  ];
  const blocks = content?.blocks ?? [];
  const hidden = whole ? 0 : Math.max(0, blocks.length - LAST);
  const title = shown(talk.title) || t("untitled");
  return (
    <Details
      ref={pane}
      title={title}
      lead={
        <span title={[shown(talk.folder ?? ""), talk.archived && t("archivedHint")].filter(Boolean).join("\n")}>
          {[
            account.name,
            talk.folder === null ? t("noFolder") : (project?.name ?? shown(talk.folder)),
            t(terminal ? "terminal" : "desktopApp"),
            ago(language, changedAt(talk) / 1000, now),
            talk.archived && t("archivedIn"),
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      }
      picture={<Letter name={account.name} hue={account.color} />}
      close={t("closeDetails")}
      onClose={onClose}
      actions={
        <>
          {terminal ? (
            <Button
              kind="main"
              icon={<Play />}
              title={idle ? undefined : t("error.conversation_open")}
              busy={busy && !lost}
              disabled={!usable || !!lost}
              onClick={() => act(goOn)}
            >
              <Named text="continueAs" name={account.name} />
            </Button>
          ) : (
            <Button
              kind="main"
              icon={<AppWindow />}
              title={t("continueInAppHint")}
              busy={busy}
              disabled={!state.app || account.paused}
              onClick={openApp}
            >
              <Named text="continueInApp" name={account.name} />
            </Button>
          )}
          <Menu label={t("actions")} area={pane} items={items} />
          <span className="talk-facts">
            {!idle && (
              <span className={talk.state === "waiting" ? "soon" : "at-work"}>
                {t(talk.state === "waiting" ? "talkWaiting" : "talkWorking")}
              </span>
            )}
            <ContextRing context={talk.context} long />
            {all(sum) > 0 && (
              <span
                title={[
                  t("tokenCount", { tokens: exact(all(sum)) }),
                  summary.hasSavings && summary.savings > 0 && `${t("cacheSavings")}: ${money(summary.savings)}`,
                  summary.dates.length > 0 && t("costEffectiveDates", { dates: summary.dates.join(", ") }),
                  ...talkMissing,
                  content?.forked && t("usedNoCopied"),
                ]
                  .filter(Boolean)
                  .join("\n")}
              >
                {t("tokenCount", { tokens: short(all(sum)) })}
                {summary.hasCost && ` · ${money(summary.value)}${summary.partly ? "*" : ""}`}
              </span>
            )}
          </span>
        </>
      }
    >
      {importing && talk.folder !== null && (
        <ImportDialog talk={talk} folder={talk.folder} onClose={() => setImporting(false)} />
      )}
      {finding && <FindBar area={text} version={content} onClose={() => setFinding(false)} />}
      <div className="reading" ref={text} data-finding={finding || undefined}>
        {lost && (
          <Note
            kind="care"
            title={t(lost.again ? "copyLost" : "folderLost")}
            action={
              lost.again && (
                <Button small busy={busy} disabled={!usable} onClick={makeAgain}>
                  {t("copyAgain")}
                </Button>
              )
            }
          >
            {lost.again
              ? t(AGAIN[lost.again.begins], { branch: shown(lost.again.branch) })
              : t("folderLostHint")}
          </Note>
        )}
        {missed.length > 0 && (
          <Note kind="care" close={t("close")} onClose={() => setMissed([])}>
            {t("copyMissed", { files: missed.slice(0, 5).map(shown).join(", "), n: missed.length })}
          </Note>
        )}
        {asking && (
          <Note
            title={t("deleteAsk", { n: 1 })}
            action={
              <Button small kind="danger" busy={busy} onClick={remove}>
                {t("deleteForGood")}
              </Button>
            }
            close={t("cancel")}
            onClose={() => setAsking(false)}
          >
            {title}
          </Note>
        )}
        {problem && !content && (
          <p className="details-note">
            {problem.code === "conversation_gone" ? t("talkNoRecord") : t("error.unknown", { detail: problem.detail ?? "" })}
          </p>
        )}
        {!content && !problem && <p className="details-note">{t("loading")}</p>}
        {content && content.files.length > 0 && (
          <details className="fold wrote">
            <summary>
              <ChevronRight />
              <span>{t("filesWritten", { n: content.files.length })}</span>
            </summary>
            <ul>
              {content.files.map(([path, times]) => (
                <Changed key={path} talk={talk} path={path} times={times} shown={shown} />
              ))}
            </ul>
          </details>
        )}
        <TagField
          value={state.talkTags[talk.id] ?? []}
          known={allTags(Object.values(state.talkTags).map((tags) => ({ tags })))}
          onChange={(tags) => run(() => backend.tagTalk(talk.id, tags))}
        />
        {content && <ContextParts context={talk.context} parts={content.parts} leftOut={content.leftOut} />}
        {hidden > 0 && (
          <Button small onClick={() => setWhole(true)}>
            {t("showEarlier", { n: hidden })}
          </Button>
        )}
        <Finding value={finding}>
          <ol className="said">
            {blocks.slice(hidden).map((block, i) => (
              <Fragment key={hidden + i}>
                <Said block={block} shown={shown} helpers={!!content?.helpers} />
                {written.has(hidden + i) && (
                  <Written files={written.get(hidden + i) ?? []} folder={talk.folder} shown={shown} />
                )}
              </Fragment>
            ))}
          </ol>
        </Finding>
        {content && blocks.length === 0 && <p className="details-note">{t("talkEmpty")}</p>}
      </div>
    </Details>
  );
}

/** Says how to bring a conversation of the desktop app into the terminal, which only agy
 * itself can do. */
function ImportDialog({ talk, folder, onClose }: { talk: Talk; folder: string; onClose: () => void }) {
  const { t } = useI18n();
  const shown = usePrivate();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const open = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await backend.openForImport(talk.accountId, folder);
    } catch (error) {
      setProblem(toProblem(error));
    }
    setBusy(false);
  };
  const title = shown(talk.title).split("\n")[0] || t("untitled");
  return (
    <Dialog
      title={t("importTalk")}
      close={t("close")}
      onClose={onClose}
      actions={
        <Button kind="main" icon={<SquareTerminal />} busy={busy} onClick={open}>
          {t("importOpen")}
        </Button>
      }
    >
      {problem && <ProblemNote problem={problem} />}
      <p>{t("importHint")}</p>
      <ol className="import-steps">
        <li>{t("importOpenStep")}</li>
        <li>{t("importList")}</li>
        <li>{t("importChoose", { title })}</li>
        <li>{t("importConfirm")}</li>
      </ol>
    </Dialog>
  );
}

/** A file the conversation changed. A click opens it, the menu has the other ways. */
function Changed({ talk, path, times, shown }: {
  talk: Talk;
  path: string;
  times: number;
  shown: (text: string) => string;
}) {
  const { t } = useI18n();
  const { editors, run } = useShell();
  const line = useRef<HTMLLIElement>(null);
  const open = (editor: string | null) => run(() => backend.openChangedFile(talk, path, editor));
  const [first] = editors;
  const name = shown(within(path, talk.folder));
  const how = first ? t("openInEditor", { name: first.label }) : t("showInFolder");
  return (
    <li ref={line}>
      <FileText />
      <button type="button" title={`${how}\n${shown(path)}`} aria-label={`${name}: ${how}`} onClick={() => open(first?.id ?? null)}>
        {name}
      </button>
      {times > 1 && <small>×{times}</small>}
      <Menu
        small
        label={t("fileActions", { name })}
        area={line}
        items={[
          ...editors.map(({ id, label }) => ({ label: t("openInEditor", { name: label }), icon: <Code />, onSelect: () => open(id) })),
          { label: t("showInFolder"), icon: <FolderOpen />, onSelect: () => open(null) },
        ]}
      />
    </li>
  );
}

/** The path from the folder of the conversation on. */
function within(path: string, folder: string | null) {
  if (folder === null) return path;
  const start = `${plainPath(folder)}/`;
  return plainPath(path).startsWith(start) ? path.replace(/^\\\\\?\\/, "").slice(start.length) : path;
}

/** All tokens together, and what they would have cost at the rates effective on usage date. */
function worthOf(tokens: TalkTokens[]) {
  const sum = none();
  for (const item of tokens) add(sum, item);
  return { sum, summary: summarizeQuotes(tokens.map((item) => item.quote)) };
}

type WrittenFile = { path: string; changes: Tool["changes"] };

/** The files agy wrote for each message of the user, by the last block that belongs to it. */
function writtenIn(blocks: Block[]) {
  const ends = new Map<number, WrittenFile[]>();
  let files = new Map<string, WrittenFile>();
  blocks.forEach((block, i) => {
    for (const { file, failed, stopped, changes } of block.kind === "tools" ? block.tools : []) {
      if (file === null || failed !== null || stopped) continue;
      const known = files.get(file);
      if (known) known.changes.push(...changes);
      else files.set(file, { path: file, changes: [...changes] });
    }
    if (blocks[i + 1] && blocks[i + 1].kind !== "user") return;
    if (files.size > 0) ends.set(i, [...files.values()]);
    files = new Map();
  });
  return ends;
}

/** What agy changed for one message of the user, file by file. */
function Written({ files, folder, shown }: {
  files: WrittenFile[];
  folder: string | null;
  shown: (text: string) => string;
}) {
  const { t } = useI18n();
  return (
    <li data-kind="tools" className="written">
      <span title={t("writtenHint")}>{t("writtenFor", { n: files.length })}</span>
      <ul>
        {files.map((file) => (
          <WrittenLines key={file.path} file={file} folder={folder} shown={shown} />
        ))}
      </ul>
    </li>
  );
}

function WrittenLines({ file: { path, changes }, folder, shown }: {
  file: WrittenFile;
  folder: string | null;
  shown: (text: string) => string;
}) {
  const [open, setOpen] = useState(false);
  const name = shown(within(path, folder));
  if (changes.length === 0) return <li title={shown(path)}>{name}</li>;
  return (
    <li>
      <details className="fold" onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary title={shown(path)}>
          <ChevronRight />
          <span>{name}</span>
          {changes.length > 1 && <small>×{changes.length}</small>}
        </summary>
        {open && <Diff changes={changes} shown={shown} />}
      </details>
    </li>
  );
}

/** What agy used for one message of the user. */
function UsedFor({ used, helpers }: { used: TalkTokens[]; helpers: boolean }) {
  const { t, language } = useI18n();
  const { state } = useShell();
  const prices = usePrices();
  const { sum, summary } = worthOf(used);
  if (all(sum) === 0) return null;
  const { short, exact, money } = formats(language, state.settings.yuan ? prices.yuan : null);
  const missing = missingReasons(summary, t);
  const details = [
    t("usedForThis"),
    `${t("tokensInput")}: ${exact(sum.input)}`,
    `${t("tokensCached")}: ${exact(sum.cached)}`,
    `${t("tokensOutput")}: ${exact(sum.output)}`,
    ...(summary.hasSavings && summary.savings > 0 ? [`${t("cacheSavings")}: ${money(summary.savings)}`] : []),
    ...used.map(({ model }) => model).filter(Boolean),
    ...missing,
    ...(helpers ? [t("usedNoHelpers")] : []),
  ];
  return (
    <small className="used-for" title={details.join("\n")}>
      {t("tokenCount", { tokens: short(all(sum)) })}
      {summary.hasCost && ` · ${money(summary.value)}${summary.partly ? "*" : ""}`}
    </small>
  );
}

function Said({ block, shown, helpers }: { block: Block; shown: (text: string) => string; helpers: boolean }) {
  const { t, language } = useI18n();
  const time = Date.parse(block.at);
  const at = Number.isNaN(time) ? undefined : new Date(time).toLocaleString(language);
  if (block.kind === "tools") {
    const { tools } = block;
    const failed = tools.filter((tool) => tool.failed !== null).length;
    return (
      <li data-kind="tools">
        <details className="fold">
          <summary title={at}>
            <ChevronRight />
            <span>
              {t("toolsUsed", { n: tools.length })}
              <small>{shown(tools[tools.length - 1].about || tools[tools.length - 1].name)}</small>
            </span>
            {failed > 0 && <b className="bad">{t("toolsFailed", { n: failed })}</b>}
          </summary>
          <ul>
            {tools.map((tool, i) => (
              <Step key={i} tool={tool} shown={shown} />
            ))}
          </ul>
        </details>
      </li>
    );
  }
  return (
    <li data-kind={block.kind} title={at}>
      {block.kind === "agent" ? (
        <Markdown text={shown(block.text)} />
      ) : (
        <p>{shown(block.text)}</p>
      )}
      <span className="copy-message">
        <CopyButton name={t("copyMessageText")} text={shown(block.text)} />
      </span>
      {block.kind === "user" && <UsedFor used={block.used} helpers={helpers} />}
    </li>
  );
}

/** While a text is looked for, everything is there, also what is folded. */
const Finding = createContext(false);

/** One use of a tool. What it changed and why it failed can be opened. */
function Step({ tool, shown }: { tool: Tool; shown: (text: string) => string }) {
  const { t } = useI18n();
  const [opened, setOpen] = useState(false);
  const open = opened || useContext(Finding);
  const { name, about, failed, stopped, changes } = tool;
  const line = (
    <>
      <span>{name}</span>
      <code title={shown(about)}>{shown(about)}</code>
      {failed !== null && <b className="bad">{t("stepFailed")}</b>}
      {stopped && <b>{t("stepStopped")}</b>}
    </>
  );
  if (!failed && changes.length === 0) return <li>{line}</li>;
  return (
    <li data-opens="">
      <details className="fold" onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary>
          <ChevronRight />
          {line}
        </summary>
        {open && failed && <pre className="step-why">{shown(failed)}</pre>}
        {open && changes.length > 0 && <Diff changes={changes} shown={shown} />}
      </details>
    </li>
  );
}

/** Which conversations have the text in them, shortly after typing. */
function useFound(wanted: string) {
  const [result, setResult] = useState<{ text: string; list: Map<string, Found> } | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  useEffect(() => {
    setProblem(null);
    if (!wanted) return;
    let current = true;
    const timer = setTimeout(() => {
      backend.searchConversations(wanted, "page").then(
        (list) =>
          current &&
          setResult({ text: wanted, list: new Map(list.map((f) => [f.conversationId, f])) }),
        (error) => current && setProblem(toProblem(error)),
      );
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [wanted]);
  return { found: result?.text === wanted ? result.list : null, problem };
}
