import {
  Button,
  Cell,
  type Column,
  IconButton,
  Letter,
  levelOf,
  Line,
  List,
  Menu,
  Ring,
  Spark,
} from "@antigravity-agent/ui";
import { ArrowRightLeft, Folder, FolderX, ListChecks, LoaderCircle, Pin, Play, TriangleAlert } from "lucide-react";
import { type RefObject, useMemo, useRef, useState } from "react";
import { isRemote, onSsh, type Project, type Used } from "../backend";
import { dayOf } from "../format";
import { ago, duration, useI18n } from "../i18n";
import { mainLimits } from "../limits";
import { usePrivate } from "../privacy";
import { needsUser, percent, wasReset } from "../quota";
import { useShell } from "../shell";
import { placeOf, plainPath, projectOf } from "../talks";
import { useProjectMenu } from "./project";
import { Grip } from "./ui";

/** The days of the small bars. */
const DAYS = 14;
const DAY = 86_400_000;

type Reorder = { onMove: (step: -1 | 1) => void; onDrop: (target: string) => void };

/** Projects with their account and how much they were used, one line each. */
export function ProjectList({ projects, used, chosen, onChoose, full, reorder }: {
  projects: Project[];
  used: Used[];
  chosen?: string;
  onChoose: (id: string) => void;
  /** With a menu, for the page about projects. */
  full?: boolean;
  /** Missing while the order isn't the user's own. */
  reorder?: (project: Project, index: number) => Reorder;
}) {
  const { t } = useI18n();
  const { state } = useShell();
  const days = useMemo(() => {
    const first = new Date(dayOf(Date.now()));
    first.setDate(first.getDate() - DAYS + 1);
    const byFolder = new Map<string, number[]>();
    for (const item of used) {
      const day = Math.round((dayOf(item.at * 1000) - first.getTime()) / DAY);
      if (item.folder === null || day < 0) continue;
      const key = placeOf(state.projects, item.folder);
      const list = byFolder.get(key) ?? Array<number>(DAYS).fill(0);
      list[day] += item.input + item.cached + item.output;
      byFolder.set(key, list);
    }
    return byFolder;
  }, [used, state.projects]);
  const columns: Column[] = [
    ...(reorder ? [{ id: "grip", width: "16px" }] : []),
    { id: "name", width: "minmax(0, 1.2fr)" },
    { id: "state", width: "minmax(92px, 1fr)", from: 360 },
    { id: "days", width: "68px", from: 600 },
    { id: "at", width: "76px", from: 440 },
    { id: "open", width: "96px", end: true, from: full ? 360 : undefined },
    ...(full ? [{ id: "menu", width: "26px" }] : []),
  ];
  return (
    <List label={t("projects")} columns={columns}>
      {projects.map((project, index) => (
        <ProjectLine
          key={project.id}
          project={project}
          days={days.get(plainPath(project.path))}
          // The overview has nothing to open next to it.
          chosen={full ? project.id === chosen : undefined}
          full={full}
          onOpen={() => onChoose(project.id)}
          reorder={reorder?.(project, index)}
        />
      ))}
    </List>
  );
}

function ProjectLine({ project, days, chosen, full, onOpen, reorder }: {
  project: Project;
  days: number[] | undefined;
  chosen: boolean | undefined;
  full: boolean | undefined;
  onOpen: () => void;
  reorder: Reorder | undefined;
}) {
  const { t, language } = useI18n();
  const shown = usePrivate();
  const { accounts, state, ready, open, now } = useShell();
  const [opening, setOpening] = useState(false);
  const line = useRef<HTMLLIElement>(null);
  const account = accounts.find((a) => a.id === project.accountId);
  const missing = state.missing.includes(project.id);
  const task = state.tasks.find(
    (item) => item.state !== "idle" && projectOf(state.projects, item.folder)?.id === project.id,
  );
  const usable = ready && !!account && !missing;
  const start = async (how?: "resume") => {
    setOpening(true);
    await open(project, how);
    setOpening(false);
  };
  const left = account && !account.paused && !needsUser(account) ? mainLimits(account).week : undefined;
  return (
    <Line
      ref={line}
      item={reorder && { kind: "project", id: project.id }}
      name={full ? t("detailsOf", { name: project.name }) : project.name}
      chosen={chosen}
      open={onOpen}
    >
      {reorder && (
        <Cell>
          <Grip name={project.name} {...reorder} />
        </Cell>
      )}
      <Cell>
        {missing ? (
          <FolderX className="need-icon" data-bad="" aria-label={t("folderGone")} />
        ) : task?.state === "waiting" ? (
          <ListChecks className="need-icon" />
        ) : task ? (
          <LoaderCircle className="work-icon" />
        ) : (
          <Folder className="line-icon" />
        )}
        <strong title={shown(project.path)}>{project.name}</strong>
        {project.pinned && <Pin className="line-icon pin" aria-label={t("pinned")} />}
        {full &&
          project.tags.slice(0, 2).map((tag) => (
            <small key={tag} className="tag-small project-tag">
              {tag}
            </small>
          ))}
        {isRemote(project.path) && <small className="tag-small">{onSsh(project.path) ? "SSH" : "WSL"}</small>}
      </Cell>
      <Cell from={360}>
        {missing ? (
          <span className="bad" title={t("folderGone")}>
            {t("folderGone")}
          </span>
        ) : task ? (
          <Since
            kind={task.state === "waiting" ? "soon" : "at-work"}
            text={t(task.state === "waiting" ? "talkWaiting" : "talkWorking")}
            time={duration(language, now - (task.changed ?? task.since) * 1000)}
          />
        ) : account ? (
          <>
            <Letter name={account.name} hue={account.color} />
            <span title={account.name}>{account.name}</span>
            {full && left && !wasReset(left) && (
              <Ring
                name={t("left", { percent: percent(left.remaining) })}
                part={left.remaining}
                level={levelOf(left.remaining)}
              />
            )}
            {full && project.id in state.suggestions && (
              <ArrowRightLeft className="need-icon" aria-label={t("switchLow", { name: account.name })} />
            )}
            {full && project.id in state.expected && !(project.id in state.suggestions) && (
              <TriangleAlert className="need-icon" aria-label={t("needsAttention")} />
            )}
          </>
        ) : (
          <span className="soon" title={t("chooseAccount")}>
            {t("chooseAccount")}
          </span>
        )}
      </Cell>
      <Cell from={600}>{days && <Spark name={t("lastDays", { n: DAYS })} values={days} />}</Cell>
      <Cell soft from={440}>
        {project.lastOpenedAt ? ago(language, project.lastOpenedAt, now) : ""}
      </Cell>
      <Cell end from={full ? 360 : undefined}>
        {state.resumable.includes(project.id) && (
          <IconButton
            small
            name={`${t("resume")}: ${project.name}`}
            disabled={!usable || opening}
            onClick={() => start("resume")}
          >
            <Play />
          </IconButton>
        )}
        <Button
          small
          kind="quiet"
          aria-label={`${t("open")}: ${project.name}`}
          disabled={!usable}
          busy={opening}
          onClick={() => start()}
        >
          {t("open")}
        </Button>
      </Cell>
      {full && (
        <Cell>
          <ProjectMenu project={project} area={line} />
        </Cell>
      )}
    </Line>
  );
}

/** What a task does and since when. */
function Since({ kind, text, time }: { kind: "soon" | "at-work"; text: string; time: string }) {
  return (
    <span className={`since ${kind}`} title={`${text} ${time}`}>
      <span>{text}</span>
      <span>{time}</span>
    </span>
  );
}

function ProjectMenu({ project, area }: { project: Project; area: RefObject<HTMLElement | null> }) {
  const { t } = useI18n();
  const { items, windows } = useProjectMenu(project);
  return (
    <>
      <Menu small label={t("projectActions", { name: project.name })} area={area} items={items} />
      {windows}
    </>
  );
}
