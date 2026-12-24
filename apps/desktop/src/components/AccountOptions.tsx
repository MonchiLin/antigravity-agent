import { Button, Checkbox, Dialog, Hues, IconButton, Option, Options, Select, Switch } from "@antigravity-agent/ui";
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
import { SavedField } from "./SavedField";
import { PermissionsDialog } from "./PermissionsDialog";
import { RulesDialog } from "./RulesDialog";
import { allTags, TagField } from "./Tags";
import { Notify, ProblemNote } from "./ui";

/** In the order of the colours in packages/ui. */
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
  price: account.price,
});

/** What can be chosen for an account. Everything is saved at once. */
export function AccountOptions({ account }: { account: Account }) {
  const { t } = useI18n();
  const shown = usePrivate();
  const hidden = useContext(Privacy);
  const notify = useContext(Notify);
  const { accounts, go, signIn, state } = useShell();
  const others = accounts.filter((a) => a.id !== account.id);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [removing, setRemoving] = useState(false);
  const [rules, setRules] = useState(false);
  const [permissions, setPermissions] = useState(false);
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
  const [yuan, setYuan] = useState(account.price?.yuan ?? state.settings.yuan);
  const savePrice = (text: string) => {
    if (!text) return change({ price: null }, saved);
    // Some write 19,99.
    const amount = Number(text.replace(/^[^\d]+/, "").replace(/,(\d{1,2})$/, ".$1").replace(/,/g, ""));
    if (amount > 0 && amount <= 1_000_000) change({ price: { amount, yuan } }, saved);
    else setProblem({ code: "price_invalid", detail: null });
  };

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
    <div className="options">
      {problem && <ProblemNote problem={problem} onDismiss={() => setProblem(null)} />}
      <Options title={t("optionsLook")}>
        <Option label={t("name")}>
          <SavedField
            label={t("name")}
            required
            maxLength={40}
            value={account.name}
            onSave={(name) => change({ name }, saved)}
          />
        </Option>
        <Option label={t("color")}>
          <Hues label={t("color")} value={account.color} names={COLORS.map((name) => t(name))} onChange={(color) => change({ color })} />
        </Option>
        <Option label={t("tags")} hint={t("tagsHint")}>
          <TagField
            value={account.tags}
            known={allTags(accounts)}
            onChange={(tags) => change({ tags })}
          />
        </Option>
        <Option label={t("note")} hint={t("notePlaceholder")}>
          <SavedField
            label={t("note")}
            lines={2}
            maxLength={200}
            value={account.note}
            onSave={(note) => change({ note }, saved)}
          />
        </Option>
        <Option label={t("planPrice")} hint={t("planPriceHint")}>
          <span className="plan-price">
            <SavedField
              label={t("planPrice")}
              inputMode="decimal"
              maxLength={12}
              value={account.price ? String(account.price.amount) : ""}
              onSave={savePrice}
            />
            <Select
              hideLabel
              label={t("currency")}
              value={yuan ? "yuan" : "dollar"}
              onChange={(event) => {
                const yuan = event.target.value === "yuan";
                setYuan(yuan);
                if (account.price) change({ price: { ...account.price, yuan } }, saved);
              }}
            >
              <option value="dollar">{t("dollar")}</option>
              <option value="yuan">{t("yuan")}</option>
            </Select>
          </span>
        </Option>
      </Options>

      <Options title={t("optionsShare")}>
        {others.length > 0 && (
          <Option label={t("copyFrom")} hint={t("copyFromHint")}>
            <Select
              hideLabel
              label={t("copyFrom")}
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
            </Select>
          </Option>
        )}
        <Switch
          label={t("shareSkills")}
          hint={t("shareSkillsHint")}
          checked={account.shareSkills}
          onChange={(shareSkills) => change({ shareSkills })}
        />
        <Switch
          label={t("sharePlugins")}
          hint={t("sharePluginsHint")}
          checked={account.sharePlugins}
          onChange={(sharePlugins) => change({ sharePlugins })}
        />
        <Switch
          label={t("shareDev")}
          hint={t("shareDevHint")}
          checked={account.shareDevConfig}
          onChange={(shareDevConfig) => change({ shareDevConfig })}
        />
        <Switch
          label={t("shareSsh")}
          hint={t("shareSshHint")}
          checked={account.shareSsh}
          onChange={(shareSsh) => change({ shareSsh })}
        />
      </Options>

      {servers.length > 0 && (
        <Options title={t("shareMcp")} hint={t("shareMcpHint")}>
          {servers.map(({ name, remote, mayHaveSecrets, taken }) => (
            <Switch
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
        </Options>
      )}

      <Options title={t("gitIdentity")} hint={t("gitIdentityHint")}>
        <Option label={t("gitName")}>
          <SavedField
            label={t("gitName")}
            maxLength={100}
            value={account.gitName}
            onSave={(gitName) => change({ gitName }, saved)}
          />
        </Option>
        <Option label={t("gitEmail")}>
          <SavedField
            label={t("gitEmail")}
            // Typed text can't be replaced, so it is shown as dots instead.
            type={hidden ? "password" : "text"}
            maxLength={200}
            value={account.gitEmail}
            onSave={(gitEmail) => change({ gitEmail }, saved)}
          />
        </Option>
        <Option
          label={t("sshKey")}
          hint={account.sshKey ? shown(account.sshKey) : t("sshKeyOwn")}
        >
          <>
            {account.sshKey && (
              <Button onClick={() => change({ sshKey: null })}>
                {t("clear")}
              </Button>
            )}
            <Button onClick={chooseKey}>
              {t("choose")}
            </Button>
          </>
        </Option>
      </Options>

      <Options title={t("rules")}>
        <Option label="AGENTS.md" hint={t("rulesHint")}>
          <Button onClick={() => setRules(true)}>{t("rulesEdit")}</Button>
        </Option>
        <Option label={t("permissionMode")} hint={t("permissionsHint")}>
          <Button onClick={() => setPermissions(true)}>{t("permissionsEdit")}</Button>
        </Option>
      </Options>
      {permissions && <PermissionsDialog account={account} onClose={() => setPermissions(false)} />}
      {rules && <RulesDialog account id={account.id} name={account.name} onClose={() => setRules(false)} />}

      <Options title={t("optionsPlaces")}>
        <Option label={t("proxy")} hint={t("proxyHint")}>
          <SavedField
            label={t("proxy")}
            // Addresses can hold a password.
            type={hidden ? "password" : "text"}
            maxLength={500}
            placeholder="http://127.0.0.1:7890"
            value={account.proxy}
            onSave={(proxy) => change({ proxy }, saved)}
          />
        </Option>
        <Option label={t("accountFolders")} hint={t("accountFoldersHint")}>
          <Button icon={<FolderPlus />} onClick={addFolder}>
            {t("addProject")}
          </Button>
        </Option>
        {account.folders.map((folder) => (
          <Option key={folder} label={shown(folder)}>
            <IconButton
              small
              name={t("removeFolder", { name: shown(folder) })}
              onClick={() => change({ folders: account.folders.filter((f) => f !== folder) })}
            >
              <X />
            </IconButton>
          </Option>
        ))}
      </Options>

      <Options title={t("optionsSignIn")}>
        <Option label={t("signInAgain")} hint={t("signInAgainHint")}>
          <Button onClick={() => signIn(account)}>
            {t("signInAgain")}
          </Button>
        </Option>
        <Option label={t("removeAccount")} hint={t("removeAccountHint")}>
          <Button kind="danger" onClick={() => setRemoving(true)}>
            {t("removeAccount")}
          </Button>
        </Option>
      </Options>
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
  const [keep, setKeep] = useState(true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const remove = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await backend.removeAccount(account.id, keep);
      onRemoved();
    } catch (error) {
      setProblem(toProblem(error));
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={t("removeAccountAsk", { name: account.name })}
      close={t("close")}
      busy={busy}
      onClose={onClose}
      actions={
        <>
          <Button disabled={busy} data-autofocus="" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button kind="danger" busy={busy} onClick={remove}>
            {t("removeAccount")}
          </Button>
        </>
      }
    >
      {problem && <ProblemNote problem={problem} />}
      <p>{t("removeAccountHint")}</p>
      <Checkbox label={t("keepUsage")} hint={t("keepUsageHint")} checked={keep} disabled={busy} onChange={setKeep} />
    </Dialog>
  );
}
