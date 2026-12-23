import { FolderPlus, Pin, Play, Server, SquareTerminal } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { backend, isRemote, onSsh, type Project } from "../backend";
import { Guide, type Step } from "../components/Guide";
import { AccountPicker, ProjectNotes, useProjectMenu } from "../components/project";
import { ProjectDetail } from "../components/ProjectDetail";
import { Grip, Menu, OrderMenu, Page, SearchField } from "../components/ui";
import { ago, useI18n } from "../i18n";
import { usePrivate } from "../privacy";
import { useShell } from "../shell";
import { shortcut } from "../shortcuts";
import { matches } from "./Accounts";

/** With fewer projects than this, everything is visible anyway. */
const MANY = 7;

/** The projects in the order the user chose, with the pinned ones first. */
export function useProjects() {
  const { state } = useShell();
  const { language } = useI18n();
  const { projectOrder } = state.settings;
  const list = [...state.projects];
  if (projectOrder === "recent") list.sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0));
  if (projectOrder === "name")
    list.sort((a, b) => a.name.localeCompare(b.name, language, { numeric: true }));
  // Stable, so each part keeps the order from above.
  return list.sort((a, b) => Number(b.pinned) - Number(a.pinned));
}

export function Projects({ id, steps }: { id?: string; steps: Step[] | null }) {
  const { t } = useI18n();
  const shell = useShell();
  const { accounts, state, run, save, go, addProject, addSshProject } = shell;
  const [search, setSearch] = useState("");
  const all = useProjects();
  const order = state.settings.projectOrder;
  const many = all.length >= MANY;
  const wanted = many ? search.trim() : "";
  const shown = all.filter((p) =>
    matches(wanted, p.name, p.path, accounts.find((a) => a.id === p.accountId)?.name),
  );
  const chosen = all.find((p) => p.id === id) ?? shown[0];

  return (
    <Page
      title={t("projects")}
      whole
      actions={
        <>
          {many && <SearchField label={t("searchProjects")} value={search} onChange={setSearch} />}
          {all.length > 1 && (
            <OrderMenu
              value={order}
              options={[
                ["manual", t("orderManual")],
                ["recent", t("orderRecent")],
                ["name", t("orderName")],
              ]}
              onChange={(projectOrder) => save({ projectOrder })}
            />
          )}
          <button
            className="icon-button"
            title={t("addSsh")}
            aria-label={t("addSsh")}
            onClick={addSshProject}
          >
            <Server />
          </button>
          <button className="button primary" title={shortcut("Mod+O")} onClick={addProject}>
            <FolderPlus />
            {t("addProject")}
          </button>
        </>
      }
    >
      {!chosen ? (
        <div className="page-body">
          {steps ? (
            <Guide steps={steps} onHide={() => save({ guideDone: true })} />
          ) : (
            <div className="empty">
              <h2>{t("noProjects")}</h2>
              <p>{t("noProjectsHint")}</p>
            </div>
          )}
        </div>
      ) : (
        <div className="split">
          <ul className="index" data-scroll="" aria-label={t("projects")}>
            {shown.length === 0 && (
              <li className="empty">
                <p>{t("noResults", { text: wanted })}</p>
              </li>
            )}
            {shown.map((project, index) => (
              <Entry
                key={project.id}
                project={project}
                chosen={project.id === chosen.id}
                onChoose={() => go({ name: "projects", id: project.id })}
                reorder={
                  all.length > 1 && !wanted && order === "manual"
                    ? {
                        onMove: (step) => {
                          const other = shown[index + step];
                          // Pinned projects stay above the others.
                          if (other && other.pinned === project.pinned)
                            run(() => backend.moveProject(project.id, other.id));
                        },
                        onDrop: (target) => run(() => backend.moveProject(project.id, target)),
                      }
                    : undefined
                }
              />
            ))}
          </ul>
          <Detail key={chosen.id} project={chosen} />
        </div>
      )}
    </Page>
  );
}

function Entry({
  project,
  chosen,
  onChoose,
  reorder,
}: {
  project: Project;
  chosen: boolean;
  onChoose: () => void;
  reorder: { onMove: (step: -1 | 1) => void; onDrop: (target: string) => void } | undefined;
}) {
  const { t } = useI18n();
  const { accounts, state } = useShell();
  const account = accounts.find((a) => a.id === project.accountId);
  const entry = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (chosen) entry.current?.scrollIntoView({ block: "nearest" });
  }, [chosen]);
  const attention =
    state.missing.includes(project.id) || project.id in state.suggestions || !account;
  return (
    <li ref={entry} className="entry" data-item="project" data-id={project.id}>
      {reorder && <Grip name={project.name} {...reorder} />}
      <button aria-current={chosen ? "true" : undefined} onClick={onChoose}>
        <span className="entry-name">
          {project.pinned && <Pin aria-label={t("pinned")} />}
          <span>{project.name}</span>
        </span>
        <span className="entry-more" data-color={account?.color}>
          <i className="dot" data-empty={!account || undefined} />
          <span>{account?.name ?? t("chooseAccount")}</span>
          {isRemote(project.path) && <span className="tag">{onSsh(project.path) ? "SSH" : "WSL"}</span>}
          {attention && <i className="flag" title={t("needsAttention")} />}
        </span>
      </button>
    </li>
  );
}

function Detail({ project }: { project: Project }) {
  const { t, language } = useI18n();
  const shown = usePrivate();
  const { accounts, state, ready, now, open } = useShell();
  const [opening, setOpening] = useState(false);
  const pane = useRef<HTMLElement>(null);
  const { items, windows } = useProjectMenu(project);
  const account = accounts.find((a) => a.id === project.accountId);
  const usable = ready && !!account && !opening && !state.missing.includes(project.id);
  const start = async (how?: "resume") => {
    setOpening(true);
    await open(project, how);
    setOpening(false);
  };
  const modes = { plan: "modePlan", "accept-edits": "modeEdits", auto: "modeAuto" } as const;
  return (
    <section ref={pane} className="pane" data-scroll="" aria-labelledby="project-name">
      <h2 id="project-name">{project.name}</h2>
      <p className="path" title={shown(project.path)}>
        {shown(project.path)}
      </p>
      <div className="actions">
        <button className="button primary" disabled={!usable} onClick={() => start()}>
          <SquareTerminal />
          {t("open")}
        </button>
        {state.resumable.includes(project.id) && (
          <button className="button" disabled={!usable} onClick={() => start("resume")}>
            <Play />
            {t("resume")}
          </button>
        )}
        <AccountPicker project={project} />
        <Menu label={t("projectActions", { name: project.name })} area={pane} items={items} />
      </div>
      <ProjectNotes project={project} />
      <ProjectDetail key={project.id} project={project} />
      <dl className="facts">
        <div>
          <dt>{t("lastOpened")}</dt>
          <dd>{project.lastOpenedAt ? ago(language, project.lastOpenedAt, now) : t("neverOpened")}</dd>
        </div>
        <div>
          <dt>{t("model")}</dt>
          <dd>{project.model?.name ?? t("modelDefault")}</dd>
        </div>
        <div>
          <dt>{t("permissionMode")}</dt>
          <dd>{project.mode ? t(modes[project.mode]) : t("modelDefault")}</dd>
        </div>
        {project.args && (
          <div>
            <dt>{t("moreArgs")}</dt>
            <dd>
              <code>{shown(project.args)}</code>
            </dd>
          </div>
        )}
      </dl>
      {windows}
    </section>
  );
}
