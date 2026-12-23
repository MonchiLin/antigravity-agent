import { open as pickPath } from "@tauri-apps/plugin-dialog";
import { FolderPlus, X } from "lucide-react";
import { type FormEvent, useContext, useEffect, useState } from "react";
import { type Account, type AccountEdit, backend, type McpServer, type Problem, toProblem } from "../backend";
import { useI18n } from "../i18n";
import { Privacy, usePrivate } from "../privacy";
import { Check, Dialog, Notify, ProblemNote } from "./ui";

/** In the order of the colours in styles.css. */
const COLORS = ["color0", "color1", "color2", "color3", "color4", "color5"] as const;

export function AccountDialog({
  account,
  others,
  onClose,
  onSignIn,
}: {
  account: Account;
  /** Accounts whose options can be taken over. */
  others: Account[];
  onClose: () => void;
  onSignIn: () => void;
}) {
  const { t } = useI18n();
  const shown = usePrivate();
  const hidden = useContext(Privacy);
  const notify = useContext(Notify);
  const [edit, setEdit] = useState<AccountEdit>({
    name: account.name,
    color: account.color,
    note: account.note,
    shareDevConfig: account.shareDevConfig,
    shareSsh: account.shareSsh,
    shareSkills: account.shareSkills,
    sharePlugins: account.sharePlugins,
    sharedMcp: account.sharedMcp,
    gitName: account.gitName,
    gitEmail: account.gitEmail,
    sshKey: account.sshKey,
    proxy: account.proxy,
    folders: account.folders,
  });
  const change = (next: Partial<AccountEdit>) => setEdit((edit) => ({ ...edit, ...next }));
  const [removing, setRemoving] = useState(false);
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

  const [servers, setServers] = useState<McpServer[]>([]);
  useEffect(() => {
    backend.listMcpServers(account.id).then(setServers, (error) => setProblem(toProblem(error)));
  }, [account.id]);

  const attempt = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setProblem(null);
    try {
      await action();
      onClose();
      notify({ text: done });
    } catch (error) {
      setProblem(toProblem(error));
      setBusy(false);
    }
  };

  if (removing) {
    return (
      // A window of its own, so that the focus starts on Cancel.
      <Dialog key="remove" title={t("removeAccountAsk", { name: account.name })} busy={busy} onClose={onClose}>
        {problem && <ProblemNote problem={problem} />}
        <p>{t("removeAccountHint")}</p>
        <footer>
          <button className="button" disabled={busy} data-autofocus onClick={() => setRemoving(false)}>
            {t("cancel")}
          </button>
          <button
            className="button danger"
            disabled={busy}
            onClick={() => attempt(
                () => backend.removeAccount(account.id),
                t("accountRemoved", { name: account.name }),
              )}
          >
            {t("removeAccount")}
          </button>
        </footer>
      </Dialog>
    );
  }

  const addFolder = async () => {
    const path = await pickPath({ directory: true });
    if (path && !edit.folders.includes(path)) change({ folders: [...edit.folders, path] });
  };
  const chooseKey = async () => {
    const path = await pickPath({ multiple: false });
    if (path) change({ sshKey: path });
  };

  const save = (event: FormEvent) => {
    event.preventDefault();
    attempt(() => backend.editAccount(account.id, edit), t("saved"));
  };

  return (
    <Dialog title={account.email ? shown(account.email) : account.name} busy={busy} onClose={onClose}>
      {problem && <ProblemNote problem={problem} />}
      <form onSubmit={save}>
        <label className="field">
          {t("name")}
          <input
            required
            maxLength={40}
            value={edit.name}
            onChange={(event) => change({ name: event.target.value })}
          />
        </label>
        <fieldset className="colors">
          <legend>{t("color")}</legend>
          {COLORS.map((label, color) => (
            <input
              key={label}
              type="radio"
              name="color"
              data-color={color}
              title={t(label)}
              aria-label={t(label)}
              checked={edit.color === color}
              onChange={() => change({ color })}
            />
          ))}
        </fieldset>
        <label className="field">
          {t("note")}
          <textarea
            rows={2}
            maxLength={200}
            value={edit.note}
            placeholder={t("notePlaceholder")}
            onChange={(event) => change({ note: event.target.value })}
          />
        </label>
        {others.length > 0 && (
          <label className="row">
            <div>
              {t("copyFrom")}
              <small className="wrap">{t("copyFromHint")}</small>
            </div>
            <select
              value={source}
              onChange={(event) => {
                setSource(event.target.value);
                const other = others.find((a) => a.id === event.target.value);
                if (!other) return;
                // The Git identity stays: it says who this account is.
                change({
                  shareDevConfig: other.shareDevConfig,
                  shareSsh: other.shareSsh,
                  shareSkills: other.shareSkills,
                  sharePlugins: other.sharePlugins,
                  sharedMcp: other.sharedMcp.filter((name) =>
                    servers.some((server) => server.name === name && !server.taken),
                  ),
                });
              }}
            >
              <option value="" disabled>
                {t("copyFromChoose")}
              </option>
              {others.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        <Check
          label={t("shareDev")}
          hint={t("shareDevHint")}
          checked={edit.shareDevConfig}
          onChange={(shareDevConfig) => change({ shareDevConfig })}
        />
        <fieldset>
          <legend>{t("accountFolders")}</legend>
          <small>{t("accountFoldersHint")}</small>
          {edit.folders.map((folder) => (
            <div className="row" key={folder}>
              <div>
                <small title={shown(folder)}>{shown(folder)}</small>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label={t("removeFolder", { name: shown(folder) })}
                onClick={() => change({ folders: edit.folders.filter((f) => f !== folder) })}
              >
                <X />
              </button>
            </div>
          ))}
          <div>
            <button type="button" className="button" onClick={addFolder}>
              <FolderPlus />
              {t("addProject")}
            </button>
          </div>
        </fieldset>
        <label className="field">
          {t("proxy")}
          <input
            // Addresses can hold a password.
            type={hidden ? "password" : "text"}
            autoComplete="off"
            spellCheck={false}
            maxLength={500}
            placeholder="http://127.0.0.1:7890"
            value={edit.proxy}
            onChange={(event) => change({ proxy: event.target.value })}
          />
          <small>{t("proxyHint")}</small>
        </label>
        <fieldset>
          <legend>{t("gitIdentity")}</legend>
          <small>{t("gitIdentityHint")}</small>
          <input
            aria-label={t("gitName")}
            placeholder={t("gitName")}
            maxLength={100}
            value={edit.gitName}
            onChange={(event) => change({ gitName: event.target.value })}
          />
          <input
            aria-label={t("gitEmail")}
            placeholder={t("gitEmail")}
            // Typed text can't be replaced, so it is shown as dots instead.
            type={hidden ? "password" : "email"}
            autoComplete="off"
            maxLength={200}
            value={edit.gitEmail}
            onChange={(event) => change({ gitEmail: event.target.value })}
          />
          <div className="row">
            <div>
              {t("sshKey")}
              <small title={shown(edit.sshKey ?? "")}>
                {edit.sshKey ? shown(edit.sshKey) : t("sshKeyOwn")}
              </small>
            </div>
            {edit.sshKey && (
              <button type="button" className="button" onClick={() => change({ sshKey: null })}>
                {t("clear")}
              </button>
            )}
            <button type="button" className="button" onClick={chooseKey}>
              {t("choose")}
            </button>
          </div>
        </fieldset>
        <Check
          label={t("shareSkills")}
          hint={t("shareSkillsHint")}
          checked={edit.shareSkills}
          onChange={(shareSkills) => change({ shareSkills })}
        />
        <Check
          label={t("sharePlugins")}
          hint={t("sharePluginsHint")}
          checked={edit.sharePlugins}
          onChange={(sharePlugins) => change({ sharePlugins })}
        />
        {servers.length > 0 && (
          <fieldset>
            <legend>{t("shareMcp")}</legend>
            <small>{t("shareMcpHint")}</small>
            {servers.map(({ name, remote, mayHaveSecrets, taken }) => (
              <Check
                key={name}
                label={name}
                hint={[
                  t(remote ? "mcpRemote" : "mcpLocal"),
                  taken && t("mcpTaken"),
                  mayHaveSecrets && t("mcpSecrets"),
                ]
                  .filter(Boolean)
                  .join(" · ")}
                disabled={taken}
                checked={edit.sharedMcp.includes(name)}
                onChange={(on) =>
                  change({
                    sharedMcp: on
                      ? [...edit.sharedMcp, name]
                      : edit.sharedMcp.filter((other) => other !== name),
                  })
                }
              />
            ))}
          </fieldset>
        )}
        <Check
          label={t("shareSsh")}
          hint={t("shareSshHint")}
          checked={edit.shareSsh}
          onChange={(shareSsh) => change({ shareSsh })}
        />
        <div className="actions">
          <button type="button" className="button" disabled={busy} onClick={onSignIn}>
            {t("signInAgain")}
          </button>
          <button
            type="button"
            className="button danger"
            disabled={busy}
            onClick={() => {
              setProblem(null);
              setRemoving(true);
            }}
          >
            {t("removeAccount")}
          </button>
        </div>
        <footer>
          <button type="button" className="button" disabled={busy} onClick={onClose}>
            {t("cancel")}
          </button>
          <button className="button primary" disabled={busy || !edit.name.trim()}>
            {t("save")}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}
