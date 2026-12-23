import { open as pickPath } from "@tauri-apps/plugin-dialog";
import { FolderPlus, X } from "lucide-react";
import { useContext, useEffect, useState } from "react";
import {
  type Account,
  type AccountEdit,
  backend,
  type McpServer,
  type Problem,
  toProblem,
} from "../backend";
import { useI18n } from "../i18n";
import { Privacy, usePrivate } from "../privacy";
import { useShell } from "../shell";
import { allTags, TagField } from "./Tags";
import { Dialog, Notify, ProblemNote, SavedText, Setting, Toggle } from "./ui";

/** In the order of the colours in styles.css. */
const COLORS = ["color0", "color1", "color2", "color3", "color4", "color5"] as const;

/** What `editAccount` takes, as it is now. */
export const editOf = (account: Account): AccountEdit => ({
  name: account.name,
  color: account.color,
  note: account.note,
  tags: account.tags,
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

/** What can be chosen for an account. Everything is saved at once. */
export function AccountOptions({ account }: { account: Account }) {
  const { t } = useI18n();
  const shown = usePrivate();
  const hidden = useContext(Privacy);
  const notify = useContext(Notify);
  const { accounts, go, signIn } = useShell();
  const others = accounts.filter((a) => a.id !== account.id);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [removing, setRemoving] = useState(false);
  const [servers, setServers] = useState<McpServer[]>([]);
  useEffect(() => {
    backend.listMcpServers(account.id).then(setServers, (error) => setProblem(toProblem(error)));
  }, [account.id]);

  const change = async (next: Partial<AccountEdit>, done?: string) => {
    setProblem(null);
    try {
      await backend.editAccount(account.id, { ...editOf(account), ...next });
      if (done) notify({ text: done });
    } catch (error) {
      setProblem(toProblem(error));
    }
  };
  const saved = t("saved");

  const copyFrom = (id: string) => {
    const other = others.find((a) => a.id === id);
    if (!other) return;
    // The Git identity stays: it says who this account is.
    change(
      {
        shareDevConfig: other.shareDevConfig,
        shareSsh: other.shareSsh,
        shareSkills: other.shareSkills,
        sharePlugins: other.sharePlugins,
        sharedMcp: other.sharedMcp.filter((name) =>
          servers.some((server) => server.name === name && !server.taken),
        ),
      },
      t("copiedFrom", { name: other.name }),
    );
  };
  const addFolder = async () => {
    const path = await pickPath({ directory: true });
    if (path && !account.folders.includes(path)) change({ folders: [...account.folders, path] });
  };
  const chooseKey = async () => {
    const path = await pickPath({ multiple: false });
    if (path) change({ sshKey: path });
  };

  return (
    <div className="part">
      {problem && <ProblemNote problem={problem} onDismiss={() => setProblem(null)} />}
      <section className="card">
        <h2>{t("optionsLook")}</h2>
        <Setting label={t("name")}>
          <SavedText
            aria-label={t("name")}
            required
            maxLength={40}
            value={account.name}
            onSave={(name) => change({ name }, saved)}
          />
        </Setting>
        <div className="setting">
          <span id="color-label">{t("color")}</span>
          <div className="colors" role="radiogroup" aria-labelledby="color-label">
            {COLORS.map((label, color) => (
              <input
                key={label}
                type="radio"
                name="color"
                data-color={color}
                title={t(label)}
                aria-label={t(label)}
                checked={account.color === color}
                onChange={() => change({ color })}
              />
            ))}
          </div>
        </div>
        <Setting label={t("tags")} hint={t("tagsHint")}>
          <TagField
            value={account.tags}
            known={allTags(accounts)}
            onChange={(tags) => change({ tags })}
          />
        </Setting>
        <Setting label={t("note")} hint={t("notePlaceholder")}>
          <SavedText
            aria-label={t("note")}
            lines={2}
            maxLength={200}
            value={account.note}
            onSave={(note) => change({ note }, saved)}
          />
        </Setting>
      </section>

      <section className="card">
        <h2>{t("optionsShare")}</h2>
        {others.length > 0 && (
          <Setting label={t("copyFrom")} hint={t("copyFromHint")}>
            <select
              aria-label={t("copyFrom")}
              value=""
              onChange={(event) => copyFrom(event.target.value)}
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
          </Setting>
        )}
        <Toggle
          label={t("shareSkills")}
          hint={t("shareSkillsHint")}
          checked={account.shareSkills}
          onChange={(shareSkills) => change({ shareSkills })}
        />
        <Toggle
          label={t("sharePlugins")}
          hint={t("sharePluginsHint")}
          checked={account.sharePlugins}
          onChange={(sharePlugins) => change({ sharePlugins })}
        />
        <Toggle
          label={t("shareDev")}
          hint={t("shareDevHint")}
          checked={account.shareDevConfig}
          onChange={(shareDevConfig) => change({ shareDevConfig })}
        />
        <Toggle
          label={t("shareSsh")}
          hint={t("shareSshHint")}
          checked={account.shareSsh}
          onChange={(shareSsh) => change({ shareSsh })}
        />
      </section>

      {servers.length > 0 && (
        <section className="card">
          <h2>{t("shareMcp")}</h2>
          <p className="muted">{t("shareMcpHint")}</p>
          {servers.map(({ name, remote, mayHaveSecrets, taken }) => (
            <Toggle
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
              checked={account.sharedMcp.includes(name)}
              onChange={(on) =>
                change({
                  sharedMcp: on
                    ? [...account.sharedMcp, name]
                    : account.sharedMcp.filter((other) => other !== name),
                })
              }
            />
          ))}
        </section>
      )}

      <section className="card">
        <h2>{t("gitIdentity")}</h2>
        <p className="muted">{t("gitIdentityHint")}</p>
        <Setting label={t("gitName")}>
          <SavedText
            aria-label={t("gitName")}
            maxLength={100}
            value={account.gitName}
            onSave={(gitName) => change({ gitName }, saved)}
          />
        </Setting>
        <Setting label={t("gitEmail")}>
          <SavedText
            aria-label={t("gitEmail")}
            // Typed text can't be replaced, so it is shown as dots instead.
            type={hidden ? "password" : "text"}
            maxLength={200}
            value={account.gitEmail}
            onSave={(gitEmail) => change({ gitEmail }, saved)}
          />
        </Setting>
        <Setting
          label={t("sshKey")}
          hint={account.sshKey ? shown(account.sshKey) : t("sshKeyOwn")}
        >
          <span className="actions">
            {account.sshKey && (
              <button className="button" onClick={() => change({ sshKey: null })}>
                {t("clear")}
              </button>
            )}
            <button className="button" onClick={chooseKey}>
              {t("choose")}
            </button>
          </span>
        </Setting>
      </section>

      <section className="card">
        <h2>{t("optionsPlaces")}</h2>
        <Setting label={t("proxy")} hint={t("proxyHint")}>
          <SavedText
            aria-label={t("proxy")}
            // Addresses can hold a password.
            type={hidden ? "password" : "text"}
            maxLength={500}
            placeholder="http://127.0.0.1:7890"
            value={account.proxy}
            onSave={(proxy) => change({ proxy }, saved)}
          />
        </Setting>
        <Setting label={t("accountFolders")} hint={t("accountFoldersHint")}>
          <button className="button" onClick={addFolder}>
            <FolderPlus />
            {t("addProject")}
          </button>
        </Setting>
        {account.folders.map((folder) => (
          <div className="setting folder" key={folder}>
            <span title={shown(folder)}>{shown(folder)}</span>
            <button
              className="icon-button"
              title={t("remove")}
              aria-label={t("removeFolder", { name: shown(folder) })}
              onClick={() => change({ folders: account.folders.filter((f) => f !== folder) })}
            >
              <X />
            </button>
          </div>
        ))}
      </section>

      <section className="card">
        <h2>{t("optionsSignIn")}</h2>
        <Setting label={t("signInAgain")} hint={t("signInAgainHint")}>
          <button className="button" onClick={() => signIn(account)}>
            {t("signInAgain")}
          </button>
        </Setting>
        <Setting label={t("removeAccount")} hint={t("removeAccountHint")}>
          <button className="button danger" onClick={() => setRemoving(true)}>
            {t("removeAccount")}
          </button>
        </Setting>
      </section>
      {removing && (
        <RemoveDialog
          account={account}
          onClose={() => setRemoving(false)}
          onRemoved={() => {
            go({ name: "accounts" });
            notify({ text: t("accountRemoved", { name: account.name }) });
          }}
        />
      )}
    </div>
  );
}

function RemoveDialog({
  account,
  onClose,
  onRemoved,
}: {
  account: Account;
  onClose: () => void;
  onRemoved: () => void;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const remove = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await backend.removeAccount(account.id);
      onRemoved();
    } catch (error) {
      setProblem(toProblem(error));
      setBusy(false);
    }
  };
  return (
    <Dialog title={t("removeAccountAsk", { name: account.name })} busy={busy} onClose={onClose}>
      {problem && <ProblemNote problem={problem} />}
      <p>{t("removeAccountHint")}</p>
      <footer>
        <button className="button" disabled={busy} data-autofocus onClick={onClose}>
          {t("cancel")}
        </button>
        <button className="button danger" disabled={busy} onClick={remove}>
          {t("removeAccount")}
        </button>
      </footer>
    </Dialog>
  );
}
