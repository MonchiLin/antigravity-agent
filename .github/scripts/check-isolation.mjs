// Checks that the newest agy still keeps accounts apart, without signing in.
//
// The computer's own credential store gets a made-up sign-in. agy must find it
// when run normally, and must not find it from an account's home. This replaces
// what is in the store, so it only runs on GitHub's throwaway machines.
//
// Exit code 0: accounts are kept apart. 2: they aren't. Other: the check failed.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

const RELEASES = "https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests";
const SIGN_IN = JSON.stringify({
  token: {
    access_token: "made-up",
    token_type: "Bearer",
    refresh_token: "made-up",
    expiry: "2099-01-01T00:00:00Z",
  },
  auth_method: "consumer",
});

if (process.env.GITHUB_ACTIONS !== "true" || process.env.RUNNER_ENVIRONMENT !== "github-hosted") {
  console.error("This replaces the computer's Antigravity sign-in, so it only runs on GitHub's machines.");
  process.exit(1);
}

const system = { win32: "windows", darwin: "darwin", linux: "linux" }[process.platform];
const platform = `${system}_${process.arch === "arm64" ? "arm64" : "amd64"}`;

async function download(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(600_000) });
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: "utf8", timeout: 60_000, ...options });
  if (result.error) throw result.error;
  return result;
}

function must(command, args, options) {
  const { status, stderr } = run(command, args, options);
  if (status !== 0) throw new Error(`${command}: ${stderr}`);
}

/** Puts the made-up sign-in where agy keeps the one shared by the whole computer. */
function signComputerIn() {
  for (const user of ["antigravity", "antigravity-unified"]) {
    if (process.platform === "win32") {
      const script = `
        Add-Type -Namespace Agy -Name Store -MemberDefinition @'
        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        public struct Credential {
          public int Flags; public int Type; public string Target; public string Comment;
          public long Written; public int Size; public IntPtr Blob; public int Persist;
          public int Count; public IntPtr Attributes; public string Alias; public string User;
        }
        [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        public static extern bool CredWriteW(ref Credential credential, int flags);
'@
        $bytes = [Text.Encoding]::UTF8.GetBytes($env:SIGN_IN)
        $blob = [Runtime.InteropServices.Marshal]::AllocHGlobal($bytes.Length)
        [Runtime.InteropServices.Marshal]::Copy($bytes, 0, $blob, $bytes.Length)
        $c = New-Object Agy.Store+Credential
        $c.Type = 1; $c.Target = "gemini:$env:SIGN_IN_USER"; $c.User = $env:SIGN_IN_USER
        $c.Size = $bytes.Length; $c.Blob = $blob; $c.Persist = 1
        if (-not [Agy.Store]::CredWriteW([ref]$c, 0)) { throw "CredWrite failed" }`;
      must("powershell.exe", ["-NoProfile", "-Command", script], {
        env: { ...process.env, SIGN_IN, SIGN_IN_USER: user },
      });
    } else if (process.platform === "darwin") {
      // -A lets agy read it without asking.
      must("security", ["add-generic-password", "-U", "-A", "-s", "gemini", "-a", user, "-w", SIGN_IN]);
    }
  }
  if (process.platform === "linux") {
    // These machines have no credential store, so agy falls back to a file here.
    writeSignIn(homedir());
  }
}

function writeSignIn(home) {
  const data = join(home, ".gemini", "antigravity-cli");
  mkdirSync(data, { recursive: true });
  for (const name of ["antigravity-oauth-token", "antigravity-oauth-token-unified"])
    writeFileSync(join(data, name), SIGN_IN, { mode: 0o600 });
}

const work = mkdtempSync(join(tmpdir(), "agy-isolation-"));
const broken = [];
let version = "";
try {
  const release = JSON.parse(await download(`${RELEASES}/${platform}.json`));
  version = release.version;
  const file = await download(release.url);
  if (createHash("sha512").update(file).digest("hex") !== release.sha512)
    throw new Error("checksum mismatch");
  let program = join(work, "agy.exe");
  if (release.url.endsWith(".tar.gz")) {
    writeFileSync(join(work, "agy.tar.gz"), file);
    must("tar", ["-xzf", "agy.tar.gz", "antigravity"], { cwd: work });
    program = join(work, "antigravity");
    chmodSync(program, 0o755);
  } else {
    writeFileSync(program, file);
  }

  /** Whether agy found a sign-in. The made-up one counts, although Google refuses it. */
  const finds = (home) => {
    const { stdout, stderr } = run(program, ["login", "--status"], {
      env: {
        ...process.env,
        AGY_CLI_DISABLE_AUTO_UPDATE: "true",
        NO_COLOR: "1",
        // The same variables as in apps/desktop/src-tauri/src/agy.rs.
        ...(home && { HOME: home, USERPROFILE: home, AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "true" }),
      },
    });
    const text = `${stdout}\n${stderr}`.trim();
    console.log(`[${home ? "account" : "computer"}] ${text.split("\n").pop()}`);
    if (/expired or revoked/.test(text)) return true;
    if (/not signed in/.test(text)) return false;
    throw new Error(`unexpected answer from agy: ${text}`);
  };

  signComputerIn();
  const own = join(work, "own");
  const empty = join(work, "empty");
  writeSignIn(own);
  mkdirSync(empty);
  // Without this the next check would pass even if agy looked everywhere.
  if (!finds(null)) throw new Error("agy didn't find the computer's sign-in, so nothing was checked");
  if (finds(empty)) broken.push("an account without a sign-in used the computer's");
  if (!finds(own)) broken.push("an account's own sign-in was ignored");
} finally {
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 1000 });
}

const result = broken.length ? `failed: ${broken.join("; ")}` : "passed";
console.log(`agy ${version} on ${platform}: ${result}`);
if (process.env.GITHUB_OUTPUT)
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    `summary=agy ${version} (${platform}): ${result}\nbroken=${broken.length > 0}\n`,
  );
process.exitCode = broken.length ? 2 : 0;
