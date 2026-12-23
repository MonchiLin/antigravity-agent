import { Button, Cell, Details, Group, IconButton, Line, List, Segments } from "@antigravity-agent/ui";
import { Folder, GitCommitHorizontal, MessageSquareText, Play, SquareTerminal } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { backend, type Commit, isRemote, type Project, type Talk, type Used } from "../backend";
import { add, all, dayOf, formats, hits, none, price } from "../format";
import { ago, useI18n } from "../i18n";
import { usePrivate } from "../privacy";
import { useShell } from "../shell";
import { changedAt, plainPath, useTalks } from "../talks";
import { ContextRing } from "./Context";
import { HeatMap } from "./HeatMap";
import { AccountPicker, ProjectNotes, useProjectMenu } from "./project";

const WEEKS = 20;
const STEP = 20;

type Event =
  | { at: number; kind: "talk"; id: string; title: string; account?: string; context: Talk["context"] }
  | { at: number; kind: "commit"; commit: Commit };

const MODES = { plan: "modePlan", "accept-edits": "modeEdits", auto: "modeAuto" } as const;

/** A project next to the list: who opens it, how, and what was done in it. */
export function ProjectDetails({ project, used, onClose }: { project: Project; used: Used[]; onClose: () => void }) {
  const { t, language } = useI18n();
  const shown = usePrivate();
  const { accounts, state, ready, now, open } = useShell();
  const [opening, setOpening] = useState(false);
  const { change, windows } = useProjectMenu(project);
  const account = accounts.find((a) => a.id === project.accountId);
  const usable = ready && !!account && !state.missing.includes(project.id);
  const start = async (how?: "resume") => {
    setOpening(true);
    await open(project, how);
    setOpening(false);
  };
  return (
    <Details
      title={project.name}
      lead={<span title={shown(project.path)}>{shown(project.path)}</span>}
      picture={
        <span className="details-icon">
          <Folder />
        </span>
      }
      close={t("closeDetails")}
      onClose={onClose}
    >
      <div className="details-actions">
        <Button kind="main" icon={<SquareTerminal />} disabled={!usable} busy={opening} onClick={() => start()}>
          {t("open")}
        </Button>
        {state.resumable.includes(project.id) && (
          <IconButton name={t("resume")} disabled={!usable || opening} onClick={() => start("resume")}>
            <Play />
          </IconButton>
        )}
      </div>
      <div className="details-form">
        <ProjectNotes project={project} />
        <AccountPicker project={project} />
      </div>
      {isRemote(project.path) ? (
        // Its conversations are on the other computer, and nothing here reads them.
        <p className="details-note">{t("remoteDetails")}</p>
      ) : (
        <Work project={project} used={used} />
      )}
      <Group
        title={t("tabOptions")}
        action={
          <Button small kind="quiet" disabled={!account} onClick={change}>
            {t("startOptions")}
          </Button>
        }
      >
        <dl className="facts-list">
          <dt>{t("lastOpened")}</dt>
          <dd>{project.lastOpenedAt ? ago(language, project.lastOpenedAt, now) : t("neverOpened")}</dd>
          <dt>{t("model")}</dt>
          <dd>{project.model?.name ?? t("modelDefault")}</dd>
          <dt>{t("permissionMode")}</dt>
          <dd>{project.mode ? t(MODES[project.mode]) : t("modelDefault")}</dd>
          {project.args && (
            <>
              <dt>{t("moreArgs")}</dt>
              <dd>
                <code>{shown(project.args)}</code>
              </dd>
            </>
          )}
        </dl>
      </Group>
      {windows}
    </Details>
  );
}

/** Tokens, conversations and commits. */
function Work({ project, used }: { project: Project; used: Used[] }) {
  const { t, language } = useI18n();
  const shown = usePrivate();
  const { accounts, go } = useShell();
  const { talks } = useTalks();
  const [commits, setCommits] = useState<Commit[] | null>(null);
  const [most, setMost] = useState(STEP);
  const [kind, setKind] = useState<"all" | Event["kind"]>("all");
  const path = plainPath(project.path);

  useEffect(() => {
    let current = true;
    const look = () => {
      backend.listCommits(project.id).then((list) => current && setCommits(list), () => current && setCommits([]));
    };
    look();
    // Perhaps back from committing something.
    window.addEventListener("focus", look);
    return () => {
      current = false;
      window.removeEventListener("focus", look);
    };
  }, [project.id]);

  const mine = useMemo(() => used.filter((u) => u.folder !== null && plainPath(u.folder) === path), [used, path]);
  const events = useMemo(() => {
    const list: Event[] = (talks ?? [])
      .filter((talk) => talk.folder !== null && plainPath(talk.folder) === path)
      .map((talk) => ({
        at: changedAt(talk),
        kind: "talk",
        id: talk.id,
        title: talk.title,
        account: accounts.find((a) => a.id === talk.accountId)?.name,
        context: talk.context,
      }));
    for (const commit of commits ?? []) list.push({ at: commit.at * 1000, kind: "commit", commit });
    return list.sort((a, b) => b.at - a.at);
  }, [talks, commits, accounts, path]);

  const { short, exact, money, share } = formats(language);
  const sum = none();
  for (const item of mine) add(sum, item);
  const spent = price(mine);
  const rate = hits(sum);
  const count = (wanted: Event["kind"]) => events.filter((e) => e.kind === wanted).length;
  const mixed = count("talk") > 0 && count("commit") > 0;
  // One kind may be gone since it was chosen.
  const only = mixed ? kind : "all";
  const chosen = events.filter((e) => only === "all" || e.kind === only);
  const days = new Map<number, Event[]>();
  for (const event of chosen.slice(0, most)) {
    const day = dayOf(event.at);
    days.set(day, [...(days.get(day) ?? []), event]);
  }
  const clock = (at: number) => new Date(at).toLocaleTimeString(language, { hour: "numeric", minute: "2-digit" });
  return (
    <>
      {all(sum) > 0 && (
        <Group
          title={t("usage")}
          action={
            <Button small kind="quiet" onClick={() => go({ name: "usage", folder: project.path })}>
              {t("details")}
            </Button>
          }
        >
          <dl className="numbers">
            <div>
              <dt>token</dt>
              <dd title={exact(all(sum))}>{short(all(sum))}</dd>
            </div>
            <div>
              <dt>{t("cost")}</dt>
              <dd title={spent.partly ? t("costPart") : t("costHint")}>
                {money(spent.value)}
                {spent.partly && "*"}
              </dd>
            </div>
            <div>
              <dt>{t("cacheHits")}</dt>
              <dd title={t("cacheHitsHint")}>{rate === null ? "–" : share(rate)}</dd>
            </div>
          </dl>
          <HeatMap used={mine} weeks={WEEKS} />
        </Group>
      )}
      {talks && events.length > 0 && (
        <Group title={t("timeline")}>
          {mixed && (
            <Segments
              label={t("timeline")}
              value={kind}
              options={[
                { id: "all", label: t("allTime") },
                { id: "talk", label: `${t("conversations")} ${count("talk")}` },
                { id: "commit", label: `${t("commits")} ${count("commit")}` },
              ]}
              onChange={setKind}
            />
          )}
          {[...days].map(([day, list]) => {
            const date = new Date(day);
            const name = date.toLocaleDateString(language, {
              year: date.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
              month: "short",
              day: "numeric",
              weekday: "short",
            });
            return (
              <section key={day} className="day">
                <h3>{name}</h3>
                <List tall label={name} columns={[{ id: "what", width: "minmax(0, 1fr)" }]}>
                  {list.map((event) => {
                    if (event.kind === "talk") {
                      const title = shown(event.title) || t("untitled");
                      return (
                        <Line key={event.id} name={title} open={() => go({ name: "talks", id: event.id })}>
                          <Cell>
                            <MessageSquareText className="line-icon" aria-label={t("conversation")} />
                            <span className="two-rows">
                              <span>
                                <span title={title}>{title}</span>
                              </span>
                              <span>
                                <small>{[clock(event.at), event.account].filter(Boolean).join(" · ")}</small>
                                <ContextRing context={event.context} />
                              </span>
                            </span>
                          </Cell>
                        </Line>
                      );
                    }
                    const { id, subject, author, files, added, removed } = event.commit;
                    return (
                      <Line key={id} name={shown(subject)}>
                        <Cell>
                          <GitCommitHorizontal className="line-icon" aria-label={t("commit")} />
                          <span className="two-rows">
                            <span>
                              <span title={`${shown(subject)}\n${id} · ${shown(author)}`}>{shown(subject)}</span>
                            </span>
                            <span title={t("filesWritten", { n: files })}>
                              <small>
                                {clock(event.at)} · +{exact(added)} −{exact(removed)}
                              </small>
                            </span>
                          </span>
                        </Cell>
                      </Line>
                    );
                  })}
                </List>
              </section>
            );
          })}
          {chosen.length > most && (
            <Button small onClick={() => setMost(most + STEP * 2)}>
              {t("showOlder")}
            </Button>
          )}
        </Group>
      )}
      {talks && commits && events.length === 0 && <p className="details-note">{t("projectQuiet")}</p>}
    </>
  );
}
