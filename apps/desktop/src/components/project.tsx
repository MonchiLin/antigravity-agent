import { Button, Dialog, IconButton, type MenuItem, Note, Select, Switch, TextField } from "@antigravity-agent/ui";
import { open as pickPath } from "@tauri-apps/plugin-dialog";
import {
  AppWindow,
  CodeXml,
  Copy,
  FolderOpen,
  FolderPlus,
  Globe,
  Pencil,
  Pin,
  PinOff,
  ScrollText,
  SlidersHorizontal,
  SquareTerminal,
  X,
} from "lucide-react";
import { type FormEvent, useContext, useEffect, useId, useState } from "react";
import {
  backend,
  isRemote,
  type Effort,
  type Model,
  onSsh,
  type PermissionMode,
  type Problem,
  type Project,
  toProblem,
} from "../backend";
import { useI18n } from "../i18n";
import { usePrivate } from "../privacy";
import { percent, tightest } from "../quota";
import { useShell } from "../shell";
import { RulesDialog } from "./RulesDialog";
import { Notify, ProblemNote } from "./ui";

/** Chooses the project's account, with what each one has left. */
export function AccountPicker({ project }: { project: Project }) {
  const { t } = useI18n();
  const { accounts, run } = useShell();
  const account = accounts.find((a) => a.id === project.accountId);
  const left = (a: (typeof accounts)[number]) =>
    a.paused || a.problem ? undefined : tightest(a.quota)?.bucket.remaining;
  const most = Math.max(...accounts.map((a) => left(a) ?? 0));
  const compared = accounts.filter((a) => left(a) !== undefined).length > 1;
  return (
      <Select
        label={t("account")}
        aria-label={t("accountFor", { name: project.name })}
        value={account?.id ?? ""}
        disabled={accounts.length === 0}
        onChange={(event) => run(() => backend.assignProject(project.id, event.target.value))}
      >
        {!account && (
          <option value="" disabled>
            {t("chooseAccount")}
          </option>
        )}
        {accounts.map((a) => {
          const remaining = left(a);
          return (
            // Stays listed for the project that uses it.
            <option key={a.id} value={a.id} disabled={a.paused && a.id !== project.accountId}>
              {a.paused
                ? `${a.name} (${t("paused")})`
                : remaining === undefined
                  ? a.name
                  : t(compared && remaining === most ? "mostLeft" : "someLeft", {
                      name: a.name,
                      percent: percent(remaining),
                    })}
            </option>
          );
        })}
      </Select>
  );
}

/** Something about the project that needs the user, with the way to solve it. */
export function ProjectNotes({ project }: { project: Project }) {
  const { t } = useI18n();
  const notify = useContext(Notify);
  const { accounts, state, ready, run } = useShell();
  const [switching, setSwitching] = useState(false);
  const account = accounts.find((a) => a.id === project.accountId);
  const expected = accounts.find((a) => a.id === state.expected[project.id]);
  const other = accounts.find((a) => a.id === state.suggestions[project.id]);

  if (state.missing.includes(project.id)) {
    const locate = () =>
      run(async () => {
        const path = await pickPath({ directory: true });
        if (path) await backend.relocateProject(project.id, path);
      });
    return (
      <Note
        kind="care"
        action={
        <Button small onClick={locate}>
          {t("locate")}
        </Button>
        }
      >
        {t("folderGone")}
      </Note>
    );
  }
  if (other && account) {
    const move = async () => {
      setSwitching(true);
      await run(async () => {
        await backend.switchProject(project.id);
        notify({ text: t("projectSwitched", { name: project.name, account: other.name }) });
      });
      setSwitching(false);
    };
    return (
      <Note
        kind="care"
        action={
        <Button small disabled={!ready} busy={switching} onClick={move}>
          {t("switchTo", { name: other.name })}
        </Button>
        }
      >
        {t("switchLow", { name: account.name })}
      </Note>
    );
  }
  if (expected && account) {
    return (
      <Note
        kind="care"
        action={
        <Button small onClick={() => run(() => backend.assignProject(project.id, expected.id))}>
          {t("useInstead", { name: expected.name })}
        </Button>
        }
      >
        {t("wrongAccount", { name: expected.name })}
      </Note>
    );
  }
  return null;
}

/** The project's other actions, and the windows some of them open. */
export function useProjectMenu(project: Project) {
  const { t } = useI18n();
  const notify = useContext(Notify);
  const { accounts, state, editors, ready, run, copy, remove } = useShell();
  const [window, setWindow] = useState<"start" | "rename" | "rules" | null>(null);
  const account = accounts.find((a) => a.id === project.accountId);
  const missing = state.missing.includes(project.id);

  // The app has no supported way to be told which folder to open.
  const openApp = () =>
    run(async () => {
      if (!account) return;
      await backend.openApp(account.id);
      await backend.copyText(project.path);
      notify({ text: t("appOpenedFor") });
    });
  const openInWeb = () =>
    run(async () => {
      await backend.openInBrowser(project.id);
      notify({ text: t("openedInWeb") });
    });

  const items: (MenuItem | false | null)[] = [
    state.hasBrowser &&
      !isRemote(project.path) && {
        label: t("openInWeb"),
        icon: <Globe />,
        disabled: !ready || !account || missing,
        onSelect: openInWeb,
      },
    state.app !== null &&
      !onSsh(project.path) && {
        label: t("openAccountApp"),
        icon: <AppWindow />,
        disabled: !account,
        onSelect: openApp,
      },
    ...(onSsh(project.path) ? [] : editors).map(({ id, label }) => ({
      label: t("openInEditor", { name: label }),
      icon: <CodeXml />,
      disabled: missing,
      onSelect: () => run(() => backend.openInEditor(project.id, id)),
    })),
    !isRemote(project.path) && {
      label: t("openShell"),
      icon: <SquareTerminal />,
      disabled: missing,
      onSelect: () => run(() => backend.openShell(project.id)),
    },
    !onSsh(project.path) && {
      label: t("openInFiles"),
      icon: <FolderOpen />,
      onSelect: () => run(() => backend.openFolder(project.id)),
    },
    { label: t("copyPath"), icon: <Copy />, onSelect: () => copy(project.path, t("pathCopied")) },
    {
      label: t("startOptions"),
      icon: <SlidersHorizontal />,
      disabled: !account,
      onSelect: () => setWindow("start"),
    },
    // Those of another computer aren't read from here.
    !isRemote(project.path) && {
      label: t("rulesEdit"),
      icon: <ScrollText />,
      disabled: state.missing.includes(project.id),
      onSelect: () => setWindow("rules"),
    },
    { label: t("rename"), icon: <Pencil />, onSelect: () => setWindow("rename") },
    {
      label: t(project.pinned ? "unpin" : "pin"),
      icon: project.pinned ? <PinOff /> : <Pin />,
      onSelect: () => run(() => backend.editProject(project.id, project.name, !project.pinned)),
    },
    {
      label: t("removeFromList"),
      icon: <X />,
      danger: true,
      onSelect: () => remove(project),
    },
  ];
  const close = () => setWindow(null);
  const windows = (
    <>
      {window === "start" && account && (
        <StartDialog project={project} accountId={account.id} onClose={close} />
      )}
      {window === "rules" && <RulesDialog id={project.id} name={project.name} onClose={close} />}
      {window === "rename" && <RenameDialog project={project} run={run} onClose={close} />}
    </>
  );
  return { items, windows, change: () => setWindow("start") };
}

const COMPACT_AT = [30, 50, 70, 80, 90];
const EFFORTS: Effort[] = ["low", "medium", "high"];
export const EFFORT = { low: "effortLow", medium: "effortMedium", high: "effortHigh" } as const;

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
  const [effort, setEffort] = useState(project.effort);
  const [remoteControl, setRemoteControl] = useState(project.remoteControl);
  const [agents, setAgents] = useState<{ name: string; about: string }[] | null>(null);
  const [agent, setAgent] = useState(project.agent);
  const [compactAt, setCompactAt] = useState(project.compactAt);
  const [sandbox, setSandbox] = useState(project.sandbox);
  const [moreFolders, setMoreFolders] = useState(project.moreFolders);
  const [args, setArgs] = useState(project.args);
  const shown = usePrivate();
  const notify = useContext(Notify);
  const [problem, setProblem] = useState<Problem | null>(null);
  const form = useId();
  useEffect(() => {
    backend.listModels(accountId).then(setModels, (error) => setProblem(toProblem(error)));
  }, [accountId]);
  useEffect(() => {
    backend.listAgents(project.id).then(setAgents, () => setAgents([]));
  }, [project.id]);
  // Chosen for another account, or gone since.
  const missing = model && models && !models.some((m) => m.id === model.id);
  const addFolder = async () => {
    const path = await pickPath({ directory: true });
    if (path && !moreFolders.includes(path)) setMoreFolders([...moreFolders, path]);
  };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    try {
      await backend.setProjectStart(project.id, {
        model,
        mode,
        effort: model ? null : effort,
        remoteControl,
        compactAt,
        agent,
        sandbox,
        moreFolders,
        args,
      });
      onClose();
      notify({ text: t("saved") });
    } catch (error) {
      setProblem(toProblem(error));
    }
  };
  return (
    <Dialog
      title={t("startTitle", { name: project.name })}
      close={t("close")}
      onClose={onClose}
      actions={
        <>
          <Button onClick={onClose}>{t("cancel")}</Button>
          <Button type="submit" form={form} kind="main">
            {t("save")}
          </Button>
        </>
      }
    >
      {problem && <ProblemNote problem={problem} />}
      <p>{t("startHint")}</p>
      <form id={form} className="dialog-form" onSubmit={save}>
        <Select
          label={t("model")}
          value={model?.id ?? ""}
          disabled={!models}
          onChange={(event) => setModel(models?.find((m) => m.id === event.target.value) ?? null)}
        >
          <option value="">{models || problem ? t("modelDefault") : t("loading")}</option>
          {model && (missing || !models) && (
            <option value={model.id}>{missing ? t("modelMissing", { name: model.name }) : model.name}</option>
          )}
          {models?.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </Select>
        {!model && (
          <Select
            label={t("effort")}
            hint={t("effortHint")}
            value={effort ?? ""}
            onChange={(event) => setEffort((event.target.value || null) as Effort | null)}
          >
            <option value="">{t("modelDefault")}</option>
            {EFFORTS.map((id) => (
              <option key={id} value={id}>
                {t(EFFORT[id])}
              </option>
            ))}
          </Select>
        )}
        <Select
          label={t("permissionMode")}
          value={mode ?? ""}
          onChange={(event) => setMode((event.target.value || null) as PermissionMode | null)}
        >
          <option value="">{t("modelDefault")}</option>
          <option value="plan">{t("modePlan")}</option>
          <option value="accept-edits">{t("modeEdits")}</option>
          <option value="auto">{t("modeAuto")}</option>
        </Select>
        {agents && (agents.length > 0 || agent) && (
          <Select
            label={t("agent")}
            hint={agents.find((a) => a.name === agent)?.about ?? t("agentHint")}
            value={agent ?? ""}
            onChange={(event) => setAgent(event.target.value || null)}
          >
            <option value="">{t("modelDefault")}</option>
            {agent && !agents.some((a) => a.name === agent) && (
              <option value={agent}>{t("agentMissing", { name: agent })}</option>
            )}
            {agents.map(({ name }) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </Select>
        )}
        <Select
          label={t("compactAt")}
          hint={t("compactAtHint")}
          value={compactAt ?? ""}
          onChange={(event) => setCompactAt(event.target.value ? Number(event.target.value) : null)}
        >
          <option value="">{t("modelDefault")}</option>
          {/* One from a backup may be another number. */}
          {[...new Set([...COMPACT_AT, ...(compactAt === null ? [] : [compactAt])])]
            .sort((a, b) => a - b)
            .map((n) => (
              <option key={n} value={n}>
                {t("compactAtPart", { percent: n })}
              </option>
            ))}
        </Select>
        <Switch label={t("sandbox")} hint={t("sandboxHint")} checked={sandbox} onChange={setSandbox} />
        {/* Those of another computer can't be chosen here, only removed. */}
        {(!isRemote(project.path) || moreFolders.length > 0) && (
          <div className="more-folders" role="group" aria-label={t("moreFolders")}>
            <span>
              {t("moreFolders")}
              <small>{t("moreFoldersHint")}</small>
            </span>
            {moreFolders.map((folder) => (
              <div key={folder}>
                <span title={shown(folder)}>{shown(folder)}</span>
                <IconButton
                  small
                  name={t("removeFolder", { name: shown(folder) })}
                  onClick={() => setMoreFolders(moreFolders.filter((f) => f !== folder))}
                >
                  <X />
                </IconButton>
              </div>
            ))}
            <Button small icon={<FolderPlus />} onClick={addFolder}>
              {t("addProject")}
            </Button>
          </div>
        )}
        <Switch
          label={t("remoteControl")}
          hint={t("remoteControlHint")}
          checked={remoteControl}
          onChange={setRemoteControl}
        />
        <TextField
          label={t("moreArgs")}
          hint={t("moreArgsHint")}
          maxLength={1000}
          value={args}
          onChange={(event) => setArgs(event.target.value)}
        />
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
  const form = useId();
  const save = (event: FormEvent) => {
    event.preventDefault();
    onClose();
    run(() => backend.editProject(project.id, name, project.pinned));
  };
  return (
    <Dialog
      title={t("rename")}
      close={t("close")}
      onClose={onClose}
      actions={
        <>
          <Button onClick={onClose}>{t("cancel")}</Button>
          <Button type="submit" form={form} kind="main">
            {t("save")}
          </Button>
        </>
      }
    >
      <form id={form} onSubmit={save}>
        <TextField
          data-autofocus=""
          label={t("name")}
          hint={t("renameHint")}
          maxLength={80}
          value={name}
          onFocus={(event) => event.target.select()}
          onChange={(event) => setName(event.target.value)}
        />
      </form>
    </Dialog>
  );
}
