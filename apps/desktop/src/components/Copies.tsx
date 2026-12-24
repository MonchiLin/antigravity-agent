import { Button, Dialog, Group, IconButton, Note, TextArea, TextField } from "@antigravity-agent/ui";
import { FolderOpen, Trash2 } from "lucide-react";
import { type FormEvent, useCallback, useContext, useEffect, useId, useRef, useState } from "react";
import { backend, type Copy, type Problem, type Project, toProblem } from "../backend";
import { useI18n } from "../i18n";
import { usePrivate } from "../privacy";
import { useShell } from "../shell";
import { folderName, plainPath } from "../talks";
import { Notify, ProblemNote } from "./ui";

/** The folder that was made for a copy. The project can be further inside. */
const nameOf = (path: string) => /\.copies[\\/]([^\\/]+)/.exec(path)?.[1] ?? folderName(path);

/** Git worktrees of a project, for tasks that run at the same time. */
export function Copies({ project, usable }: { project: Project; usable: boolean }) {
  const { t } = useI18n();
  const shown = usePrivate();
  const { state, run } = useShell();
  const notify = useContext(Notify);
  /** None without a repository. */
  const [copies, setCopies] = useState<Copy[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [leaving, setLeaving] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const last = useRef(0);
  const look = useCallback(() => {
    const mine = ++last.current;
    return backend.listCopies(project.id).then(
      (list) => mine === last.current && setCopies(list),
      () => mine === last.current && setCopies(null),
    );
  }, [project.id]);
  useEffect(() => {
    look();
    window.addEventListener("focus", look);
    return () => {
      last.current++;
      window.removeEventListener("focus", look);
    };
  }, [look]);

  const act = async (copy: Copy, action: () => Promise<unknown>) => {
    setBusy(copy.path);
    await run(action);
    // Shows what is true now, not what was asked for.
    await look();
    setBusy(null);
  };
  const opened = (complete: boolean, name: string) =>
    notify({
      text: t(complete ? "projectOpened" : "openedWithoutModel", { name, model: project.model?.name ?? "" }),
    });

  if (!copies) return null;
  return (
    <Group
      title={t("copies")}
      count={copies.length || undefined}
      action={
        <Button small kind="quiet" disabled={!usable} onClick={() => setAdding(true)}>
          {t("copyNew")}
        </Button>
      }
    >
      {copies.length === 0 && <p className="details-note">{t("copiesHint")}</p>}
      {copies.map((copy) => {
        const name = nameOf(copy.path);
        const safe = copy.open === 0 && copy.ahead === 0;
        const works = state.tasks.some(
          (task) => task.state !== "idle" && task.folder !== null && plainPath(task.folder) === plainPath(copy.path),
        );
        const work = [
          works && t("copyWorking"),
          copy.branch !== name && (copy.branch === null ? t("copyNoBranch") : shown(copy.branch)),
          (copy.open === null || copy.ahead === null) && t("copyUnknown"),
          !!copy.open && t("copyOpen", { n: copy.open }),
          !!copy.ahead && t("copyAhead", { n: copy.ahead }),
          safe && t("copyClean"),
        ].filter(Boolean);
        return leaving === copy.path ? (
          <div key={copy.path} className="extra-leaving" role="alert">
            <p>
              {t(safe ? "copyRemoveAsk" : "copyLoseAsk", { name: shown(name) })}
              {!safe && ` ${work.join(" · ")}`}
            </p>
            <Button small disabled={busy !== null} onClick={() => setLeaving(null)}>
              {t("cancel")}
            </Button>
            <Button
              small
              kind="danger"
              busy={busy === copy.path}
              onClick={() =>
                act(copy, () => backend.removeCopy(project.id, copy.path, !safe)).then(() => setLeaving(null))
              }
            >
              {t(safe ? "remove" : "copyLose")}
            </Button>
          </div>
        ) : (
          <div key={copy.path} className="copy">
            <span className="two-rows">
              <span>
                <strong title={shown(copy.path)}>{shown(name)}</strong>
              </span>
              <span>
                <small title={work.join(" · ")}>{work.join(" · ")}</small>
              </span>
            </span>
            <IconButton
              small
              name={`${t("openInFiles")}: ${shown(name)}`}
              onClick={() => run(() => backend.showCopy(project.id, copy.path))}
            >
              <FolderOpen />
            </IconButton>
            <IconButton
              small
              name={t("removeNamed", { name: shown(name) })}
              disabled={busy !== null || works}
              onClick={() => setLeaving(copy.path)}
            >
              <Trash2 />
            </IconButton>
            <Button
              small
              kind="quiet"
              aria-label={`${t("open")}: ${shown(name)}`}
              disabled={!usable || busy !== null}
              busy={busy === copy.path}
              onClick={() =>
                act(copy, async () =>
                  opened(await backend.openCopy(project.id, copy.path), `${project.name} / ${name}`),
                )
              }
            >
              {t("open")}
            </Button>
          </div>
        );
      })}
      {adding && (
        <CopyDialog
          project={project}
          onMade={look}
          onOpened={(complete, path) => opened(complete, `${project.name} / ${nameOf(path)}`)}
          onClose={() => setAdding(false)}
        />
      )}
    </Group>
  );
}

function CopyDialog({ project, onMade, onOpened, onClose }: {
  project: Project;
  onMade: () => void;
  onOpened: (complete: boolean, path: string) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  /** Made, but not opened yet because of a problem. */
  const [made, setMade] = useState<string | null>(null);
  const [missed, setMissed] = useState<string[]>([]);
  const shown = usePrivate();
  const form = useId();
  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    setProblem(null);
    try {
      let path = made;
      if (path === null) {
        const copy = await backend.makeCopy(project.id, name);
        path = copy.path;
        setMade(path);
        onMade();
        if (copy.missed.length > 0) {
          // The user may want to copy them first. The same button opens it then.
          setMissed(copy.missed);
          setBusy(false);
          return;
        }
      }
      const complete = await backend.openCopy(project.id, path, text.trim() ? text : undefined);
      onClose();
      onOpened(complete, path);
    } catch (error) {
      setProblem(toProblem(error));
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={t("copyTitle", { name: project.name })}
      close={t("close")}
      busy={busy}
      onClose={onClose}
      actions={
        <>
          <Button disabled={busy} onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button type="submit" form={form} kind="main" busy={busy} disabled={!name.trim()}>
            {t("open")}
          </Button>
        </>
      }
    >
      {problem && <ProblemNote problem={problem} />}
      {missed.length > 0 && (
        <Note kind="care">
          {t("copyMissed", { files: missed.slice(0, 5).map(shown).join(", "), n: missed.length })}
        </Note>
      )}
      <p>{t("copyHint")}</p>
      <form id={form} className="dialog-form" onSubmit={send}>
        <TextField
          data-autofocus=""
          label={t("copyName")}
          hint={t("copyNameHint")}
          maxLength={60}
          value={name}
          disabled={made !== null}
          onChange={(event) => setName(event.target.value)}
        />
        <TextArea
          label={t("copyMessage")}
          rows={4}
          maxLength={6000}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </form>
    </Dialog>
  );
}
