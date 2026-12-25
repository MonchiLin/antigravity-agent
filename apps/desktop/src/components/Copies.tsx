import {
  Button,
  Checkbox,
  Dialog,
  Group,
  IconButton,
  Note,
  Segments,
  Select,
  TextArea,
  TextField,
} from "@antigravity-agent/ui";
import { ChevronRight, FolderOpen, SquareTerminal, Trash2 } from "lucide-react";
import { type FormEvent, Fragment, useCallback, useContext, useEffect, useId, useRef, useState } from "react";
import { type Branch, backend, type Changes as Found, type Copy, type Problem, type Project, toProblem } from "../backend";
import { sizeText } from "../format";
import { useI18n } from "../i18n";
import { usePrivate } from "../privacy";
import { useShell } from "../shell";
import { folderName, plainPath } from "../talks";
import { Changes } from "./Changes";
import { SavedMessages } from "./SavedMessages";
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
  /** Why the list couldn't be read. */
  const [problem, setProblem] = useState<Problem | null>(null);
  const [adding, setAdding] = useState(false);
  const [tidying, setTidying] = useState(false);
  const [leaving, setLeaving] = useState<string | null>(null);
  /** The one whose changes are shown. */
  const [opening, setOpening] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const last = useRef(0);
  const look = useCallback(() => {
    const mine = ++last.current;
    return backend.listCopies(project.id).then(
      (list) => {
        if (mine !== last.current) return;
        setCopies(list);
        setProblem(null);
      },
      (error) => mine === last.current && setProblem(toProblem(error)),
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

  const trouble = problem && <ProblemNote problem={problem} />;
  if (!copies) return trouble && <Group title={t("copies")}>{trouble}</Group>;
  const inUse = (copy: Copy) =>
    state.tasks.some(
      (task) => task.state !== "idle" && task.folder !== null && plainPath(task.folder) === plainPath(copy.path),
    );
  const spare = copies.filter(
    (copy) => copy.open === 0 && copy.ahead === 0 && copy.subAhead === 0 && copy.subStashes === 0 && !inUse(copy),
  );
  return (
    <Group
      title={t("copies")}
      count={copies.length || undefined}
      action={
        <>
          {spare.length > 1 && (
            <Button small kind="quiet" disabled={busy !== null} onClick={() => setTidying(true)}>
              {t("copyTidy")}
            </Button>
          )}
          <Button small kind="quiet" disabled={!usable} onClick={() => setAdding(true)}>
            {t("copyNew")}
          </Button>
        </>
      }
    >
      {trouble}
      {copies.length === 0 && <p className="details-note">{t("copiesHint")}</p>}
      {copies.map((copy) => {
        const name = nameOf(copy.path);
        const subSafe = copy.subAhead === 0 && copy.subStashes === 0;
        // Commits stay together with their branch, but submodules go with the copy.
        const safe = copy.open === 0 && (copy.ahead === 0 || copy.keeps) && subSafe;
        const works = inUse(copy);
        const unknown =
          copy.open === null || copy.ahead === null || copy.subAhead === null || copy.subStashes === null;
        const work = [
          works && t("copyWorking"),
          copy.branch !== name && (copy.branch === null ? t("copyNoBranch") : shown(copy.branch)),
          unknown && t("copyUnknown"),
          !!copy.open && t("copyOpen", { n: copy.open }),
          !!copy.ahead && t("copyAhead", { n: copy.ahead }),
          !!copy.subAhead && t("copySubAhead", { n: copy.subAhead }),
          !!copy.subStashes && t("copySubStashes", { n: copy.subStashes }),
          copy.open === 0 && copy.ahead === 0 && subSafe && t("copyClean"),
        ].filter(Boolean);
        const ask = copy.keeps ? (safe ? "copyRemoveKeep" : "copyLoseKeep") : safe ? "copyRemoveAsk" : "copyLoseAsk";
        const lost = !copy.keeps
          ? work.join(" · ")
          : [
              (copy.open === null || copy.subAhead === null || copy.subStashes === null) && t("copyUnknown"),
              !!copy.open && t("copyOpen", { n: copy.open }),
              !!copy.subAhead && t("copySubAhead", { n: copy.subAhead }),
              !!copy.subStashes && t("copySubStashes", { n: copy.subStashes }),
            ]
              .filter(Boolean)
              .join(" · ");
        return leaving === copy.path ? (
          <div key={copy.path} className="extra-leaving" role="alert">
            <p>
              {t(ask, { name: shown(name), branch: shown(copy.branch ?? "") })}
              {!safe && ` ${lost}`}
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
          <Fragment key={copy.path}>
          <div className="copy">
            <button
              type="button"
              className="two-rows"
              aria-expanded={opening === copy.path}
              title={shown(copy.path)}
              onClick={() => setOpening(opening === copy.path ? null : copy.path)}
            >
              <span>
                <ChevronRight />
                <strong>{shown(name)}</strong>
              </span>
              <span>
                <small title={work.join(" · ")}>{work.join(" · ")}</small>
              </span>
            </button>
            <IconButton
              small
              name={`${t("openShell")}: ${shown(name)}`}
              onClick={() => run(() => backend.openShell(project.id, copy.path))}
            >
              <SquareTerminal />
            </IconButton>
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
          {opening === copy.path && <CopyWork project={project} copy={copy} />}
          </Fragment>
        );
      })}
      {tidying && <TidyDialog project={project} copies={spare} onRemoved={look} onClose={() => setTidying(false)} />}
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

/** Removes several copies that have no work of their own. The core checks each again. */
function TidyDialog({ project, copies: given, onRemoved, onClose }: {
  project: Project;
  copies: Copy[];
  onRemoved: () => Promise<unknown>;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const shown = usePrivate();
  // What was offered stays, even if the list changes behind the dialog.
  const [copies, setCopies] = useState(given);
  const [left, setLeft] = useState<Set<string>>(new Set());
  const [sizes, setSizes] = useState<Map<string, number>>(new Map());
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  // biome-ignore lint: only for those that were there at first
  useEffect(() => {
    let current = true;
    (async () => {
      // One after another, because each reads a lot from the disk.
      for (const { path } of given) {
        const size = await backend.copySize(project.id, path).catch(() => null);
        if (!current) return;
        if (size !== null) setSizes((sizes) => new Map(sizes).set(path, size));
      }
    })();
    return () => {
      current = false;
    };
  }, []);
  const chosen = copies.filter(({ path }) => !left.has(path));
  const known = chosen.every(({ path }) => sizes.has(path));
  const remove = async () => {
    setBusy(true);
    setProblem(null);
    const stayed = new Set<string>();
    let first: Problem | null = null;
    for (const { path } of chosen) {
      try {
        await backend.removeCopy(project.id, path, false);
      } catch (error) {
        stayed.add(path);
        first ??= toProblem(error);
      }
    }
    await onRemoved();
    setBusy(false);
    if (!first) return onClose();
    setProblem(first);
    setCopies(copies.filter(({ path }) => left.has(path) || stayed.has(path)));
  };
  return (
    <Dialog
      title={t("copyTidyTitle")}
      close={t("close")}
      busy={busy}
      onClose={onClose}
      actions={
        <>
          <Button data-autofocus="" disabled={busy} onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button kind="danger" busy={busy} disabled={chosen.length === 0} onClick={remove}>
            {t("copyTidyDo", { n: chosen.length })}
          </Button>
        </>
      }
    >
      {problem && <ProblemNote problem={problem} />}
      <p>{t("copyTidyHint")}</p>
      <div className="tidy">
        {copies.map(({ path }) => (
          <Checkbox
            key={path}
            label={shown(nameOf(path))}
            hint={sizes.has(path) ? sizeText(sizes.get(path) ?? 0) : t("copySizing")}
            checked={!left.has(path)}
            disabled={busy}
            onChange={(on) =>
              setLeft((left) => {
                const next = new Set(left);
                if (on) next.delete(path);
                else next.add(path);
                return next;
              })
            }
          />
        ))}
      </div>
      {known && chosen.length > 1 && (
        <p>{t("copyTidySum", { size: sizeText(chosen.reduce((sum, { path }) => sum + (sizes.get(path) ?? 0), 0)) })}</p>
      )}
    </Dialog>
  );
}

/** What is different in a copy since it was made. */
function CopyWork({ project, copy }: { project: Project; copy: Copy }) {
  const { t } = useI18n();
  const [found, setFound] = useState<Found | null>();
  // Looked at again with the copy, whose object is new after each look at the list.
  useEffect(() => {
    let current = true;
    backend.copyChanges(project.id, copy.path).then((changes) => current && setFound(changes), () => current && setFound(null));
    return () => {
      current = false;
    };
  }, [project.id, copy]);
  if (found && found.files.length > 0)
    return (
      <div className="commit-changes">
        <Changes changes={found} />
      </div>
    );
  return <p className="details-note">{t(found === undefined ? "loading" : found ? "copySame" : "copyUnknown")}</p>;
}

function CopyDialog({ project, onMade, onOpened, onClose }: {
  project: Project;
  onMade: () => void;
  onOpened: (complete: boolean, path: string) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [from, setFrom] = useState<"new" | "old">("new");
  const [name, setName] = useState("");
  const [branch, setBranch] = useState("");
  /** None yet while they are looked up, and null when git couldn't tell. */
  const [branches, setBranches] = useState<{ list: Branch[]; more: boolean } | null>();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  /** Made, but not opened yet because of a problem. */
  const [made, setMade] = useState<string | null>(null);
  const [missed, setMissed] = useState<string[]>([]);
  const shown = usePrivate();
  const form = useId();
  useEffect(() => {
    let current = true;
    backend.listBranches(project.id).then((found) => current && setBranches(found), () => current && setBranches(null));
    return () => {
      current = false;
    };
  }, [project.id]);
  const ready = from === "new" ? name.trim() !== "" : branch !== "";
  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !ready) return;
    setBusy(true);
    setProblem(null);
    try {
      let path = made;
      if (path === null) {
        const copy = await (from === "new"
          ? backend.makeCopy(project.id, name)
          : backend.makeCopyOf(project.id, branch));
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
          <Button type="submit" form={form} kind="main" busy={busy} disabled={!ready}>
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
        <div className="copy-from">
          {made === null && (
            <Segments
              label={t("copyBranch")}
              value={from}
              options={[
                { id: "new", label: t("copyBranchNew") },
                { id: "old", label: t("copyBranchOld") },
              ]}
              onChange={setFrom}
            />
          )}
          {from === "new" ? (
            <TextField
              data-autofocus=""
              label={t("copyName")}
              hint={t("copyNameHint")}
              maxLength={60}
              value={name}
              disabled={made !== null}
              onChange={(event) => setName(event.target.value)}
            />
          ) : (
            <BranchSelect found={branches} value={branch} disabled={made !== null} onChange={setBranch} />
          )}
        </div>
        <SavedMessages project={project} text={text} onChoose={setText} onProblem={setProblem} />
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

/** Those here first, and then those of each server. */
function BranchSelect({ found, value, disabled, onChange }: {
  found: { list: Branch[]; more: boolean } | null | undefined;
  value: string;
  disabled: boolean;
  onChange: (id: string) => void;
}) {
  const { t } = useI18n();
  const shown = usePrivate();
  const list = found?.list ?? [];
  const places = [...new Set(list.map(({ remote }) => remote))].sort((a, b) => (a ?? "").localeCompare(b ?? ""));
  const chosen = list.find(({ id }) => id === value);
  const hint = chosen
    ? t(chosen.remote === null ? "copyBranchKeeps" : "copyBranchFollows")
    : [t("copyBranchHint"), found?.more && t("copyBranchMore", { n: list.length })].filter(Boolean).join(" ");
  return (
    <Select
      label={t("copyBranch")}
      hint={found && (list.length > 0 ? hint : t("copyBranchNone"))}
      error={found === null && t("copyUnknown")}
      value={value}
      disabled={disabled || list.length === 0}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">{t(found === undefined ? "loading" : "copyBranchChoose")}</option>
      {places.map((place) => (
        <optgroup key={place ?? ""} label={place === null ? t("copyBranchHere") : t("copyBranchServer", { name: place })}>
          {list
            .filter(({ remote }) => remote === place)
            .map(({ id, name }) => (
              <option key={id} value={id}>
                {shown(name)}
              </option>
            ))}
        </optgroup>
      ))}
    </Select>
  );
}
