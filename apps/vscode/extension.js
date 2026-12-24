// Shows what Antigravity Agent knows about the accounts. Everything comes from its
// command line on this computer; this extension sees no sign-ins and goes online for
// nothing.
const vscode = require("vscode");
const { execFile } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const t = vscode.l10n.t;
const DOWNLOAD = "https://github.com/MonchiLin/antigravity-agent/releases";
/** The app checks quota every few minutes at most. */
const EVERY = 60_000;
/** Below this the status bar warns, the same as the app's first notification. */
const LOW = 0.25;

function program() {
  const chosen = vscode.workspace.getConfiguration("antigravity-agent").get("command");
  if (chosen) return chosen;
  const places = {
    win32: [path.join(process.env.LOCALAPPDATA ?? "", "Antigravity Agent/antigravity-agent-cli.exe")],
    darwin: ["/Applications", path.join(os.homedir(), "Applications")].map((folder) =>
      path.join(folder, "Antigravity Agent.app/Contents/MacOS/antigravity-agent-cli"),
    ),
  }[process.platform] ?? ["/usr/bin/antigravity-agent-cli"];
  return places.find((place) => fs.existsSync(place));
}

class Missing extends Error {}

/** Runs the command without a shell, so nothing in a path or name is interpreted. */
function run(...args) {
  const file = program();
  if (!file) return Promise.reject(new Missing());
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: 15_000, windowsHide: true, encoding: "utf8" }, (error, out, err) => {
      if (error?.code === "ENOENT") reject(new Missing());
      else if (error) reject(new Error(err.trim() || error.message));
      else resolve(out);
    });
  });
}

const json = async (...args) => JSON.parse(await run(...args, "--json"));

const localFolders = () =>
  (vscode.workspace.workspaceFolders ?? []).filter((folder) => folder.uri.scheme === "file");

/** The folder of the open file, or the first one. */
function currentFolder() {
  const file = vscode.window.activeTextEditor?.document.uri;
  const folder = file && vscode.workspace.getWorkspaceFolder(file);
  return folder?.uri.scheme === "file" ? folder : localFolders()[0];
}

async function pickFolder() {
  const folders = localFolders();
  if (folders.length < 2) return folders[0];
  return vscode.window.showWorkspaceFolderPick({ placeHolder: t("Which folder?") });
}

const lowest = (account) =>
  account.limits
    .filter((limit) => limit.remaining !== null)
    .reduce((low, limit) => (low && low.remaining <= limit.remaining ? low : limit), undefined);

// Rounded down, so an account never looks fuller than it is.
const percent = (left) => Math.floor(left * 100);
// A connection that is down says nothing about the account.
const needsUser = (account) =>
  account.problem !== null && !["network", "proxy", "timeout"].includes(account.problem);

/** Such as "in 3 hours" or "5 minutes ago". More than a day ago, days are calendar days. */
function when(seconds) {
  const minutes = Math.round(seconds / 60 - Date.now() / 60_000);
  const format = new Intl.RelativeTimeFormat(vscode.env.language, { numeric: "auto" });
  if (Math.abs(minutes) < 60) return format.format(minutes, "minute");
  if (minutes <= -1440) {
    // Rounded, because days are an hour longer or shorter when the clocks change.
    const day = (time) => new Date(time).setHours(0, 0, 0, 0);
    return format.format(-Math.round((day(Date.now()) - day(seconds * 1000)) / 86_400_000), "day");
  }
  if (Math.abs(minutes) < 48 * 60) return format.format(Math.round(minutes / 60), "hour");
  return format.format(Math.round(minutes / 1440), "day");
}

const windowName = (name) => ({ weekly: t("Weekly"), "5h": t("5-hour") })[name] ?? name;

function limitText(limit) {
  const name = [limit.models, windowName(limit.window)].filter(Boolean).join(" · ");
  // Older versions of the app don't say this.
  if (limit.weekUsedUp) return `${name}: ${t("Weekly limit used up")}`;
  if (limit.remaining === null) return `${name}: ${t("Reset since the last check")}`;
  const parts = [t("{0}: {1}% left", name, percent(limit.remaining))];
  if (limit.resetsAt) parts.push(t("resets {0}", when(Date.parse(limit.resetsAt) / 1000)));
  if (limit.runsOutAt) parts.push(t("At this pace used up {0}", when(limit.runsOutAt)));
  return parts.join(", ");
}

const stateText = (account) => {
  if (account.paused) return t("Paused");
  if (needsUser(account)) return t("Needs attention");
  const low = lowest(account);
  return low ? `${percent(low.remaining)}%` : "–";
};

const checkedText = (account) =>
  account.checkedAt ? t("Checked {0}", when(account.checkedAt)) : t("Not checked yet");

function explain(error) {
  if (!(error instanceof Missing)) return void vscode.window.showErrorMessage(error.message);
  const [download, set] = [t("Download"), t("Set Path")];
  const text = t("Antigravity Agent wasn't found. Install version 2.0 or later, or set its path.");
  vscode.window.showWarningMessage(text, download, set).then((choice) => {
    if (choice === download) vscode.env.openExternal(vscode.Uri.parse(DOWNLOAD));
    if (choice === set)
      vscode.commands.executeCommand("workbench.action.openSettings", "antigravity-agent.command");
  });
}

function activate(context) {
  const bar = vscode.window.createStatusBarItem("quota", vscode.StatusBarAlignment.Right, 90);
  bar.name = "Antigravity Agent";
  bar.command = "antigravity-agent.accounts";
  let turn = 0;

  const refresh = async () => {
    const mine = ++turn;
    const folder = currentFolder();
    try {
      const [{ accounts }, project] = await Promise.all([
        json("quota"),
        folder ? json("project", folder.uri.fsPath) : { accountId: null },
      ]);
      // Something newer is already on its way.
      if (mine !== turn) return;
      const account = accounts.find((a) => a.id === project.accountId);
      const low = account && lowest(account);
      const warn = account && (needsUser(account) || (low && low.remaining < LOW));
      bar.text = account ? `$(dashboard) ${account.name} ${stateText(account)}` : `$(dashboard) ${t("No account")}`;
      bar.backgroundColor = warn ? new vscode.ThemeColor("statusBarItem.warningBackground") : undefined;
      bar.tooltip = account
        ? [account.name, ...account.limits.map(limitText), checkedText(account), t("Click to show all accounts")].join("\n")
        : t("Click to show all accounts");
      if (accounts.length > 0) bar.show();
      else bar.hide();
    } catch {
      // Without the app there is nothing to show. The commands explain why.
      if (mine === turn) bar.hide();
    }
  };

  const open = async (folder) => {
    if (!folder) return void vscode.window.showInformationMessage(t("Open a folder on this computer first."));
    if (!vscode.workspace.isTrusted)
      return void vscode.window.showWarningMessage(
        t("You don't trust this folder, so it can't be opened in agy from here."),
      );
    try {
      const { accountId } = await json("project", folder.uri.fsPath);
      if (!accountId) return await show(folder);
      await run("open", folder.uri.fsPath);
    } catch (error) {
      explain(error);
    }
  };

  /** The app does it on its own, so look until it is done. */
  const use = async (folder, account) => {
    await run("use", account.id, folder.uri.fsPath);
    for (let i = 0; i < 20; i++) {
      const { accountId } = await json("project", folder.uri.fsPath);
      if (accountId === account.id) {
        vscode.window.setStatusBarMessage(t("{0} now uses {1}", folder.name, account.name), 4000);
        return refresh();
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    vscode.window.showWarningMessage(t("The account wasn't changed. Antigravity Agent may say why."));
  };

  const show = async (folder = currentFolder()) => {
    try {
      const [{ accounts }, project] = await Promise.all([
        json("quota"),
        folder ? json("project", folder.uri.fsPath) : { accountId: null },
      ]);
      if (accounts.length === 0)
        return void vscode.window.showInformationMessage(t("No accounts yet. Add one in Antigravity Agent."));
      const used = accounts.find((a) => a.id === project.accountId);
      const items = accounts.map((account) => ({
        label: `$(account) ${account.name}`,
        description: [stateText(account), account === used && t("used by this folder")].filter(Boolean).join(" · "),
        detail: [...account.limits.map(limitText), checkedText(account)].join("  |  "),
        account,
      }));
      if (folder && used && !used.paused)
        items.unshift(
          { label: `$(terminal) ${t("Open {0} in agy as {1}", folder.name, used.name)}`, open: true },
          { label: t("Accounts"), kind: vscode.QuickPickItemKind.Separator },
        );
      const choice = await vscode.window.showQuickPick(items, {
        title: "Antigravity Agent",
        placeHolder: folder ? t("Choose an account to use it for {0}", folder.name) : t("Accounts"),
        matchOnDescription: true,
      });
      if (choice?.open) await open(folder);
      else if (choice?.account && folder && choice.account !== used) await use(folder, choice.account);
    } catch (error) {
      explain(error);
    }
  };

  const timer = setInterval(() => vscode.window.state.focused && refresh(), EVERY);
  context.subscriptions.push(
    bar,
    { dispose: () => clearInterval(timer) },
    vscode.commands.registerCommand("antigravity-agent.accounts", () => show()),
    vscode.commands.registerCommand("antigravity-agent.open", async () => open(await pickFolder())),
    vscode.window.onDidChangeActiveTextEditor(refresh),
    vscode.window.onDidChangeWindowState((state) => state.focused && refresh()),
    vscode.workspace.onDidChangeWorkspaceFolders(refresh),
    vscode.workspace.onDidChangeConfiguration((e) => e.affectsConfiguration("antigravity-agent") && refresh()),
  );
  refresh();
}

module.exports = { activate };
