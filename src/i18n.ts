import { createContext, useContext } from "react";
import type { Problem } from "./backend";

const en = {
  accounts: "Accounts",
  projects: "Projects",
  openApp: "Open Antigravity",
  appChecking: "Checking which account Antigravity uses…",
  appMatch: "Antigravity opened with this account",
  appUnknown: "Couldn't confirm which account Antigravity uses. Check it in the app.",
  appDifferent: "Antigravity is signed in as {email}, not this account. Close it and sign in again here.",
  addAccount: "Add account",
  addProject: "Add folder",
  refreshAll: "Refresh quota",
  settings: "Settings",
  open: "Open",
  cancel: "Cancel",
  save: "Save",
  close: "Close",
  remove: "Remove",
  tryAgain: "Try again",
  details: "Details",

  noAccounts: "No accounts yet",
  noAccountsHint: "Each account you add keeps its own Antigravity sign-in. The one you use now stays as it is.",
  noProjects: "No projects yet",
  noProjectsHint: "Add a folder and choose its account. Opening it starts agy in a terminal, signed in to that account.",
  chooseAccount: "Choose account",
  accountFor: "Account for {name}",
  removeProject: "Remove {name} from the list",
  editAccount: "Edit {name}",
  refreshAccount: "Refresh quota for {name}",

  agyMissing: "Antigravity CLI isn't installed",
  agyMissingHint: "Install agy, then check again. You can also choose its location in Settings.",
  agyOutdatedHint: "Run “agy update” in a terminal, then check again.",
  agyProblemHint: "Your current sign-in wasn't used. Update this app or agy, then check again.",
  download: "Download",
  checkAgain: "Check again",

  fiveHour: "5-hour",
  weekly: "Weekly",
  left: "{percent}% left",
  resetsIn: "resets in {time}",
  resetDue: "reset is due",
  quotaUnknown: "Quota not checked yet",
  checking: "Checking quota…",
  updated: "Checked {time}",
  justNow: "Checked just now",

  name: "Name",
  namePlaceholder: "Work",
  signInIntro: "Name the account, then choose how to sign in.",
  useLocal: "Use this computer's sign-in",
  useLocalHint: "Copies the sign-in your agy uses now. The copy stays on this account if you switch agy to another one.",
  copying: "Copying sign-in…",
  useGoogle: "Sign in with Google",
  useGoogleHint: "Choose any Google account in your browser.",
  signInAgainIntro: "Sign in with Google again to keep using {name}.",
  getLink: "Continue",
  preparing: "Preparing sign-in…",
  openGoogle: "Open Google sign-in",
  copyLink: "Copy link",
  copied: "Copied",
  step1: "Sign in to the Google account you want to use here.",
  step2: "Copy the code Google shows, then paste it below.",
  code: "Authorization code",
  finish: "Finish",
  finishing: "Finishing…",
  signIn: "Sign in",
  signInAgain: "Sign in again",

  shareDev: "Use my Git and tool settings",
  shareDevHint: "Git identity, npm, Cargo, Go and Gradle work the same as in your own terminal.",
  shareSsh: "Use my SSH keys",
  shareSshHint: "agy can then read everything in your .ssh folder.",
  removeAccount: "Remove account",
  removeAccountAsk: "Remove {name}?",
  removeAccountHint: "This signs the account out. Its agy conversations and settings go to the recycle bin.",

  language: "Language",
  systemLanguage: "System",
  terminal: "Terminal",
  refreshEvery: "Check quota",
  everyMinutes: "Every {n} minutes",
  everyHour: "Every hour",
  never: "Only when I ask",
  closeToTray: "Keep running in the tray when closed",
  agyLocation: "Antigravity CLI",
  notFound: "Not found",
  choose: "Choose…",
  automatic: "Find automatically",
  updates: "Updates",
  checkUpdates: "Check for updates",
  checkingUpdates: "Checking…",
  upToDate: "You have the latest version",
  installUpdate: "Install {version} and restart",
  installing: "Installing…",
  updateFailed: "Couldn't check for updates",

  "error.unknown": "Something went wrong",
  "error.storage": "Couldn't save to disk",
  "error.timeout": "agy took too long to answer",
  "error.network": "Couldn't reach Google. Check your connection or proxy.",
  "error.agy_missing": "Antigravity CLI isn't installed",
  "error.agy_outdated": "Antigravity CLI {detail} is too old",
  "error.agy_shared": "Antigravity CLI {detail} can't keep accounts apart, so it wasn't started",
  "error.agy_failed": "agy reported an error",
  "error.blocked": "Google has suspended Antigravity access for this account",
  "error.region": "Antigravity isn't available in this location",
  "error.verify": "Google wants you to verify this account. Open it in agy to continue.",
  "error.bad_code": "That code didn't work. Get a new link and try again.",
  "error.signed_out": "Signed out",
  "error.sign_in_expired": "This sign-in has ended. Start again.",
  "error.already_added": "That Google account is already added as {detail}",
  "error.name_required": "Enter a name",
  "error.no_local_sign_in": "agy isn't signed in on this computer, or its sign-in has expired",
  "error.local_unreadable": "Couldn't read this computer's sign-in",
  "error.local_unsupported": "Business sign-ins can't be copied. Sign in with Google instead.",
  "error.account_missing": "This account no longer exists",
  "error.account_in_use": "Close Antigravity and any terminals using this account, then try again",
  "error.account_required": "Choose an account first",
  "error.project_missing": "This project no longer exists",
  "error.folder_missing": "Folder not found: {detail}",
  "error.ssh_missing": "You don't have an .ssh folder",
  "error.ssh_exists": "This account already has its own .ssh folder",
  "error.app_missing": "Antigravity isn't installed",
  "error.app_outdated": "Update Antigravity to open it with a separate account",
  "error.app_failed": "Couldn't open Antigravity",
  "error.terminal_missing": "No supported terminal was found",
  "error.terminal_failed": "Couldn't open the terminal",
  "error.browser": "Couldn't open the browser. Copy the link instead.",
};

export type Key = keyof typeof en;

const zhCN: Record<Key, string> = {
  accounts: "账号",
  projects: "项目",
  openApp: "打开 Antigravity",
  appChecking: "正在核对 Antigravity 登录的账号…",
  appMatch: "Antigravity 已用这个账号打开",
  appUnknown: "未能核对 Antigravity 登录的账号，请在窗口里确认。",
  appDifferent: "Antigravity 登录的是 {email}，不是这个账号。请关闭窗口，在这里重新登录。",
  addAccount: "添加账号",
  addProject: "添加文件夹",
  refreshAll: "刷新额度",
  settings: "设置",
  open: "打开",
  cancel: "取消",
  save: "保存",
  close: "关闭",
  remove: "移除",
  tryAgain: "重试",
  details: "详情",

  noAccounts: "还没有账号",
  noAccountsHint: "每个账号单独保存 Antigravity 登录，不影响你现在使用的账号。",
  noProjects: "还没有项目",
  noProjectsHint: "添加文件夹并选好账号。打开项目时，会在终端里用这个账号启动 agy。",
  chooseAccount: "选择账号",
  accountFor: "{name} 使用的账号",
  removeProject: "从列表移除 {name}",
  editAccount: "编辑 {name}",
  refreshAccount: "刷新 {name} 的额度",

  agyMissing: "没有找到 Antigravity CLI",
  agyMissingHint: "安装 agy 后重新检测，也可以在设置里指定它的位置。",
  agyOutdatedHint: "在终端运行“agy update”，然后重新检测。",
  agyProblemHint: "没有使用你现有的登录。请更新本软件或 agy，然后重新检测。",
  download: "去下载",
  checkAgain: "重新检测",

  fiveHour: "5 小时",
  weekly: "每周",
  left: "剩余 {percent}%",
  resetsIn: "{time}后重置",
  resetDue: "即将重置",
  quotaUnknown: "还没有查询额度",
  checking: "正在查询额度…",
  updated: "{time}查询",
  justNow: "刚刚查询",

  name: "名称",
  namePlaceholder: "工作",
  signInIntro: "给账号起个名字，再选择登录方式。",
  useLocal: "使用本机登录",
  useLocalHint: "复制 agy 当前的登录。之后 agy 换了账号，这里也不会变。",
  copying: "正在复制登录…",
  useGoogle: "登录 Google",
  useGoogleHint: "在浏览器里登录任意 Google 账号。",
  signInAgainIntro: "重新登录 Google 后，可以继续使用 {name}。",
  getLink: "继续",
  preparing: "正在准备登录…",
  openGoogle: "打开 Google 登录页",
  copyLink: "复制链接",
  copied: "已复制",
  step1: "在浏览器里登录这个账号要用的 Google 账号。",
  step2: "复制页面上显示的授权码，粘贴到下面。",
  code: "授权码",
  finish: "完成登录",
  finishing: "正在登录…",
  signIn: "登录",
  signInAgain: "重新登录",

  shareDev: "使用我的 Git 和开发工具配置",
  shareDevHint: "Git 身份、npm、Cargo、Go 和 Gradle 与你平时的终端一致。",
  shareSsh: "使用我的 SSH 密钥",
  shareSshHint: "开启后，agy 可以读取 .ssh 文件夹里的所有内容。",
  removeAccount: "移除账号",
  removeAccountAsk: "移除 {name}？",
  removeAccountHint: "账号会退出登录，它的 agy 对话和设置会移到回收站。",

  language: "语言",
  systemLanguage: "跟随系统",
  terminal: "终端",
  refreshEvery: "查询额度",
  everyMinutes: "每 {n} 分钟",
  everyHour: "每小时",
  never: "仅手动刷新",
  closeToTray: "关闭窗口后留在托盘运行",
  agyLocation: "Antigravity CLI",
  notFound: "未找到",
  choose: "选择…",
  automatic: "自动查找",
  updates: "更新",
  checkUpdates: "检查更新",
  checkingUpdates: "正在检查…",
  upToDate: "已是最新版本",
  installUpdate: "安装 {version} 并重启",
  installing: "正在安装…",
  updateFailed: "无法检查更新",

  "error.unknown": "出了点问题",
  "error.storage": "无法写入磁盘",
  "error.timeout": "agy 响应超时",
  "error.network": "连不上 Google，请检查网络或代理。",
  "error.agy_missing": "没有找到 Antigravity CLI",
  "error.agy_outdated": "Antigravity CLI {detail} 版本过低",
  "error.agy_shared": "Antigravity CLI {detail} 不支持账号独立登录，已停止使用",
  "error.agy_failed": "agy 返回了错误",
  "error.blocked": "Google 已停用这个账号的 Antigravity 权限",
  "error.region": "当前地区不能使用 Antigravity",
  "error.verify": "Google 要求验证这个账号，请在 agy 中打开并完成验证。",
  "error.bad_code": "授权码无效，请重新获取链接再试。",
  "error.signed_out": "已退出登录",
  "error.sign_in_expired": "这次登录已结束，请重新开始。",
  "error.already_added": "这个 Google 账号已经添加过，名称是 {detail}",
  "error.name_required": "请输入名称",
  "error.no_local_sign_in": "本机的 agy 没有登录，或登录已过期",
  "error.local_unreadable": "无法读取本机登录",
  "error.local_unsupported": "不支持复制企业账号的登录，请改用 Google 登录。",
  "error.account_missing": "这个账号已不存在",
  "error.account_in_use": "请先关闭这个账号的 Antigravity 和终端",
  "error.account_required": "请先选择账号",
  "error.project_missing": "这个项目已不存在",
  "error.folder_missing": "找不到文件夹：{detail}",
  "error.ssh_missing": "你的电脑上没有 .ssh 文件夹",
  "error.ssh_exists": "这个账号已有自己的 .ssh 文件夹",
  "error.app_missing": "没有找到 Antigravity",
  "error.app_outdated": "请先更新 Antigravity，旧版不支持账号独立登录",
  "error.app_failed": "无法打开 Antigravity",
  "error.terminal_missing": "没有找到支持的终端",
  "error.terminal_failed": "无法打开终端",
  "error.browser": "无法打开浏览器，请复制链接。",
};

const zhTW: Record<Key, string> = {
  accounts: "帳號",
  projects: "專案",
  openApp: "開啟 Antigravity",
  appChecking: "正在核對 Antigravity 登入的帳號…",
  appMatch: "Antigravity 已用這個帳號開啟",
  appUnknown: "未能核對 Antigravity 登入的帳號，請在視窗裡確認。",
  appDifferent: "Antigravity 登入的是 {email}，不是這個帳號。請關閉視窗，在這裡重新登入。",
  addAccount: "新增帳號",
  addProject: "新增資料夾",
  refreshAll: "重新整理額度",
  settings: "設定",
  open: "開啟",
  cancel: "取消",
  save: "儲存",
  close: "關閉",
  remove: "移除",
  tryAgain: "重試",
  details: "詳細資訊",

  noAccounts: "還沒有帳號",
  noAccountsHint: "每個帳號會分開儲存 Antigravity 登入，不影響你目前使用的帳號。",
  noProjects: "還沒有專案",
  noProjectsHint: "新增資料夾並選好帳號。開啟專案時，會在終端機裡用這個帳號啟動 agy。",
  chooseAccount: "選擇帳號",
  accountFor: "{name} 使用的帳號",
  removeProject: "從清單移除 {name}",
  editAccount: "編輯 {name}",
  refreshAccount: "重新整理 {name} 的額度",

  agyMissing: "找不到 Antigravity CLI",
  agyMissingHint: "安裝 agy 後重新偵測，也可以在設定裡指定它的位置。",
  agyOutdatedHint: "在終端機執行「agy update」，然後重新偵測。",
  agyProblemHint: "沒有使用你現有的登入。請更新本軟體或 agy，然後重新偵測。",
  download: "前往下載",
  checkAgain: "重新偵測",

  fiveHour: "5 小時",
  weekly: "每週",
  left: "剩餘 {percent}%",
  resetsIn: "{time}後重設",
  resetDue: "即將重設",
  quotaUnknown: "尚未查詢額度",
  checking: "正在查詢額度…",
  updated: "{time}查詢",
  justNow: "剛剛查詢",

  name: "名稱",
  namePlaceholder: "工作",
  signInIntro: "為帳號取個名稱，再選擇登入方式。",
  useLocal: "使用本機登入",
  useLocalHint: "複製 agy 目前的登入。之後 agy 換了帳號，這裡也不會變。",
  copying: "正在複製登入…",
  useGoogle: "登入 Google",
  useGoogleHint: "在瀏覽器登入任意 Google 帳號。",
  signInAgainIntro: "重新登入 Google 後，可以繼續使用 {name}。",
  getLink: "繼續",
  preparing: "正在準備登入…",
  openGoogle: "開啟 Google 登入頁",
  copyLink: "複製連結",
  copied: "已複製",
  step1: "在瀏覽器登入這個帳號要用的 Google 帳號。",
  step2: "複製頁面上顯示的授權碼，貼到下方。",
  code: "授權碼",
  finish: "完成登入",
  finishing: "正在登入…",
  signIn: "登入",
  signInAgain: "重新登入",

  shareDev: "使用我的 Git 和開發工具設定",
  shareDevHint: "Git 身分、npm、Cargo、Go 和 Gradle 與你平時的終端機一致。",
  shareSsh: "使用我的 SSH 金鑰",
  shareSshHint: "開啟後，agy 可以讀取 .ssh 資料夾裡的所有內容。",
  removeAccount: "移除帳號",
  removeAccountAsk: "移除 {name}？",
  removeAccountHint: "帳號會登出，它的 agy 對話和設定會移到資源回收筒。",

  language: "語言",
  systemLanguage: "跟隨系統",
  terminal: "終端機",
  refreshEvery: "查詢額度",
  everyMinutes: "每 {n} 分鐘",
  everyHour: "每小時",
  never: "僅手動重新整理",
  closeToTray: "關閉視窗後留在系統匣執行",
  agyLocation: "Antigravity CLI",
  notFound: "找不到",
  choose: "選擇…",
  automatic: "自動尋找",
  updates: "更新",
  checkUpdates: "檢查更新",
  checkingUpdates: "正在檢查…",
  upToDate: "已是最新版本",
  installUpdate: "安裝 {version} 並重新啟動",
  installing: "正在安裝…",
  updateFailed: "無法檢查更新",

  "error.unknown": "發生問題",
  "error.storage": "無法寫入磁碟",
  "error.timeout": "agy 回應逾時",
  "error.network": "無法連線到 Google，請檢查網路或代理。",
  "error.agy_missing": "找不到 Antigravity CLI",
  "error.agy_outdated": "Antigravity CLI {detail} 版本過舊",
  "error.agy_shared": "Antigravity CLI {detail} 不支援帳號獨立登入，已停止使用",
  "error.agy_failed": "agy 回報了錯誤",
  "error.blocked": "Google 已停用這個帳號的 Antigravity 權限",
  "error.region": "目前地區無法使用 Antigravity",
  "error.verify": "Google 要求驗證這個帳號，請在 agy 中開啟並完成驗證。",
  "error.bad_code": "授權碼無效，請重新取得連結再試。",
  "error.signed_out": "已登出",
  "error.sign_in_expired": "這次登入已結束，請重新開始。",
  "error.already_added": "這個 Google 帳號已經新增過，名稱是 {detail}",
  "error.name_required": "請輸入名稱",
  "error.no_local_sign_in": "本機的 agy 沒有登入，或登入已過期",
  "error.local_unreadable": "無法讀取本機登入",
  "error.local_unsupported": "不支援複製企業帳號的登入，請改用 Google 登入。",
  "error.account_missing": "這個帳號已不存在",
  "error.account_in_use": "請先關閉這個帳號的 Antigravity 和終端機",
  "error.account_required": "請先選擇帳號",
  "error.project_missing": "這個專案已不存在",
  "error.folder_missing": "找不到資料夾：{detail}",
  "error.ssh_missing": "你的電腦上沒有 .ssh 資料夾",
  "error.ssh_exists": "這個帳號已有自己的 .ssh 資料夾",
  "error.app_missing": "找不到 Antigravity",
  "error.app_outdated": "請先更新 Antigravity，舊版不支援帳號獨立登入",
  "error.app_failed": "無法開啟 Antigravity",
  "error.terminal_missing": "找不到支援的終端機",
  "error.terminal_failed": "無法開啟終端機",
  "error.browser": "無法開啟瀏覽器，請複製連結。",
};

const dictionaries = { en, "zh-CN": zhCN, "zh-TW": zhTW };
export type Language = keyof typeof dictionaries;

export const languages: { id: Language; label: string }[] = [
  { id: "en", label: "English" },
  { id: "zh-CN", label: "简体中文" },
  { id: "zh-TW", label: "繁體中文" },
];

export function resolveLanguage(saved: string | null): Language {
  if (saved && saved in dictionaries) return saved as Language;
  const system = navigator.language.toLowerCase();
  if (!system.startsWith("zh")) return "en";
  return /hant|tw|hk|mo/.test(system) ? "zh-TW" : "zh-CN";
}

export type Translate = (key: Key, values?: Record<string, string | number>) => string;

export function translator(language: Language): Translate {
  return (key, values = {}) =>
    dictionaries[language][key].replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? ""));
}

export function describe(t: Translate, problem: Problem): string {
  const key = `error.${problem.code}`;
  return t((key in en ? key : "error.unknown") as Key, { detail: problem.detail ?? "" });
}

/** Problems whose message already says everything the raw detail would. */
const selfExplanatory = new Set(["already_added", "folder_missing", "signed_out", "agy_outdated", "agy_shared"]);

export function detailOf(problem: Problem): string | null {
  return selfExplanatory.has(problem.code) ? null : problem.detail;
}

/** The largest two units, such as "2 days 21 hr". */
export function duration(language: Language, milliseconds: number): string {
  const minutes = Math.max(1, Math.round(milliseconds / 60_000));
  const parts: [number, string][] = [
    [Math.floor(minutes / 1440), "day"],
    [Math.floor((minutes % 1440) / 60), "hour"],
    [minutes % 60, "minute"],
  ];
  const first = parts.findIndex(([value]) => value > 0);
  return parts
    .slice(first, first + 2)
    .filter(([value]) => value > 0)
    .map(([value, unit]) =>
      new Intl.NumberFormat(language, { style: "unit", unit, unitDisplay: "short" }).format(value),
    )
    .join(" ");
}

export function ago(language: Language, seconds: number, now: number): string {
  const minutes = Math.round((now / 1000 - seconds) / 60);
  const format = new Intl.RelativeTimeFormat(language, { numeric: "auto" });
  if (minutes < 60) return format.format(-Math.max(0, minutes), "minute");
  if (minutes < 1440) return format.format(-Math.round(minutes / 60), "hour");
  return format.format(-Math.round(minutes / 1440), "day");
}

export const I18n = createContext<{ t: Translate; language: Language }>({
  t: translator("en"),
  language: "en",
});
export const useI18n = () => useContext(I18n);
