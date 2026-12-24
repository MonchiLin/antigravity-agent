import { Button, Dialog, Spinner, TextField } from "@antigravity-agent/ui";
import { ChevronRight, Copy, ExternalLink, Globe, Monitor } from "lucide-react";
import { type FormEvent, useContext, useId, useState } from "react";
import { type Account, backend, type Problem, toProblem } from "../backend";
import { describe, useI18n } from "../i18n";
import { Privacy } from "../privacy";
import { HelpLink, Notify, ProblemNote } from "./ui";

/** Another connection may help with these. */
const UNREACHED = ["network", "proxy", "timeout"];

export function SignInDialog({
  account,
  onClose,
}: {
  /** The account to sign in again, or null to add one. */
  account: Account | null;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const notify = useContext(Notify);
  const hidden = useContext(Privacy);
  const [name, setName] = useState(account?.name ?? "");
  const [proxy, setProxy] = useState("");
  const [proxyOpen, setProxyOpen] = useState(false);
  const [session, setSession] = useState<{ sessionId: string; url: string } | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<"local" | "google" | "finish" | null>(null);
  const [copied, setCopied] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

  const form = useId();

  const fail = (error: unknown) => {
    const problem = toProblem(error);
    setProblem(problem);
    if (problem.code === "proxy_invalid" || UNREACHED.includes(problem.code)) setProxyOpen(true);
  };

  const useLocal = async () => {
    setBusy("local");
    setProblem(null);
    try {
      await backend.importLocalSignIn(name, proxy);
      onClose();
      notify({ text: t("accountAdded") });
    } catch (error) {
      fail(error);
      setBusy(null);
    }
  };

  const start = async (event: FormEvent) => {
    event.preventDefault();
    setBusy("google");
    setProblem(null);
    try {
      setSession(await backend.startSignIn(account?.id ?? null, name, proxy));
    } catch (error) {
      fail(error);
    }
    setBusy(null);
  };

  const finish = async (event: FormEvent) => {
    event.preventDefault();
    if (!session) return;
    setBusy("finish");
    setProblem(null);
    try {
      await backend.finishSignIn(session.sessionId, code);
      onClose();
      notify({ text: t(account ? "signedInAgain" : "accountAdded") });
      return;
    } catch (error) {
      // agy accepts one code per link, so go back and get a new link.
      fail(error);
      setSession(null);
      setCode("");
      setCopied(false);
    }
    setBusy(null);
  };

  const cancel = () => {
    backend.cancelSignIn().catch(() => {});
    onClose();
  };

  const nameless = !account && !name.trim();
  const wrongProxy = problem?.code === "proxy_invalid" ? describe(t, problem) : undefined;
  return (
    <Dialog
      title={account ? t("signInAgain") : t("addAccount")}
      close={t("close")}
      busy={busy !== null}
      onClose={cancel}
      actions={
        // Without a session, each way to add an account is a button of its own.
        (session || account) && (
          <>
            <Button disabled={busy !== null} onClick={cancel}>
              {t("cancel")}
            </Button>
            <Button
              type="submit"
              form={form}
              kind="main"
              busy={busy !== null}
              disabled={session !== null && !code.trim()}
            >
              {session ? t(busy ? "finishing" : "finish") : t(busy ? "preparing" : "getLink")}
            </Button>
          </>
        )
      }
    >
      {problem && !wrongProxy && <ProblemNote problem={problem} />}
      <HelpLink problem={problem} accountId={null} onProblem={setProblem} />
      {!session ? (
        <form id={form} className="dialog-form" onSubmit={start}>
          <p>{account ? t("signInAgainIntro", { name: account.name }) : t("signInIntro")}</p>
          {!account && (
            <>
              <TextField
                data-autofocus=""
                required
                label={t("name")}
                maxLength={40}
                value={name}
                placeholder={t("namePlaceholder")}
                onChange={(event) => setName(event.target.value)}
              />
              <details
                className="fold"
                open={proxyOpen}
                onToggle={(event) => setProxyOpen(event.currentTarget.open)}
              >
                <summary>
                  <ChevronRight />
                  <span>{t("proxy")}</span>
                </summary>
                <TextField
                  hideLabel
                  label={t("proxy")}
                  hint={t("proxyNewHint")}
                  error={wrongProxy}
                  // Addresses can hold a password.
                  type={hidden ? "password" : "text"}
                  maxLength={500}
                  placeholder="http://127.0.0.1:7890"
                  value={proxy}
                  onChange={(event) => setProxy(event.target.value)}
                />
              </details>
              <div className="ways">
                <button type="submit" disabled={busy !== null || nameless}>
                  <Globe />
                  <span>
                    {t(busy === "google" ? "preparing" : "useGoogle")}
                    <small>{t("useGoogleHint")}</small>
                  </span>
                  {busy === "google" ? <Spinner /> : <ChevronRight />}
                </button>
                <button type="button" disabled={busy !== null || nameless} onClick={useLocal}>
                  <Monitor />
                  <span>
                    {t(busy === "local" ? "copying" : "useLocal")}
                    <small>{t("useLocalHint")}</small>
                  </span>
                  {busy === "local" ? <Spinner /> : <ChevronRight />}
                </button>
              </div>
            </>
          )}
        </form>
      ) : (
        <form id={form} className="dialog-form" onSubmit={finish}>
          <ol className="steps">
            <li>
              <p>{t("step1")}</p>
              <div>
                <Button
                  icon={<ExternalLink />}
                  onClick={() => backend.openSignInPage().catch((error) => setProblem(toProblem(error)))}
                >
                  {t("openGoogle")}
                </Button>
                <Button
                  icon={<Copy />}
                  onClick={() =>
                    backend.copyText(session.url).then(
                      () => setCopied(true),
                      (error) => setProblem(toProblem(error)),
                    )
                  }
                >
                  {t(copied ? "copied" : "copyLink")}
                </Button>
              </div>
            </li>
            <li>
              <p>{t("step2")}</p>
              <TextField
                // The dialog is open already when this appears.
                autoFocus
                required
                label={t("code")}
                value={code}
                onChange={(event) => setCode(event.target.value)}
              />
            </li>
          </ol>
        </form>
      )}
    </Dialog>
  );
}
