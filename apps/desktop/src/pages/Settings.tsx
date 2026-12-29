import { Button, Note, Option, Options, Page, Segments, Select, Switch, Tabs } from "@antigravity-agent/ui";
import { getVersion } from "@tauri-apps/api/app";
import { open as pickPath, save as pickTarget } from "@tauri-apps/plugin-dialog";
import { useContext, useEffect, useState } from "react";
import { backend, type Problem, type Settings as Values, toProblem, ZOOMS } from "../backend";
import { SavedField } from "../components/SavedField";
import { Notify, ProblemNote } from "../components/ui";
import { type Key, languages, useI18n } from "../i18n";
import { usePrivate } from "../privacy";
import { SECTIONS, type Section, useShell } from "../shell";
import { MAC, pressed, readable, shortcut } from "../shortcuts";
import { updateLabel, type Updates } from "../updates";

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
  ["Mod+K", "palette"],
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

/** What can be chosen for the first and the last notification about quota, in percent. */
const LEVELS = [
  [50, 40, 30, 25, 20, 15],
  [20, 15, 10, 5, 3],
];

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
      {settings[key] && <Button onClick={() => change({ [key]: null })}>{t("automatic")}</Button>}
      <Button onClick={() => choose(key)}>{t("choose")}</Button>
    </>
  );

  return (
    <Page title={t("settings")}>
      <div className="settings-page">
        <Tabs
          label={t("settings")}
          value={section}
          tabs={SECTIONS.map((id) => ({ id, label: t(names[id]) }))}
          onChange={(section) => {
            setProblem(null);
            go({ name: "settings", section });
          }}
        >
          {problem && <ProblemNote problem={problem} onDismiss={() => setProblem(null)} />}

          {section === "general" && (
            <>
              <Options title={t("setLanguage")}>
                <Option label={t("language")}>
                  <Select
                    hideLabel
                    label={t("language")}
                    value={settings.language ?? ""}
                    onChange={(event) => change({ language: event.target.value || null })}
                  >
                    <option value="">{t("systemLanguage")}</option>
                    {languages.map(({ id, label }) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </Select>
                </Option>
                <Option label={t("terminal")}>
                  <Select
                    hideLabel
                    label={t("terminal")}
                    value={settings.terminal ?? terminals[0]?.id}
                    onChange={(event) => change({ terminal: event.target.value })}
                  >
                    {terminals.map(({ id, label }) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </Select>
                </Option>
              </Options>
              <Options title={t("setBackground")}>
                <Switch
                  label={t("startAtLogin")}
                  hint={t("startAtLoginHint")}
                  checked={atLogin === true}
                  disabled={atLogin === null}
                  onChange={changeAtLogin}
                />
                <Switch
                  label={t("closeToTray")}
                  checked={settings.closeToTray}
                  onChange={(closeToTray) => change({ closeToTray })}
                />
                <Switch
                  label={t("stayAwake")}
                  hint={t("stayAwakeHint")}
                  checked={settings.stayAwake}
                  onChange={(stayAwake) => change({ stayAwake })}
                />
                {settings.stayAwake && state.awake && <ProblemNote problem={state.awake} />}
                <Option label={t("hotkey")} hint={settings.hotkey ? readable(settings.hotkey) : t("hotkeyNone")}>
                  {settings.hotkey && !recording && (
                    <Button onClick={() => change({ hotkey: null })}>{t("clear")}</Button>
                  )}
                  <Button
                    aria-pressed={recording}
                    onClick={() => setRecording(true)}
                    onBlur={() => setRecording(false)}
                    onKeyDown={(event) => {
                      if (!recording) return;
                      // Also keeps Escape and the shortcuts of the app from doing something.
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
                  </Button>
                </Option>
              </Options>
            </>
          )}

          {section === "look" && (
            <>
              <Options title={t("cost")}>
                <Option label={t("currency")} hint={t("currencyHint")}>
                  <Segments
                    label={t("currency")}
                    value={settings.yuan ? "yuan" : "dollar"}
                    options={[
                      { id: "dollar", label: t("dollar") },
                      { id: "yuan", label: t("yuan") },
                    ]}
                    onChange={(id) => change({ yuan: id === "yuan" })}
                  />
                </Option>
              </Options>
              <Options title={t("look")}>
                <Option label={t("theme")}>
                  <Select
                    hideLabel
                    label={t("theme")}
                    value={settings.theme}
                    onChange={(event) => change({ theme: event.target.value as Values["theme"] })}
                  >
                    <option value="system">{t("themeSystem")}</option>
                    <option value="light">{t("themeLight")}</option>
                    <option value="dark">{t("themeDark")}</option>
                  </Select>
                </Option>
                <Option label={t("zoom")}>
                  <Select
                    hideLabel
                    label={t("zoom")}
                    value={settings.zoom}
                    onChange={(event) => change({ zoom: Number(event.target.value) })}
                  >
                    {ZOOMS.map((zoom) => (
                      <option key={zoom} value={zoom}>
                        {zoom}%
                      </option>
                    ))}
                  </Select>
                </Option>
                <Option label={t("accountLayout")}>
                  <Segments
                    label={t("accountLayout")}
                    value={settings.accountLayout}
                    options={[
                      { id: "detailed" as const, label: t("layoutDetailed") },
                      { id: "compact" as const, label: t("layoutCompact") },
                    ]}
                    onChange={(accountLayout) => change({ accountLayout })}
                  />
                </Option>
                <Option label={t("resetDisplay")} hint={t("resetDisplayHint")}>
                  <Segments
                    label={t("resetDisplay")}
                    value={settings.resetDisplay}
                    options={[
                      { id: "always" as const, label: t("resetDisplayAlways") },
                      { id: "hover" as const, label: t("resetDisplayHover") },
                      { id: "hidden" as const, label: t("resetDisplayHidden") },
                    ]}
                    onChange={(resetDisplay) => change({ resetDisplay })}
                  />
                </Option>
                <Switch
                  label={t("miniWindow")}
                  hint={t("miniWindowHint")}
                  checked={settings.miniWindow}
                  onChange={(miniWindow) => change({ miniWindow })}
                />
              </Options>
              <Options title={t("privacy")}>
                <Switch
                  label={t("hidePrivate")}
                  hint={t("hidePrivateHint")}
                  checked={settings.hidePrivate}
                  onChange={(hidePrivate) => change({ hidePrivate })}
                />
              </Options>
            </>
          )}

          {section === "quota" && (
            <>
              <Options title={t("tabQuota")}>
                <Option label={t("refreshEvery")} hint={settings.refreshMinutes > 0 ? t("refreshEveryHint") : undefined}>
                  <Select
                    hideLabel
                    label={t("refreshEvery")}
                    value={settings.refreshMinutes}
                    onChange={(event) => change({ refreshMinutes: Number(event.target.value) })}
                  >
                    <option value={15}>{t("everyMinutes", { n: 15 })}</option>
                    <option value={30}>{t("everyMinutes", { n: 30 })}</option>
                    <option value={60}>{t("everyHour")}</option>
                    <option value={0}>{t("never")}</option>
                  </Select>
                </Option>
                {MAC && (
                  <Option label={t("menuBar")} hint={t("menuBarHint")}>
                    <Select
                      hideLabel
                      label={t("menuBar")}
                      value={state.accounts.some((a) => a.id === settings.menuBar) || settings.menuBar === "recent" ? (settings.menuBar ?? "") : ""}
                      onChange={(event) => change({ menuBar: event.target.value || null })}
                    >
                      <option value="">{t("menuBarNone")}</option>
                      <option value="recent">{t("menuBarRecent")}</option>
                      {state.accounts.map(({ id, name }) => (
                        <option key={id} value={id}>
                          {name}
                        </option>
                      ))}
                    </Select>
                  </Option>
                )}
              </Options>
              <Options title={t("alerts")}>
                <Switch
                  label={t("quotaAlerts")}
                  hint={t("quotaAlertsHint")}
                  checked={settings.quotaAlerts}
                  onChange={(quotaAlerts) => change({ quotaAlerts })}
                />
                {([0, 1] as const).map((i) => {
                  const level = settings.alertLevels[i];
                  // One that was chosen elsewhere is kept.
                  const all = [...new Set([...LEVELS[i], level])].filter(Boolean).sort((a, b) => b - a);
                  const [first, last] = settings.alertLevels;
                  const label = t(i === 0 ? "alertFirst" : "alertLast");
                  return (
                    <Option key={i} label={label} hint={i === 0 ? t("alertFirstHint") : undefined}>
                      <Select
                        hideLabel
                        label={label}
                        value={level}
                        onChange={(event) => {
                          const next = Number(event.target.value);
                          change({ alertLevels: i === 0 ? [next, last] : [first, next] });
                        }}
                      >
                        {all
                          .filter((n) => n === level || (i === 0 ? n > last : n < first))
                          .map((n) => (
                            <option key={n} value={n}>
                              {t("left", { percent: n })}
                            </option>
                          ))}
                        {i === 1 && <option value={0}>{t("alertOff")}</option>}
                      </Select>
                    </Option>
                  );
                })}
                <Switch
                  label={t("creditsAlerts")}
                  hint={t("creditsAlertsHint")}
                  checked={settings.creditsAlerts}
                  onChange={(creditsAlerts) => change({ creditsAlerts })}
                />
                {settings.creditsAlerts && (
                  <Option label={t("creditsThreshold")} hint={t("creditsThresholdHint")}>
                    <SavedField
                      type="number"
                      label={t("creditsThreshold")}
                      value={String(settings.creditsAlertThreshold)}
                      onSave={(raw) => {
                        const parsed = Math.round(Number(raw));
                        if (!Number.isFinite(parsed) || parsed < 1) return;
                        void change({ creditsAlertThreshold: Math.min(1_000_000, parsed) });
                      }}
                    />
                  </Option>
                )}
                <Switch
                  label={t("accountAlerts")}
                  hint={t("accountAlertsHint")}
                  checked={settings.accountAlerts}
                  onChange={(accountAlerts) => change({ accountAlerts })}
                />
                <Switch
                  label={t("taskAlerts")}
                  hint={t("taskAlertsHint")}
                  checked={settings.taskAlerts}
                  onChange={(taskAlerts) => change({ taskAlerts })}
                />
              </Options>
              {models.length > 1 && (
                <Options title={t("shownModels")} hint={t("shownModelsHint")}>
                  {models.map((name) => {
                    const on = !settings.hiddenModels.includes(name);
                    return (
                      <Switch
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
                </Options>
              )}
            </>
          )}

          {section === "switching" && (
            <>
              <Note kind="care">{t("switchRisk")}</Note>
              <Options label={t("setSwitching")}>
                <Option label={t("switchMode")}>
                  <Select
                    hideLabel
                    label={t("switchMode")}
                    value={settings.switchMode}
                    onChange={(event) => change({ switchMode: event.target.value as Values["switchMode"] })}
                  >
                    <option value="off">{t("switchOff")}</option>
                    <option value="ask">{t("switchAsk")}</option>
                    <option value="auto">{t("switchAuto")}</option>
                  </Select>
                </Option>
              </Options>
              {settings.switchMode !== "off" && (
                <Options title={t("switchAccounts")} hint={t("switchAccountsHint")}>
                  {state.accounts.map(({ id, name }) => (
                    <Switch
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
                </Options>
              )}
            </>
          )}

          {section === "programs" && (
            <Options label={t("setPrograms")}>
              <Option
                label={t("agyLocation")}
                hint={
                  <>
                    {agy ? `${agy.version} · ${shown(agy.path)}` : t("notFound")}
                    {agy && state.newerAgy && ` · ${t("agyNewerShort", { version: state.newerAgy })}`}
                    <span aria-live="polite">{agyCurrent && agy && !state.newerAgy && ` · ${t("upToDate")}`}</span>
                  </>
                }
              >
                <Button busy={state.installing} onClick={installAgy}>
                  {state.installing
                    ? t(agy ? "updatingAgy" : "installingAgy")
                    : t(agy ? "updateAgy" : "installAgy")}
                </Button>
                {path("agyPath")}
              </Option>
              <Option label="Antigravity" hint={app ? shown(app) : t("notFound")}>
                {path("appPath")}
              </Option>
            </Options>
          )}

          {section === "maintenance" && (
            <>
              <Options title={t("updates")}>
                <UpdateRow {...updates} />
                <Switch
                  label={t("checkDaily")}
                  checked={settings.checkUpdates}
                  onChange={(checkUpdates) => change({ checkUpdates })}
                />
              </Options>
              <Options title={t("backup")}>
                <Option label={t("backupFile")} hint={t("backupHint")}>
                  <Button onClick={saveBackup}>{t("backupSave")}</Button>
                  <Button onClick={restoreBackup}>{t("backupRestore")}</Button>
                </Option>
              </Options>
              <Options title={t("diagnostics")}>
                <Diagnostics onProblem={setProblem} />
              </Options>
            </>
          )}

          {section === "keys" && (
            <Options label={t("shortcuts")}>
              {KEYS.map(([keys, label]) => (
                <Option key={keys} label={t(label)}>
                  <kbd className="key">{shortcut(keys)}</kbd>
                  {keys === "Mod+1" && (
                    <>
                      – <kbd className="key">9</kbd>
                    </>
                  )}
                </Option>
              ))}
            </Options>
          )}
        </Tabs>
      </div>
    </Page>
  );
}

function Diagnostics({ onProblem }: { onProblem: (problem: Problem) => void }) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const [copied, setCopied] = useState(false);
  const look = () => {
    setCopied(false);
    if (text) return setText("");
    backend.report().then(setText, (error) => onProblem(toProblem(error)));
  };
  const copy = () =>
    backend.copyText(text).then(
      () => setCopied(true),
      (error) => onProblem(toProblem(error)),
    );
  return (
    <>
      <Option label={t("diagnosticsFor")} hint={t("diagnosticsHint")}>
        {text && <Button onClick={copy}>{t(copied ? "copied" : "copy")}</Button>}
        <Button aria-expanded={!!text} onClick={look}>
          {t(text ? "hide" : "show")}
        </Button>
      </Option>
      {text && (
        <pre className="report" tabIndex={0}>
          {text}
        </pre>
      )}
    </>
  );
}

function UpdateRow({ state, look, install }: Updates) {
  const { t } = useI18n();
  const { run } = useShell();
  const [version, setVersion] = useState("");
  useEffect(() => {
    getVersion().then(setVersion);
  }, []);

  const progress = updateLabel(t, state);
  const updateFailed = state.kind === "available" && state.failed;
  const note = updateFailed
    ? t("updateBroken")
    : { current: t("upToDate"), failed: t("updateFailed") }[state.kind as string];
  return (
    <Option label={t("version")} hint={<span aria-live="polite">{note ? `${version} · ${note}` : version}</span>}>
      {updateFailed && (
        <Button onClick={() => run(() => backend.openReleaseNotes(state.update.version))}>
          {t("download")}
        </Button>
      )}
      {state.kind === "available" ? (
        <Button kind="main" onClick={() => install(state.update)}>
          {updateFailed ? t("tryAgain") : t("installUpdate", { version: state.update.version })}
        </Button>
      ) : (
        <Button busy={state.kind === "checking" || progress !== null} onClick={look}>
          {progress ?? t(state.kind === "checking" ? "checkingUpdates" : "checkUpdates")}
        </Button>
      )}
    </Option>
  );
}
