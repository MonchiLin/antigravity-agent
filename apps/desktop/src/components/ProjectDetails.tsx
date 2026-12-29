import { Button, Cell, Details, Group, IconButton, Line, List, Segments } from "@antigravity-agent/ui";
import { Folder, GitCommitHorizontal, MessageSquarePlus, MessageSquareText, Play, SquareTerminal } from "lucide-react";
import { Fragment, useEffect, useMemo, useState } from "react";
import { backend, type Changes as Found, type Commit, isRemote, type Project, type Talk, type Used } from "../backend";
import { add, all, dayOf, formats, hits, missingReasons, none, priceOf } from "../format";
import { ago, useI18n } from "../i18n";
import { usePrices } from "../prices";
import { usePrivate } from "../privacy";
import { useShell } from "../shell";
import { changedAt, projectOf, useTalks } from "../talks";
import { Changes } from "./Changes";
import { ContextRing } from "./Context";
import { Copies } from "./Copies";
import { HeatMap } from "./HeatMap";
import { allTags, TagField } from "./Tags";
import { AccountPicker, EFFORT, ProjectNotes, useProjectMenu } from "./project";

/** Google's page that lists the computers of the account. */
const REMOTE = "https://antigravity.google.com";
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
  const { accounts, state, ready, now, open, openWith, run, copy } = useShell();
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
        <IconButton name={t("openWithMessage")} disabled={!usable || opening} onClick={() => openWith(project)}>
          <MessageSquarePlus />
        </IconButton>
        {state.resumable.includes(project.id) && (
          <IconButton name={t("resume")} disabled={!usable || opening} onClick={() => start("resume")}>
            <Play />
          </IconButton>
        )}
      </div>
      <div className="details-form">
        <ProjectNotes project={project} />
        <AccountPicker project={project} />
        <TagField
          value={project.tags}
          known={allTags(state.projects)}
          onChange={(tags) => run(() => backend.tagProject(project.id, tags))}
        />
      </div>
      {isRemote(project.path) ? (
        // Its conversations are on the other computer, and nothing here reads them.
        <p className="details-note">{t("remoteDetails")}</p>
      ) : (
        <>
          <Copies key={project.id} project={project} usable={usable} />
          <Work project={project} used={used} />
        </>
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
          {project.effort && (
            <>
              <dt>{t("effort")}</dt>
              <dd>{t(EFFORT[project.effort])}</dd>
            </>
          )}
          <dt>{t("permissionMode")}</dt>
          <dd>{project.mode ? t(MODES[project.mode]) : t("modelDefault")}</dd>
          {project.compactAt !== null && (
            <>
              <dt>{t("compactAt")}</dt>
              <dd>{t("compactAtPart", { percent: project.compactAt })}</dd>
            </>
          )}
          {project.agent && (
            <>
              <dt>{t("agent")}</dt>
              <dd>{project.agent}</dd>
            </>
          )}
          {project.sandbox && (
            <>
              <dt>{t("sandbox")}</dt>
              <dd>{t("switchedOn")}</dd>
            </>
          )}
          {project.moreFolders.length > 0 && (
            <>
              <dt>{t("moreFolders")}</dt>
              {project.moreFolders.map((folder) => (
                <dd key={folder}>{shown(folder)}</dd>
              ))}
            </>
          )}
          {project.remoteControl && (
            <>
              <dt>{t("remoteControl")}</dt>
              <dd>
                {t("remoteControlOn")}{" "}
                <Button small kind="quiet" onClick={() => copy(REMOTE, t("addressCopied"))}>
                  {t("copyAddress")}
                </Button>
              </dd>
            </>
          )}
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

/** What a commit changed, below its line. */
function Commited({ project, id }: { project: Project; id: string }) {
  const { t } = useI18n();
  const [changes, setChanges] = useState<Found | null>();
  useEffect(() => {
    let current = true;
    backend.listChanges(project.id, id).then((found) => current && setChanges(found), () => current && setChanges(null));
    return () => {
      current = false;
    };
  }, [project.id, id]);
  if (changes === undefined) return <p className="details-note">{t("loading")}</p>;
  return changes && changes.files.length > 0 ? <Changes changes={changes} /> : <p className="details-note">{t("noChanges")}</p>;
}

/** Tokens, conversations and commits. */
function Work({ project, used }: { project: Project; used: Used[] }) {
  const { t, language } = useI18n();
  const shown = usePrivate();
  const { accounts, state, go } = useShell();
  const { talks } = useTalks();
  const [commits, setCommits] = useState<Commit[] | null>(null);
  /** What isn't committed yet. */
  const [open, setOpen] = useState<Found | null>(null);
  /** The commit that is opened. */
  const [look, setLook] = useState<string | null>(null);
  const [most, setMost] = useState(STEP);
  const [kind, setKind] = useState<"all" | Event["kind"]>("all");
  // Also what was done in one of its copies.
  const { projects } = state;
  const { id } = project;

  useEffect(() => {
    let current = true;
    const look = () => {
      backend.listCommits(project.id).then((list) => current && setCommits(list), () => current && setCommits([]));
      backend.listChanges(project.id, null).then((found) => current && setOpen(found), () => current && setOpen(null));
    };
    look();
    // Perhaps back from committing something.
    window.addEventListener("focus", look);
    return () => {
      current = false;
      window.removeEventListener("focus", look);
    };
  }, [project.id]);

  const mine = useMemo(() => used.filter((u) => projectOf(projects, u.folder)?.id === id), [used, projects, id]);
  const events = useMemo(() => {
    const list: Event[] = (talks ?? [])
      .filter((talk) => projectOf(projects, talk.folder)?.id === id)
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
  }, [talks, commits, accounts, projects, id]);

  const prices = usePrices();
  const { short, exact, money, share } = formats(language, state.settings.yuan ? prices.yuan : null);
  const sum = none();
  for (const item of mine) add(sum, item);
  const spent = priceOf(mine);
  const missing = missingReasons(spent, t);
  const costDate = spent.dates.length > 0 ? spent.dates.join(", ") : prices.checked;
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
              <dt>{t("tokens")}</dt>
              <dd title={exact(all(sum))}>{short(all(sum))}</dd>
            </div>
            <div>
              <dt>{t("cost")}</dt>
              <dd title={missing.length > 0 ? missing.join(" ") : t("costHint", { date: costDate })}>
                {spent.hasCost ? money(spent.value) : "–"}
                {spent.hasCost && spent.partly && "*"}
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
      {open && open.files.length > 0 && (
        <Group title={t("uncommitted")} count={open.files.length + open.more}>
          <Changes changes={open} />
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
                    const chosen = look === id;
                    return (
                      <Fragment key={id}>
                      <Line name={shown(subject)} chosen={chosen} open={() => setLook(chosen ? null : id)}>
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
                      {chosen && (
                        <li className="commit-changes">
                          <Commited project={project} id={id} />
                        </li>
                      )}
                      </Fragment>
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
