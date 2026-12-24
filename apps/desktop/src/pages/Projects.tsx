import { Button, Empty, IconButton, IconSelect, Page, SearchField, Select } from "@antigravity-agent/ui";
import { ArrowDownWideNarrow, FolderPlus, Server } from "lucide-react";
import { useEffect } from "react";
import { backend, type Project } from "../backend";
import { Guide, type Step } from "../components/Guide";
import { ProjectDetails } from "../components/ProjectDetails";
import { ProjectList } from "../components/ProjectList";
import { allTags } from "../components/Tags";
import { ShowAll, useFilters } from "../filters";
import { useI18n } from "../i18n";
import { useShell } from "../shell";
import { shortcut } from "../shortcuts";
import { useUsed } from "../used";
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
  const { accounts, state, run, save, go, addProject, addSshProject } = useShell();
  const used = useUsed();
  const [{ search, tag }, choose] = useFilters("projects", { search: "", tag: "" }, id === undefined ? undefined : {});
  const all = useProjects();
  const order = state.settings.projectOrder;
  const many = all.length >= MANY;
  const wanted = many ? search.trim() : "";
  const tags = allTags(all);
  // It may have been removed since it was chosen.
  const only = tags.includes(tag) ? tag : "";
  const shown = all.filter(
    (p) =>
      matches(wanted, p.name, p.path, p.tags.join(" "), accounts.find((a) => a.id === p.accountId)?.name) &&
      (!only || p.tags.includes(only)),
  );
  const chosen = all.find((p) => p.id === id);
  // It may have been opened from another page.
  useEffect(() => {
    document.querySelector("main .ui-line[data-chosen]")?.scrollIntoView({ block: "nearest" });
  }, [id]);
  const reorder = (project: Project, index: number) => ({
    onMove: (step: -1 | 1) => {
      const other = shown[index + step];
      // Pinned projects stay above the others.
      if (other && other.pinned === project.pinned) run(() => backend.moveProject(project.id, other.id));
    },
    onDrop: (target: string) => run(() => backend.moveProject(project.id, target)),
  });

  return (
    <Page
      title={t("projects")}
      actions={
        <>
          {all.length > 1 && (
            <IconSelect
              label={t("order")}
              icon={<ArrowDownWideNarrow />}
              value={order}
              options={[
                { id: "manual", label: t("orderManual") },
                { id: "recent", label: t("orderRecent") },
                { id: "name", label: t("orderName") },
              ]}
              onChange={(projectOrder) => save({ projectOrder })}
            />
          )}
          <IconButton name={t("addSsh")} onClick={addSshProject}>
            <Server />
          </IconButton>
          <Button kind="main" icon={<FolderPlus />} title={shortcut("Mod+O")} onClick={addProject}>
            {t("addProject")}
          </Button>
        </>
      }
      details={
        chosen && (
          <ProjectDetails key={chosen.id} project={chosen} used={used} onClose={() => go({ name: "projects" })} />
        )
      }
    >
      {all.length === 0 ? (
        steps ? (
          <Guide steps={steps} onHide={() => save({ guideDone: true })} />
        ) : (
          <Empty
            title={t("noProjects")}
            action={
              <Button kind="main" onClick={addProject}>
                {t("addProject")}
              </Button>
            }
          >
            {t("noProjectsHint")}
          </Empty>
        )
      ) : (
        <>
          {(many || tags.length > 0) && (
            <div className="filters">
              {many && (
                <SearchField
                  label={t("searchProjects")}
                  title={`${t("searchProjects")} (${shortcut("Mod+F")})`}
                  clear={t("clearSearch")}
                  value={search}
                  onChange={(search) => choose({ search })}
                />
              )}
              {tags.length > 0 && (
                <Select hideLabel label={t("tags")} value={only} onChange={(event) => choose({ tag: event.target.value })}>
                  <option value="">{t("allTags")}</option>
                  {tags.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </Select>
              )}
              {(wanted || only) && <ShowAll onClick={() => choose({ search: "", tag: "" })} />}
            </div>
          )}
          {shown.length === 0 ? (
            <Empty title={t("noResults", { text: wanted })} />
          ) : (
            <ProjectList
              full
              projects={shown}
              used={used}
              chosen={chosen?.id}
              onChoose={(next) => go({ name: "projects", id: next === id ? undefined : next })}
              reorder={all.length > 1 && !wanted && !only && order === "manual" ? reorder : undefined}
            />
          )}
        </>
      )}
    </Page>
  );
}
