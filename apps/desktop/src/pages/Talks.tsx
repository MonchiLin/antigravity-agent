import { save as pickTarget } from "@tauri-apps/plugin-dialog";
import {
  AppWindow,
  ChevronRight,
  Copy,
  Download,
  FileText,
  Folder,
  Play,
  Trash2,
} from "lucide-react";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  backend,
  type Block,
  type Found,
  type Problem,
  type Talk,
  type TalkContent,
  toProblem,
} from "../backend";
import { Who } from "../components/account";
import { ContextRing } from "../components/Context";
import { Markdown } from "../components/Markdown";
import { type MenuItem, Menu, Notify, Page, ProblemNote, SearchField } from "../components/ui";
import { add, all, dayOf, formats, none } from "../format";
import { ago, type Language, type Translate, useI18n } from "../i18n";
import { cost } from "../prices";
import { usePrivate } from "../privacy";
import { useShell } from "../shell";
import { changedAt, folderName, plainPath, projectOf, useTalks } from "../talks";

const DAY = 86_400_000;
/** More are added when the end of the list comes into sight. */
const STEP = 60;
/** The end of a conversation matters most; the rest is one click away. */
const LAST = 60;

const key = (talk: Talk) => `${talk.accountId} ${talk.place} ${talk.id}`;

/** What the list calls the time a conversation was used. */
function span(t: Translate, language: Language, time: number, now: number): string {
  const days = Math.round((dayOf(now) - dayOf(time)) / DAY);
  if (days <= 1) {
    const text = new Intl.RelativeTimeFormat(language, { numeric: "auto" }).format(-Math.max(0, days), "day");
    return text[0].toUpperCase() + text.slice(1);
  }
  if (days < 7) return t("lastDays", { n: 7 });
  return new Date(time).toLocaleDateString(language, { year: "numeric", month: "long" });
}

/** The conversations of all accounts, and one of them next to the list. */
export function Talks({ id, account: from, folder: inside }: { id?: string; account?: string; folder?: string }) {
  const { t, language } = useI18n();
  const shown = usePrivate();
  const { accounts, state, now, go } = useShell();
  const { talks, problem, look } = useTalks();
  const [text, setText] = useState("");
  const [account, setAccount] = useState(from ?? "");
  const [folder, setFolder] = useState(inside === undefined ? "" : plainPath(inside));
  const [place, setPlace] = useState("");
  const [most, setMost] = useState(STEP);
  const wanted = text.trim();
  const { found, problem: broken } = useFound(wanted);

  const folders = useMemo(() => {
    const names = new Map<string, string>();
    for (const talk of talks ?? [])
      if (talk.folder !== null && !names.has(plainPath(talk.folder)))
        names.set(
          plainPath(talk.folder),
          projectOf(state.projects, talk.folder)?.name ?? folderName(talk.folder),
        );
    return [...names].sort((a, b) => a[1].localeCompare(b[1], language));
  }, [talks, state.projects, language]);

  const list = useMemo(
    () =>
      (talks ?? []).filter(
        (talk) =>
          accounts.some((a) => a.id === talk.accountId) &&
          (!account || talk.accountId === account) &&
          (!place || talk.place === place) &&
          (!folder ||
            (folder === "none" ? talk.folder === null : talk.folder !== null && plainPath(talk.folder) === folder)) &&
          (!wanted || found?.has(talk.id)),
      ),
    [talks, accounts, account, place, folder, wanted, found],
  );
  const chosen = list.find((talk) => talk.id === id) ?? list[0];
  const visible = list.slice(0, Math.max(most, list.findIndex((talk) => talk === chosen) + 1));

  const end = useRef<HTMLLIElement>(null);
  useEffect(() => {
    const target = end.current;
    if (!target) return;
    const watch = new IntersectionObserver(
      ([entry]) => entry.isIntersecting && setMost((n) => n + STEP),
      { root: target.parentElement, rootMargin: "300px" },
    );
    watch.observe(target);
    return () => watch.disconnect();
  });

  const mixed = new Set((talks ?? []).map((talk) => talk.place)).size > 1;
  let before = "";
  return (
    <Page
      whole
      title={t("conversations")}
      actions={
        talks &&
        talks.length > 0 && (
          <>
            <SearchField label={t("searchTalks")} value={text} onChange={setText} />
            {accounts.length > 1 && (
              <select
                aria-label={t("account")}
                value={account}
                onChange={(event) => setAccount(event.target.value)}
              >
                <option value="">{t("allAccounts")}</option>
                {accounts.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            )}
            {folders.length > 0 && (
              <select
                aria-label={t("project")}
                value={folder}
                onChange={(event) => setFolder(event.target.value)}
              >
                <option value="">{t("allProjects")}</option>
                {folders.map(([path, name]) => (
                  <option key={path} value={path}>
                    {name}
                  </option>
                ))}
                {talks.some((talk) => talk.folder === null) && (
                  <option value="none">{t("noFolder")}</option>
                )}
              </select>
            )}
            {mixed && (
              <select
                aria-label={t("place")}
                value={place}
                onChange={(event) => setPlace(event.target.value)}
              >
                <option value="">{t("allPlaces")}</option>
                <option value="terminal">{t("terminal")}</option>
                <option value="app">{t("desktopApp")}</option>
              </select>
            )}
          </>
        )
      }
    >
      {!talks || talks.length === 0 ? (
        <div className="pane">
          {problem ? (
            <ProblemNote problem={problem} />
          ) : !talks ? (
            <p className="muted">{t("loading")}</p>
          ) : (
            <div className="empty">
              <h2>{t("noConversations")}</h2>
              <p>{t("talksNone")}</p>
            </div>
          )}
        </div>
      ) : (
        <div className="split">
          <ul className="index" aria-label={t("conversations")} aria-busy={!!wanted && !found}>
            {broken && (
              <li>
                <ProblemNote problem={broken} />
              </li>
            )}
            {list.length === 0 && (
              <li className="empty" role="status">
                <p>
                  {wanted && !found
                    ? t("searchingTalks")
                    : wanted
                      ? t("noResults", { text: wanted })
                      : t("talksFiltered")}
                </p>
              </li>
            )}
            {visible.map((talk) => {
              const time = changedAt(talk);
              const group = span(t, language, time, now);
              const heading = group !== before && group;
              before = group;
              const owner = accounts.find((a) => a.id === talk.accountId);
              const snippet = wanted ? found?.get(talk.id)?.snippet : null;
              return (
                <li key={key(talk)} className="talk">
                  {heading && <h3>{heading}</h3>}
                  <button
                    aria-current={talk === chosen ? "true" : undefined}
                    onClick={() => go({ name: "talks", id: talk.id })}
                  >
                    <span className="entry-name">
                      <span>{shown(talk.title) || t("untitled")}</span>
                      <ContextRing context={talk.context} />
                    </span>
                    {snippet && (
                      <small className="snippet">
                        {shown(snippet[0])}
                        <mark>{snippet[1]}</mark>
                        {shown(snippet[2])}
                      </small>
                    )}
                    <span className="entry-more" data-color={owner?.color}>
                      <i className="dot" />
                      <span>
                        {owner?.name}
                        {talk.folder !== null &&
                          ` · ${projectOf(state.projects, talk.folder)?.name ?? folderName(talk.folder)}`}
                      </span>
                      {talk.state === "idle" ? (
                        <time>{ago(language, time / 1000, now)}</time>
                      ) : (
                        <TalkState talk={talk} />
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
            {visible.length < list.length && <li ref={end} className="end" />}
          </ul>
          {chosen && <Detail key={key(chosen)} talk={chosen} onChanged={look} />}
        </div>
      )}
    </Page>
  );
}

/** Whether agy is at work in it, or asks something. */
export function TalkState({ talk }: { talk: Talk }) {
  const { t } = useI18n();
  if (talk.state === "idle") return null;
  return (
    <span className="alive" data-waits={talk.state === "waiting" || undefined}>
      {t(talk.state === "waiting" ? "talkWaiting" : "talkWorking")}
    </span>
  );
}

function Detail({ talk, onChanged }: { talk: Talk; onChanged: () => void }) {
  const { t, language } = useI18n();
  const shown = usePrivate();
  const notify = useContext(Notify);
  const { accounts, state, now, ready, go, run, copy } = useShell();
  const [content, setContent] = useState<TalkContent | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [whole, setWhole] = useState(false);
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

  if (!account) return null;
  const { short, exact, money } = formats(language);
  const sum = none();
  let spent = 0;
  let known = true;
  for (const item of content?.tokens ?? []) {
    add(sum, item);
    const part = cost(item.model, item);
    if (part === null) known = false;
    else spent += part;
  }
  const idle = talk.state === "idle";
  const terminal = talk.place === "terminal";
  const act = async (action: () => Promise<unknown>) => {
    setBusy(true);
    await run(action);
    setBusy(false);
  };
  const goOn = () =>
    act(async () => {
      await backend.resumeFound(talk.accountId, talk.id, talk.folder ?? "");
      notify({ text: t("continued", { name: account.name }) });
      onChanged();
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

  const items: (MenuItem | false)[] = [
    !!project && {
      label: t("showProject"),
      icon: <Folder />,
      onSelect: () => go({ name: "projects", id: project.id }),
    },
    { label: t("exportMarkdown"), icon: <Download />, onSelect: exportText },
    talk.folder !== null && {
      label: t("copyPath"),
      icon: <Copy />,
      onSelect: () => copy(talk.folder ?? "", t("pathCopied")),
    },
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
  return (
    <section ref={pane} className="pane reading" aria-labelledby="talk-title">
      <header>
        <h2 id="talk-title">{shown(talk.title) || t("untitled")}</h2>
        <p className="path">
          <Who account={account} />
          <span title={shown(talk.folder ?? "")}>
            {talk.folder === null ? t("noFolder") : (project?.name ?? shown(talk.folder))}
          </span>
          <span>{t(terminal ? "terminal" : "desktopApp")}</span>
          <time>{ago(language, changedAt(talk) / 1000, now)}</time>
          <TalkState talk={talk} />
        </p>
        <div className="actions">
          {terminal ? (
            <button
              className="button primary"
              title={idle ? undefined : t("error.conversation_open")}
              disabled={!ready || busy || !idle || account.paused || talk.folder === null}
              onClick={goOn}
            >
              <Play />
              {t("continueAs", { name: account.name })}
            </button>
          ) : (
            <button
              className="button primary"
              title={t("continueInAppHint")}
              disabled={busy || !state.app || account.paused}
              onClick={openApp}
            >
              <AppWindow />
              {t("continueInApp", { name: account.name })}
            </button>
          )}
          <Menu label={t("actions")} area={pane} items={items} />
          <ContextRing context={talk.context} long />
          {all(sum) > 0 && (
            <span className="muted" title={`${exact(all(sum))} token`}>
              {short(all(sum))} token
              {known && ` · ${money(spent)}`}
            </span>
          )}
        </div>
      </header>
      {asking && (
        <div className="caution" role="alert">
          <span>{t("deleteAsk", { n: 1 })}</span>
          <div className="actions">
            <button className="button" disabled={busy} onClick={() => setAsking(false)}>
              {t("cancel")}
            </button>
            <button className="button danger" disabled={busy} onClick={remove}>
              {t("deleteForGood")}
            </button>
          </div>
        </div>
      )}
      {problem && !content && (
        <p className="muted">
          {problem.code === "conversation_gone" ? t("talkNoRecord") : t("error.unknown", { detail: problem.detail ?? "" })}
        </p>
      )}
      {!content && !problem && <p className="muted">{t("loading")}</p>}
      {content && content.files.length > 0 && (
        <details className="wrote">
          <summary>
            <ChevronRight />
            {t("filesWritten", { n: content.files.length })}
          </summary>
          <ul>
            {content.files.map(([path, times]) => (
              <li key={path}>
                <FileText />
                <span title={shown(path)}>{shown(within(path, talk.folder))}</span>
                {times > 1 && <small>×{times}</small>}
              </li>
            ))}
          </ul>
        </details>
      )}
      {hidden > 0 && (
        <button className="button small" onClick={() => setWhole(true)}>
          {t("showEarlier", { n: hidden })}
        </button>
      )}
      <ol className="messages-list">
        {blocks.slice(hidden).map((block, i) => (
          <Said key={hidden + i} block={block} shown={shown} />
        ))}
      </ol>
      {content && blocks.length === 0 && <p className="muted">{t("talkEmpty")}</p>}
    </section>
  );
}

/** The path from the folder of the conversation on. */
function within(path: string, folder: string | null) {
  if (folder === null) return path;
  const start = `${plainPath(folder)}/`;
  return plainPath(path).startsWith(start) ? path.replace(/^\\\\\?\\/, "").slice(start.length) : path;
}

function Said({ block, shown }: { block: Block; shown: (text: string) => string }) {
  const { t, language } = useI18n();
  const time = Date.parse(block.at);
  const at = Number.isNaN(time) ? undefined : new Date(time).toLocaleString(language);
  if (block.kind === "tools") {
    const { tools } = block;
    return (
      <li data-kind="tools">
        <details>
          <summary title={at}>
            <ChevronRight />
            <span>
              {t("toolsUsed", { n: tools.length })}
              <small>{shown(tools[tools.length - 1].about || tools[tools.length - 1].name)}</small>
            </span>
          </summary>
          <ul>
            {tools.map((tool, i) => (
              <li key={i}>
                <span>{tool.name}</span>
                <code title={shown(tool.about)}>{shown(tool.about)}</code>
              </li>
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
      backend.searchConversations(wanted).then(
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
