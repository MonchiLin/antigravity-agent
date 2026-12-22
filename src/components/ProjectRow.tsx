import { open as pickPath } from "@tauri-apps/plugin-dialog";
import { AppWindow, Copy, FolderOpen, History, Pencil, Pin, PinOff, SquareTerminal, X } from "lucide-react";
import { type FormEvent, useContext, useRef, useState } from "react";
import { type Account, backend, type Project, type RemovedProject } from "../backend";
import { useI18n } from "../i18n";
import { usePrivate } from "../privacy";
import { tightest } from "./AccountCard";
import { Dialog, Grip, Menu, Notify } from "./ui";

export function ProjectRow({
  project,
  accounts,
  ready,
  canOpenApp,
  resumable,
  missing,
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
  /** Its folder isn't there at the moment. */
  missing: boolean;
  /** There is a conversation to go on with. */
  resumable: boolean;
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
  const row = useRef<HTMLLIElement>(null);
  const account = accounts.find((a) => a.id === project.accountId);

  const open = () => launch(() => backend.openProject(project.id));
  const launch = async (start: () => Promise<void>) => {
    setOpening(true);
    await run(async () => {
      await start();
      notify({ text: t("projectOpened", { name: project.name }) });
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
          canOpenApp && {
            label: t("openAccountApp"),
            icon: <AppWindow />,
            disabled: !account || opening,
            onSelect: openApp,
          },
          { label: t("rename"), icon: <Pencil />, onSelect: () => setRenaming(true) },
          {
            label: t(project.pinned ? "unpin" : "pin"),
            icon: project.pinned ? <PinOff /> : <Pin />,
            onSelect: () =>
              run(() => backend.editProject(project.id, project.name, !project.pinned)),
          },
          {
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
      {renaming && <RenameDialog project={project} run={run} onClose={() => setRenaming(false)} />}
    </li>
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
