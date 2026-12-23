import { open as pickPath } from "@tauri-apps/plugin-dialog";
import { AppWindow, CodeXml, Copy, FolderOpen, Globe, History, Pencil, Pin, PinOff, SlidersHorizontal, SquareTerminal, X } from "lucide-react";
import { type FormEvent, useContext, useEffect, useRef, useState } from "react";
import {
  type Account,
  backend,
  type Editor,
  isRemote,
  onSsh,
  type Model,
  type PermissionMode,
  type Problem,
  type Project,
  type RemovedProject,
  toProblem,
} from "../backend";
import { useI18n } from "../i18n";
import { usePrivate } from "../privacy";
import { tightest } from "./AccountCard";
import { Dialog, Grip, Menu, Notify, ProblemNote } from "./ui";

export function ProjectRow({
  project,
  accounts,
  ready,
  canOpenApp,
  hasBrowser,
  resumable,
  missing,
  editors,
  expected,
  suggestion,
  reorder,
  run,
  onRemoved,
  onCopy,
}: {
  project: Project;
  accounts: Account[];
  ready: boolean;
  canOpenApp: boolean;
  hasBrowser: boolean;
  /** Its folder isn't there at the moment. */
  missing: boolean;
  /** There is a conversation to go on with. */
  resumable: boolean;
  editors: Editor[];
  /** The account of the folder it is in, when it uses another one. */
  expected: Account | undefined;
  /** Has quota left while this project's account doesn't. */
  suggestion: Account | undefined;
  /** Missing when the list isn't in the user's own order. */
  reorder: { onMove: (step: -1 | 1) => void; onDrop: (target: string) => void } | undefined;
  run: (action: () => Promise<unknown>) => Promise<void>;
  onRemoved: (removed: RemovedProject) => void;
  onCopy: (text: string, done: string) => void;
}) {
  const { t } = useI18n();
  const shown = usePrivate();
  const notify = useContext(Notify);
  // The list is closed most of the time and then only has room for the name.
  const [choosing, setChoosing] = useState(false);
  const left = (a: Account) =>
    a.paused || a.problem ? undefined : tightest(a.quota)?.bucket.remaining;
  const most = Math.max(...accounts.map((a) => left(a) ?? 0));
  const compared = accounts.filter((a) => left(a) !== undefined).length > 1;
  const label = (a: Account) => {
    const remaining = left(a);
    if (a.paused) return `${a.name} (${t("paused")})`;
    if (!choosing || remaining === undefined) return a.name;
    const values = { name: a.name, percent: Math.floor(remaining * 100) };
    return t(compared && remaining === most ? "mostLeft" : "someLeft", values);
  };
  const [opening, setOpening] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [starting, setStarting] = useState(false);
  const row = useRef<HTMLLIElement>(null);
  const account = accounts.find((a) => a.id === project.accountId);

  const open = () => launch(() => backend.openProject(project.id));
  const launch = async (start: () => Promise<boolean>) => {
    setOpening(true);
    await run(async () => {
      const values = { name: project.name, model: project.model?.name ?? "" };
      notify({ text: t((await start()) ? "projectOpened" : "openedWithoutModel", values) });
    });
    setOpening(false);
  };

  const openInWeb = async () => {
    setOpening(true);
    await run(async () => {
      await backend.openInBrowser(project.id);
      notify({ text: t("openedInWeb") });
    });
    setOpening(false);
  };

  // The app has no supported way to be told which folder to open.
  const openApp = async () => {
    if (!account) return;
    setOpening(true);
    await run(async () => {
      await backend.openApp(account.id);
      await backend.copyText(project.path);
      notify({ text: t("appOpenedFor") });
    });
    setOpening(false);
  };

  const locate = () =>
    run(async () => {
      const path = await pickPath({ directory: true });
      if (path) await backend.relocateProject(project.id, path);
    });

  const switchAccount = async () => {
    setSwitching(true);
    await run(async () => {
      await backend.switchProject(project.id);
      if (suggestion)
        notify({ text: t("projectSwitched", { name: project.name, account: suggestion.name }) });
    });
    setSwitching(false);
  };

  return (
    <li ref={row} className="project" data-item="project" data-id={project.id}>
      {reorder && (
        <Grip name={project.name} {...reorder} />
      )}
      <div className="project-name">
        <h2>
          {project.pinned && <Pin aria-label={t("pinned")} />}
          {project.name}
        </h2>
        <p title={shown(project.path)}>{shown(project.path)}</p>
        {missing && (
          <div className="suggestion">
            <span>{t("folderGone")}</span>
            <button className="button small" onClick={locate}>
              {t("locate")}
            </button>
          </div>
        )}
        {expected && account && !missing && !suggestion && (
          <div className="suggestion">
            <span>{t("wrongAccount", { name: expected.name })}</span>
            <button
              className="button small"
              onClick={() => run(() => backend.assignProject(project.id, expected.id))}
            >
              {t("useInstead", { name: expected.name })}
            </button>
          </div>
        )}
        {suggestion && account && !missing && (
          <div className="suggestion">
            <span>{t("switchLow", { name: account.name })}</span>
            <button className="button small" disabled={!ready || switching} onClick={switchAccount}>
              {switching ? t("switching") : t("switchTo", { name: suggestion.name })}
            </button>
          </div>
        )}
      </div>
      <div className="picker" data-color={account?.color}>
        <select
          aria-label={t("accountFor", { name: project.name })}
          value={account?.id ?? ""}
          onPointerDown={() => setChoosing(true)}
          onKeyDown={() => setChoosing(true)}
          onBlur={() => setChoosing(false)}
          disabled={accounts.length === 0}
          onChange={(event) => {
            setChoosing(false);
            run(() => backend.assignProject(project.id, event.target.value));
          }}
        >
          {!account && (
            <option value="" disabled>
              {t("chooseAccount")}
            </option>
          )}
          {accounts.map((a) => (
            // Stays listed for the project that uses it.
            <option key={a.id} value={a.id} disabled={a.paused && a.id !== project.accountId}>
              {label(a)}
            </option>
          ))}
        </select>
      </div>
      <button
        className="button primary"
        disabled={!ready || !account || opening || missing}
        onClick={open}
      >
        <SquareTerminal />
        {t("open")}
      </button>
      <Menu
        label={t("projectActions", { name: project.name })}
        area={row}
        items={[
          {
            label: t("openInTerminal"),
            icon: <SquareTerminal />,
            disabled: !ready || !account || opening,
            onSelect: open,
          },
          resumable && {
            label: t("resume"),
            icon: <History />,
            disabled: !ready || opening,
            onSelect: () => launch(() => backend.resumeProject(project.id)),
          },
          hasBrowser && !isRemote(project.path) && {
            label: t("openInWeb"),
            icon: <Globe />,
            disabled: !ready || !account || opening || missing,
            onSelect: openInWeb,
          },
          canOpenApp && !onSsh(project.path) && {
            label: t("openAccountApp"),
            icon: <AppWindow />,
            disabled: !account || opening,
            onSelect: openApp,
          },
          {
            label: t("startOptions"),
            icon: <SlidersHorizontal />,
            disabled: !account,
            onSelect: () => setStarting(true),
          },
          { label: t("rename"), icon: <Pencil />, onSelect: () => setRenaming(true) },
          {
            label: t(project.pinned ? "unpin" : "pin"),
            icon: project.pinned ? <PinOff /> : <Pin />,
            onSelect: () =>
              run(() => backend.editProject(project.id, project.name, !project.pinned)),
          },
          ...(onSsh(project.path) ? [] : editors).map(({ id, label }) => ({
            label: t("openInEditor", { name: label }),
            icon: <CodeXml />,
            disabled: missing,
            onSelect: () => run(() => backend.openInEditor(project.id, id)),
          })),
          !onSsh(project.path) && {
            label: t("openInFiles"),
            icon: <FolderOpen />,
            onSelect: () => run(() => backend.openFolder(project.id)),
          },
          {
            label: t("copyPath"),
            icon: <Copy />,
            onSelect: () => onCopy(project.path, t("pathCopied")),
          },
          {
            label: t("removeFromList"),
            icon: <X />,
            danger: true,
            onSelect: () => run(async () => onRemoved(await backend.removeProject(project.id))),
          },
        ]}
      />
      {starting && account && (
        <StartDialog
          project={project}
          accountId={account.id}
          onClose={() => setStarting(false)}
        />
      )}
      {renaming && <RenameDialog project={project} run={run} onClose={() => setRenaming(false)} />}
    </li>
  );
}

function StartDialog({
  project,
  accountId,
  onClose,
}: {
  project: Project;
  accountId: string;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [models, setModels] = useState<Model[] | null>(null);
  const [model, setModel] = useState(project.model);
  const [mode, setMode] = useState(project.mode);
  const [args, setArgs] = useState(project.args);
  const notify = useContext(Notify);
  const [problem, setProblem] = useState<Problem | null>(null);
  useEffect(() => {
    backend.listModels(accountId).then(setModels, (error) => setProblem(toProblem(error)));
  }, [accountId]);
  // Chosen for another account, or gone since.
  const missing = model && models && !models.some((m) => m.id === model.id);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    try {
      await backend.setProjectStart(project.id, { model, mode, args });
      onClose();
      notify({ text: t("saved") });
    } catch (error) {
      setProblem(toProblem(error));
    }
  };
  return (
    <Dialog title={t("startTitle", { name: project.name })} onClose={onClose}>
      {problem && <ProblemNote problem={problem} />}
      <form onSubmit={save}>
        <small>{t("startHint")}</small>
        <label className="row">
          {t("model")}
          <select
            value={model?.id ?? ""}
            disabled={!models}
            onChange={(event) =>
              setModel(models?.find((m) => m.id === event.target.value) ?? null)
            }
          >
            <option value="">{models || problem ? t("modelDefault") : t("loading")}</option>
            {model && (missing || !models) && (
              <option value={model.id}>
                {missing ? t("modelMissing", { name: model.name }) : model.name}
              </option>
            )}
            {models?.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="row">
          {t("permissionMode")}
          <select
            value={mode ?? ""}
            onChange={(event) => setMode((event.target.value || null) as PermissionMode | null)}
          >
            <option value="">{t("modelDefault")}</option>
            <option value="plan">{t("modePlan")}</option>
            <option value="accept-edits">{t("modeEdits")}</option>
            <option value="auto">{t("modeAuto")}</option>
          </select>
        </label>
        <label className="field">
          {t("moreArgs")}
          <input
            spellCheck={false}
            maxLength={1000}
            value={args}
            onChange={(event) => setArgs(event.target.value)}
          />
          <small>{t("moreArgsHint")}</small>
        </label>
        <footer>
          <button type="button" className="button" onClick={onClose}>
            {t("cancel")}
          </button>
          <button className="button primary">{t("save")}</button>
        </footer>
      </form>
    </Dialog>
  );
}

function RenameDialog({
  project,
  run,
  onClose,
}: {
  project: Project;
  run: (action: () => Promise<unknown>) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(project.name);
  const save = (event: FormEvent) => {
    event.preventDefault();
    onClose();
    run(() => backend.editProject(project.id, name, project.pinned));
  };
  return (
    <Dialog title={t("rename")} onClose={onClose}>
      <form onSubmit={save}>
        <label className="field">
          {t("name")}
          <input
            data-autofocus
            maxLength={80}
            value={name}
            onFocus={(event) => event.target.select()}
            onChange={(event) => setName(event.target.value)}
          />
          <small>{t("renameHint")}</small>
        </label>
        <footer>
          <button type="button" className="button" onClick={onClose}>
            {t("cancel")}
          </button>
          <button className="button primary">{t("save")}</button>
        </footer>
      </form>
    </Dialog>
  );
}
