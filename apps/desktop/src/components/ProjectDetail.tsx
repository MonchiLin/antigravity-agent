import { GitCommitHorizontal, MessageSquareText } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { backend, type Commit, isRemote, type Project, type Used } from "../backend";
import { add, all, dayOf, formats, hits, none, price } from "../format";
import { useI18n } from "../i18n";
import { usePrivate } from "../privacy";
import { useShell } from "../shell";
import { changedAt, plainPath, useTalks } from "../talks";
import { ContextRing } from "./Context";
import { HeatMap } from "./HeatMap";
import { Figure } from "./ui";

const WEEKS = 26;
const STEP = 30;

type Event =
  | { at: number; kind: "talk"; id: string; title: string; account?: { name: string; color: number }; context: Parameters<typeof ContextRing>[0]["context"] }
  | { at: number; kind: "commit"; commit: Commit };

/** What was done in a project: tokens, conversations and commits. */
export function ProjectDetail({ project }: { project: Project }) {
  const { t, language } = useI18n();
  const shown = usePrivate();
  const { accounts, go } = useShell();
  const { talks } = useTalks();
  const [used, setUsed] = useState<Used[] | null>(null);
  const [commits, setCommits] = useState<Commit[] | null>(null);
  const [most, setMost] = useState(STEP);
  const [kind, setKind] = useState<"all" | "talk" | "commit">("all");
  const path = plainPath(project.path);
  const remote = isRemote(project.path);

  useEffect(() => {
    if (remote) return;
    let current = true;
    const look = () => {
      backend.listCommits(project.id).then((list) => current && setCommits(list), () => {});
      backend.tokenUsage().then((list) => current && setUsed(list), () => {});
    };
    look();
    // Perhaps back from committing something.
    window.addEventListener("focus", look);
    return () => {
      current = false;
      window.removeEventListener("focus", look);
    };
  }, [project.id, remote]);

  const mine = useMemo(
    () => (used ?? []).filter((u) => u.folder !== null && plainPath(u.folder) === path),
    [used, path],
  );
  const events = useMemo(() => {
    const list: Event[] = (talks ?? [])
      .filter((talk) => talk.folder !== null && plainPath(talk.folder) === path)
      .map((talk) => ({
        at: changedAt(talk),
        kind: "talk",
        id: talk.id,
        title: talk.title,
        account: accounts.find((a) => a.id === talk.accountId),
        context: talk.context,
      }));
    for (const commit of commits ?? []) list.push({ at: commit.at * 1000, kind: "commit", commit });
    return list.sort((a, b) => b.at - a.at);
  }, [talks, commits, accounts, path]);

  // Its conversations are on the other computer, and nothing here reads them.
  if (remote) return <p className="muted">{t("remoteDetails")}</p>;

  const { short, exact, money, share } = formats(language);
  const sum = none();
  for (const item of mine) add(sum, item);
  const spent = price(mine);
  const rate = hits(sum);
  const count = (wanted: Event["kind"]) => events.filter((e) => e.kind === wanted).length;
  const chosen = events.filter((e) => kind === "all" || e.kind === kind);
  const days = new Map<number, Event[]>();
  for (const event of chosen.slice(0, most)) {
    const day = dayOf(event.at);
    days.set(day, [...(days.get(day) ?? []), event]);
  }
  return (
    <>
      {all(sum) > 0 && (
        <section className="detail" aria-labelledby="project-usage">
          <header className="part-head">
            <h3 id="project-usage">{t("usage")}</h3>
            <button className="link" onClick={() => go({ name: "usage", folder: project.path })}>
              {t("details")}
            </button>
          </header>
          <dl className="figures">
            <Figure name="token" hint={exact(all(sum))} value={short(all(sum))} />
            <Figure
              name={t("cost")}
              hint={spent.partly ? t("costPart") : t("costHint")}
              value={`${money(spent.value)}${spent.partly ? "*" : ""}`}
            />
            <Figure name={t("cacheHits")} hint={t("cacheHitsHint")} value={rate === null ? "–" : share(rate)} />
          </dl>
          <HeatMap used={mine} weeks={WEEKS} />
        </section>
      )}
      {talks && events.length > 0 && (
        <section className="detail" aria-labelledby="project-timeline">
          <header className="part-head">
            <h3 id="project-timeline">{t("timeline")}</h3>
            {count("commit") > 0 && count("talk") > 0 && (
              <div className="segments" role="group" aria-label={t("timeline")}>
                {(["all", "talk", "commit"] as const).map((id) => (
                  <button key={id} aria-pressed={kind === id} onClick={() => setKind(id)}>
                    {id === "all"
                      ? t("allTime")
                      : `${t(id === "talk" ? "conversations" : "commits")} ${count(id)}`}
                  </button>
                ))}
              </div>
            )}
          </header>
          <ol className="timeline">
            {[...days].map(([day, list]) => (
              <li key={day}>
                <h4>
                  {new Date(day).toLocaleDateString(language, {
                    year: new Date(day).getFullYear() === new Date().getFullYear() ? undefined : "numeric",
                    month: "short",
                    day: "numeric",
                    weekday: "short",
                  })}
                </h4>
                <ul>
                  {list.map((event) => (
                    <li key={event.kind === "talk" ? event.id : event.commit.id} data-kind={event.kind}>
                      <time>
                        {new Date(event.at).toLocaleTimeString(language, { hour: "numeric", minute: "2-digit" })}
                      </time>
                      {event.kind === "talk" ? (
                        <>
                          <MessageSquareText aria-label={t("conversation")} />
                          <button onClick={() => go({ name: "talks", id: event.id })}>
                            {shown(event.title) || t("untitled")}
                          </button>
                          <ContextRing context={event.context} />
                          {event.account && (
                            <span className="who" data-color={event.account.color}>
                              <i className="dot" />
                              <span>{event.account.name}</span>
                            </span>
                          )}
                        </>
                      ) : (
                        <>
                          <GitCommitHorizontal aria-label={t("commit")} />
                          <span title={`${event.commit.id} · ${shown(event.commit.author)}`}>
                            {shown(event.commit.subject)}
                          </span>
                          <small title={t("filesWritten", { n: event.commit.files })}>
                            <ins>+{exact(event.commit.added)}</ins> <del>−{exact(event.commit.removed)}</del>
                          </small>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
          {chosen.length > most && (
            <button className="button small" onClick={() => setMost(most + STEP * 2)}>
              {t("showOlder")}
            </button>
          )}
        </section>
      )}
      {talks && events.length === 0 && used && <p className="muted">{t("projectQuiet")}</p>}
    </>
  );
}
