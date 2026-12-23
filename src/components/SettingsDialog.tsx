import { getVersion } from "@tauri-apps/api/app";
import { open as pickPath, save as pickTarget } from "@tauri-apps/plugin-dialog";
import { useContext, useEffect, useState } from "react";
import { backend, type Problem, type Settings, type State, toProblem, ZOOMS } from "../backend";
import { languages, useI18n } from "../i18n";
import { usePrivate } from "../privacy";
import { pressed, readable, shortcut } from "../shortcuts";
import type { Updates } from "../updates";
import { Check, Dialog, Notify, ProblemNote } from "./ui";

export function SettingsDialog({
  state,
  updates,
  onClose,
}: {
  state: State;
  updates: Updates;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const shown = usePrivate();
  const notify = useContext(Notify);
  const { settings, agy, app, terminals } = state;
  const [problem, setProblem] = useState<Problem | null>(null);
  const [agyCurrent, setAgyCurrent] = useState(false);

  const [recording, setRecording] = useState(false);
  const [atLogin, setAtLogin] = useState<boolean | null>(null);
  useEffect(() => {
    backend.startsAtLogin().then(setAtLogin, () => {});
  }, []);
  const changeAtLogin = async (on: boolean) => {
    setProblem(null);
    try {
      await backend.startAtLogin(on);
    } catch (error) {
      setProblem(toProblem(error));
    }
    // Whatever happened, show what the system says now.
    setAtLogin(await backend.startsAtLogin());
  };

  const filters = [{ name: "JSON", extensions: ["json"] }];
  const attempt = async (action: () => Promise<string | undefined>) => {
    setProblem(null);
    try {
      const text = await action();
      if (text) notify({ text });
    } catch (error) {
      setProblem(toProblem(error));
    }
  };
  const saveBackup = () =>
    attempt(async () => {
      const path = await pickTarget({ defaultPath: "antigravity-agent-backup.json", filters });
      if (!path) return;
      await backend.saveBackup(path);
      return t("backupSaved");
    });
  const restoreBackup = () =>
    attempt(async () => {
      const path = await pickPath({ multiple: false, filters });
      if (path) return t("backupRestored", await backend.restoreBackup(path));
    });

  const models = [
    ...new Set(state.accounts.flatMap((a) => a.quota?.groups.map((group) => group.name) ?? [])),
  ];
  const visible = models.filter((name) => !settings.hiddenModels.includes(name));

  const change = async (next: Partial<Settings>) => {
    setProblem(null);
    try {
      await backend.saveSettings({ ...settings, ...next });
    } catch (error) {
      setProblem(toProblem(error));
    }
  };

  const installAgy = async () => {
    setProblem(null);
    setAgyCurrent(false);
    try {
      await backend.installAgy();
      setAgyCurrent(true);
    } catch (error) {
      setProblem(toProblem(error));
    }
  };

  const choose = async (key: "agyPath" | "appPath") => {
    const path = await pickPath({ multiple: false });
    if (path) change({ [key]: path });
  };

  return (
    <Dialog title={t("settings")} onClose={onClose}>
      {problem && <ProblemNote problem={problem} />}
      <label className="row">
        {t("language")}
        <select
          value={settings.language ?? ""}
          onChange={(event) => change({ language: event.target.value || null })}
        >
          <option value="">{t("systemLanguage")}</option>
          {languages.map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="row">
        {t("theme")}
        <select
          value={settings.theme}
          onChange={(event) => change({ theme: event.target.value as Settings["theme"] })}
        >
          <option value="system">{t("themeSystem")}</option>
          <option value="light">{t("themeLight")}</option>
          <option value="dark">{t("themeDark")}</option>
        </select>
      </label>
      <label className="row">
        {t("zoom")}
        <select
          value={settings.zoom}
          onChange={(event) => change({ zoom: Number(event.target.value) })}
        >
          {ZOOMS.map((zoom) => (
            <option key={zoom} value={zoom}>
              {zoom}%
            </option>
          ))}
        </select>
      </label>
      <label className="row">
        {t("terminal")}
        <select
          value={settings.terminal ?? terminals[0]?.id}
          onChange={(event) => change({ terminal: event.target.value })}
        >
          {terminals.map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="row">
        {t("refreshEvery")}
        <select
          value={settings.refreshMinutes}
          onChange={(event) => change({ refreshMinutes: Number(event.target.value) })}
        >
          <option value={15}>{t("everyMinutes", { n: 15 })}</option>
          <option value={30}>{t("everyMinutes", { n: 30 })}</option>
          <option value={60}>{t("everyHour")}</option>
          <option value={0}>{t("never")}</option>
        </select>
      </label>
      {models.length > 1 && (
        <fieldset>
          <legend>{t("shownModels")}</legend>
          <small>{t("shownModelsHint")}</small>
          {models.map((name) => {
            const shown = !settings.hiddenModels.includes(name);
            return (
              <Check
                key={name}
                label={name}
                checked={shown}
                // With nothing left there would be no quota at all.
                disabled={shown && visible.length === 1}
                onChange={(on) =>
                  change({
                    hiddenModels: on
                      ? settings.hiddenModels.filter((other) => other !== name)
                      : [...settings.hiddenModels, name],
                  })
                }
              />
            );
          })}
        </fieldset>
      )}
      <Check
        label={t("quotaAlerts")}
        hint={t("quotaAlertsHint")}
        checked={settings.quotaAlerts}
        onChange={(quotaAlerts) => change({ quotaAlerts })}
      />
      <Check
        label={t("taskAlerts")}
        hint={t("taskAlertsHint")}
        checked={settings.taskAlerts}
        onChange={(taskAlerts) => change({ taskAlerts })}
      />
      <label className="row">
        {t("switchMode")}
        <select
          value={settings.switchMode}
          onChange={(event) => change({ switchMode: event.target.value as Settings["switchMode"] })}
        >
          <option value="off">{t("switchOff")}</option>
          <option value="ask">{t("switchAsk")}</option>
          <option value="auto">{t("switchAuto")}</option>
        </select>
      </label>
      {settings.switchMode !== "off" && (
        <fieldset>
          <p className="problem">{t("switchRisk")}</p>
          <legend className="hidden">{t("switchAccounts")}</legend>
          <div>
            {t("switchAccounts")}
            <small>{t("switchAccountsHint")}</small>
          </div>
          {state.accounts.map(({ id, name }) => (
            <Check
              key={id}
              label={name}
              checked={settings.switchAccounts.includes(id)}
              onChange={(on) =>
                change({
                  switchAccounts: on
                    ? [...settings.switchAccounts, id]
                    : settings.switchAccounts.filter((other) => other !== id),
                })
              }
            />
          ))}
        </fieldset>
      )}
      <div className="row">
        <div>
          {t("hotkey")}
          <small aria-live="polite">
            {settings.hotkey ? readable(settings.hotkey) : t("hotkeyNone")}
          </small>
        </div>
        {settings.hotkey && !recording && (
          <button className="button" onClick={() => change({ hotkey: null })}>
            {t("clear")}
          </button>
        )}
        <button
          className="button"
          aria-pressed={recording}
          onClick={() => setRecording(true)}
          onBlur={() => setRecording(false)}
          onKeyDown={(event) => {
            if (!recording) return;
            // Also keeps Escape from closing the settings.
            event.preventDefault();
            event.stopPropagation();
            if (event.key === "Escape") return setRecording(false);
            const keys = pressed(event);
            if (!keys) return;
            setRecording(false);
            change({ hotkey: keys });
          }}
        >
          {t(recording ? "hotkeyPress" : "hotkeyRecord")}
        </button>
      </div>
      <Check
        label={t("startAtLogin")}
        hint={t("startAtLoginHint")}
        checked={atLogin === true}
        disabled={atLogin === null}
        onChange={changeAtLogin}
      />
      <Check
        label={t("closeToTray")}
        checked={settings.closeToTray}
        onChange={(closeToTray) => change({ closeToTray })}
      />
      <Check
        label={t("miniWindow")}
        hint={t("miniWindowHint")}
        checked={settings.miniWindow}
        onChange={(miniWindow) => change({ miniWindow })}
      />
      <div className="row">
        <div>
          {t("agyLocation")}
          <small title={shown(agy?.path ?? "")}>
            {agy ? `${agy.version} · ${shown(agy.path)}` : t("notFound")}
          </small>
          <small aria-live="polite">{agyCurrent && agy && t("upToDate")}</small>
        </div>
        <button className="button" disabled={state.installing} onClick={installAgy}>
          {state.installing
            ? t(agy ? "updatingAgy" : "installingAgy")
            : t(agy ? "updateAgy" : "installAgy")}
        </button>
        {settings.agyPath && (
          <button className="button" onClick={() => change({ agyPath: null })}>
            {t("automatic")}
          </button>
        )}
        <button className="button" onClick={() => choose("agyPath")}>
          {t("choose")}
        </button>
      </div>
      <div className="row">
        <div>
          Antigravity
          <small title={shown(app ?? "")}>{app ? shown(app) : t("notFound")}</small>
        </div>
        {settings.appPath && (
          <button className="button" onClick={() => change({ appPath: null })}>
            {t("automatic")}
          </button>
        )}
        <button className="button" onClick={() => choose("appPath")}>
          {t("choose")}
        </button>
      </div>
      <UpdateRow {...updates} />
      <Check
        label={t("checkDaily")}
        checked={settings.checkUpdates}
        onChange={(checkUpdates) => change({ checkUpdates })}
      />
      <div className="row">
        <div>
          {t("backup")}
          <small className="wrap">{t("backupHint")}</small>
        </div>
        <button className="button" onClick={saveBackup}>
          {t("backupSave")}
        </button>
        <button className="button" onClick={restoreBackup}>
          {t("backupRestore")}
        </button>
      </div>
      <Diagnostics onProblem={setProblem} />
      <details>
        <summary>{t("shortcuts")}</summary>
        <dl className="shortcuts">
          {(
            [
              ["Mod+F", "findSomething"],
              ["Mod+K", "searchTalks"],
              ["Mod+O", "addProject"],
              ["Mod+N", "addAccount"],
              ["Mod+R", "refreshAll"],
              ["Mod+1", "openFirstProjects"],
              ["Mod+Z", "undoRemove"],
              ["Mod+,", "settings"],
              ["Mod+=", "zoomIn"],
              ["Mod+-", "zoomOut"],
              ["Mod+0", "zoomReset"],
            ] as const
          ).map(([keys, label]) => (
            <div key={keys}>
              <dt>{t(label)}</dt>
              <dd>
                <kbd>{shortcut(keys)}</kbd>
                {keys === "Mod+1" && <> – <kbd>9</kbd></>}
              </dd>
            </div>
          ))}
        </dl>
      </details>
    </Dialog>
  );
}

function Diagnostics({ onProblem }: { onProblem: (problem: Problem) => void }) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const [copied, setCopied] = useState(false);
  return (
    <details
      onToggle={(event) => {
        if (!event.currentTarget.open) return;
        setCopied(false);
        backend.report().then(setText, (error) => onProblem(toProblem(error)));
      }}
    >
      <summary>{t("diagnostics")}</summary>
      <div className="diagnostics">
        <small>{t("diagnosticsHint")}</small>
        <pre tabIndex={0}>{text}</pre>
        <button
          className="button"
          disabled={!text}
          onClick={() =>
            backend.copyText(text).then(
              () => setCopied(true),
              (error) => onProblem(toProblem(error)),
            )
          }
        >
          {copied ? t("copied") : t("copy")}
        </button>
      </div>
    </details>
  );
}

function UpdateRow({ state, look, install }: Updates) {
  const { t } = useI18n();
  const [version, setVersion] = useState("");
  useEffect(() => {
    getVersion().then(setVersion);
  }, []);

  const note =
    state.kind === "available" && state.failed
      ? t("updateBroken")
      : { current: t("upToDate"), failed: t("updateFailed") }[state.kind as string];
  return (
    <div className="row">
      <div>
        {t("updates")}
        <small aria-live="polite">{note ? `${version} · ${note}` : version}</small>
      </div>
      {state.kind === "available" ? (
        <button className="button primary" onClick={() => install(state.update)}>
          {t("installUpdate", { version: state.update.version })}
        </button>
      ) : (
        <button
          className="button"
          disabled={state.kind === "checking" || state.kind === "installing"}
          onClick={look}
        >
          {state.kind === "checking"
            ? t("checkingUpdates")
            : state.kind === "installing"
              ? t("installing")
              : t("checkUpdates")}
        </button>
      )}
    </div>
  );
}
