import { getVersion } from "@tauri-apps/api/app";
import { open as pickPath, save as pickTarget } from "@tauri-apps/plugin-dialog";
import { useContext, useEffect, useState } from "react";
import { backend, type Problem, type Settings as Values, toProblem, ZOOMS } from "../backend";
import { Notify, Page, ProblemNote, Setting, Toggle } from "../components/ui";
import { type Key, languages, useI18n } from "../i18n";
import { usePrivate } from "../privacy";
import { SECTIONS, type Section, useShell } from "../shell";
import { pressed, readable, shortcut } from "../shortcuts";
import type { Updates } from "../updates";

const names: Record<Section, Key> = {
  general: "setGeneral",
  look: "setLook",
  quota: "setQuota",
  switching: "setSwitching",
  programs: "setPrograms",
  maintenance: "setMaintenance",
  keys: "shortcuts",
};

const KEYS = [
  ["Mod+K", "searchTalks"],
  ["Mod+F", "findSomething"],
  ["Mod+O", "addProject"],
  ["Mod+N", "addAccount"],
  ["Mod+R", "refreshAll"],
  ["Mod+1", "openFirstProjects"],
  ["Mod+Z", "undoRemove"],
  ["Mod+,", "settings"],
  ["Mod+=", "zoomIn"],
  ["Mod+-", "zoomOut"],
  ["Mod+0", "zoomReset"],
] as const;

export function Settings({ section = "general" }: { section?: Section }) {
  const { t } = useI18n();
  const shown = usePrivate();
  const notify = useContext(Notify);
  const { state, updates, go } = useShell();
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

  const change = async (next: Partial<Values>) => {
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


  const path = (key: "agyPath" | "appPath") => (
    <>
      {settings[key] && (
        <button className="button" onClick={() => change({ [key]: null })}>
          {t("automatic")}
        </button>
      )}
      <button className="button" onClick={() => choose(key)}>
        {t("choose")}
      </button>
    </>
  );

  return (
    <Page title={t("settings")} whole>
      <div className="split settings">
        <nav className="index" aria-label={t("settings")}>
          {SECTIONS.map((id) => (
            <button
              key={id}
              aria-current={id === section ? "true" : undefined}
              onClick={() => go({ name: "settings", section: id })}
            >
              {t(names[id])}
            </button>
          ))}
        </nav>
        <div className="pane" data-scroll="" key={section}>
          <h2>{t(names[section])}</h2>
          {problem && <ProblemNote problem={problem} onDismiss={() => setProblem(null)} />}

          {section === "general" && (
            <>
              <Setting label={t("language")}>
                <select
                  aria-label={t("language")}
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
              </Setting>
              <Setting label={t("terminal")}>
                <select
                  aria-label={t("terminal")}
                  value={settings.terminal ?? terminals[0]?.id}
                  onChange={(event) => change({ terminal: event.target.value })}
                >
                  {terminals.map(({ id, label }) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </Setting>
              <Toggle
                label={t("startAtLogin")}
                hint={t("startAtLoginHint")}
                checked={atLogin === true}
                disabled={atLogin === null}
                onChange={changeAtLogin}
              />
              <Toggle
                label={t("closeToTray")}
                checked={settings.closeToTray}
                onChange={(closeToTray) => change({ closeToTray })}
              />
              <Setting
                label={t("hotkey")}
                hint={settings.hotkey ? readable(settings.hotkey) : t("hotkeyNone")}
              >
                <span className="actions">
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
                </span>
              </Setting>
            </>
          )}

          {section === "look" && (
            <>
              <Setting label={t("theme")}>
                <select
                  aria-label={t("theme")}
                  value={settings.theme}
                  onChange={(event) => change({ theme: event.target.value as Values["theme"] })}
                >
                  <option value="system">{t("themeSystem")}</option>
                  <option value="light">{t("themeLight")}</option>
                  <option value="dark">{t("themeDark")}</option>
                </select>
              </Setting>
              <Setting label={t("zoom")}>
                <select
                  aria-label={t("zoom")}
                  value={settings.zoom}
                  onChange={(event) => change({ zoom: Number(event.target.value) })}
                >
                  {ZOOMS.map((zoom) => (
                    <option key={zoom} value={zoom}>
                      {zoom}%
                    </option>
                  ))}
                </select>
              </Setting>
              <Toggle
                label={t("hidePrivate")}
                hint={t("hidePrivateHint")}
                checked={settings.hidePrivate}
                onChange={(hidePrivate) => change({ hidePrivate })}
              />
              <Toggle
                label={t("miniWindow")}
                hint={t("miniWindowHint")}
                checked={settings.miniWindow}
                onChange={(miniWindow) => change({ miniWindow })}
              />
            </>
          )}

          {section === "quota" && (
            <>
              <Setting label={t("refreshEvery")}>
                <select
                  aria-label={t("refreshEvery")}
                  value={settings.refreshMinutes}
                  onChange={(event) => change({ refreshMinutes: Number(event.target.value) })}
                >
                  <option value={15}>{t("everyMinutes", { n: 15 })}</option>
                  <option value={30}>{t("everyMinutes", { n: 30 })}</option>
                  <option value={60}>{t("everyHour")}</option>
                  <option value={0}>{t("never")}</option>
                </select>
              </Setting>
              <Toggle
                label={t("quotaAlerts")}
                hint={t("quotaAlertsHint")}
                checked={settings.quotaAlerts}
                onChange={(quotaAlerts) => change({ quotaAlerts })}
              />
              <Toggle
                label={t("taskAlerts")}
                hint={t("taskAlertsHint")}
                checked={settings.taskAlerts}
                onChange={(taskAlerts) => change({ taskAlerts })}
              />
              {models.length > 1 && (
                <fieldset>
                  <legend>{t("shownModels")}</legend>
                  <p className="muted">{t("shownModelsHint")}</p>
                  {models.map((name) => {
                    const on = !settings.hiddenModels.includes(name);
                    return (
                      <Toggle
                        key={name}
                        label={name}
                        checked={on}
                        // With nothing left there would be no quota at all.
                        disabled={on && visible.length === 1}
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
            </>
          )}

          {section === "switching" && (
            <>
              <Setting label={t("switchMode")}>
                <select
                  aria-label={t("switchMode")}
                  value={settings.switchMode}
                  onChange={(event) =>
                    change({ switchMode: event.target.value as Values["switchMode"] })
                  }
                >
                  <option value="off">{t("switchOff")}</option>
                  <option value="ask">{t("switchAsk")}</option>
                  <option value="auto">{t("switchAuto")}</option>
                </select>
              </Setting>
              <p className="caution">{t("switchRisk")}</p>
              {settings.switchMode !== "off" && (
                <fieldset>
                  <legend>{t("switchAccounts")}</legend>
                  <p className="muted">{t("switchAccountsHint")}</p>
                  {state.accounts.map(({ id, name }) => (
                    <Toggle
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
            </>
          )}

          {section === "programs" && (
            <>
              <Setting
                label={t("agyLocation")}
                hint={
                  <>
                    {agy ? `${agy.version} · ${shown(agy.path)}` : t("notFound")}
                    <span aria-live="polite">{agyCurrent && agy && ` · ${t("upToDate")}`}</span>
                  </>
                }
              >
                <span className="actions">
                  <button className="button" disabled={state.installing} onClick={installAgy}>
                    {state.installing
                      ? t(agy ? "updatingAgy" : "installingAgy")
                      : t(agy ? "updateAgy" : "installAgy")}
                  </button>
                  {path("agyPath")}
                </span>
              </Setting>
              <Setting label="Antigravity" hint={app ? shown(app) : t("notFound")}>
                <span className="actions">{path("appPath")}</span>
              </Setting>
            </>
          )}

          {section === "maintenance" && (
            <>
              <UpdateRow {...updates} />
              <Toggle
                label={t("checkDaily")}
                checked={settings.checkUpdates}
                onChange={(checkUpdates) => change({ checkUpdates })}
              />
              <Setting label={t("backup")} hint={t("backupHint")}>
                <span className="actions">
                  <button className="button" onClick={saveBackup}>
                    {t("backupSave")}
                  </button>
                  <button className="button" onClick={restoreBackup}>
                    {t("backupRestore")}
                  </button>
                </span>
              </Setting>
              <Diagnostics onProblem={setProblem} />
            </>
          )}

          {section === "keys" && (
            <dl className="shortcuts">
              {KEYS.map(([keys, label]) => (
                <div key={keys}>
                  <dt>{t(label)}</dt>
                  <dd>
                    <kbd>{shortcut(keys)}</kbd>
                    {keys === "Mod+1" && (
                      <>
                        {" "}
                        – <kbd>9</kbd>
                      </>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </div>
    </Page>
  );
}

function Diagnostics({ onProblem }: { onProblem: (problem: Problem) => void }) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const [copied, setCopied] = useState(false);
  return (
    <details
      className="more"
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
    <Setting
      label={t("updates")}
      hint={<span aria-live="polite">{note ? `${version} · ${note}` : version}</span>}
    >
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
    </Setting>
  );
}
