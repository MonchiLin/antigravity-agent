import { Copy, ExternalLink, Globe, Monitor } from "lucide-react";
import { type FormEvent, useContext, useState } from "react";
import { type Account, backend, type Problem, toProblem } from "../backend";
import { useI18n } from "../i18n";
import { Dialog, HelpLink, Notify, ProblemNote } from "./ui";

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
  const [name, setName] = useState(account?.name ?? "");
  const [session, setSession] = useState<{ sessionId: string; url: string } | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<"local" | "google" | "finish" | null>(null);
  const [copied, setCopied] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

  const useLocal = async () => {
    setBusy("local");
    setProblem(null);
    try {
      await backend.importLocalSignIn(name);
      onClose();
      notify({ text: t("accountAdded") });
    } catch (error) {
      setProblem(toProblem(error));
      setBusy(null);
    }
  };

  const start = async (event: FormEvent) => {
    event.preventDefault();
    setBusy("google");
    setProblem(null);
    try {
      setSession(await backend.startSignIn(account?.id ?? null, name));
    } catch (error) {
      setProblem(toProblem(error));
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
      setProblem(toProblem(error));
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

  return (
    <Dialog title={account ? t("signInAgain") : t("addAccount")} busy={busy !== null} onClose={cancel}>
      {problem && <ProblemNote problem={problem} />}
      <HelpLink problem={problem} accountId={null} onProblem={setProblem} />
      {!session ? (
        <form onSubmit={start}>
          <p>{account ? t("signInAgainIntro", { name: account.name }) : t("signInIntro")}</p>
          {!account && (
            <label className="field">
              {t("name")}
              <input
                data-autofocus
                required
                maxLength={40}
                value={name}
                placeholder={t("namePlaceholder")}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
          )}
          {account ? (
            <footer>
              <button type="button" className="button" disabled={busy !== null} onClick={cancel}>
                {t("cancel")}
              </button>
              <button className="button primary" disabled={busy !== null}>
                {busy ? t("preparing") : t("getLink")}
              </button>
            </footer>
          ) : (
            <div className="choices">
              <button disabled={busy !== null || !name.trim()}>
                <Globe />
                <span>
                  {busy === "google" ? t("preparing") : t("useGoogle")}
                  <small>{t("useGoogleHint")}</small>
                </span>
              </button>
              <button type="button" disabled={busy !== null || !name.trim()} onClick={useLocal}>
                <Monitor />
                <span>
                  {busy === "local" ? t("copying") : t("useLocal")}
                  <small>{t("useLocalHint")}</small>
                </span>
              </button>
            </div>
          )}
        </form>
      ) : (
        <form onSubmit={finish}>
          <ol>
            <li>
              {t("step1")}
              <div className="actions">
                <button
                  type="button"
                  className="button"
                  onClick={() =>
                    backend.openSignInPage().catch((error) => setProblem(toProblem(error)))
                  }
                >
                  <ExternalLink />
                  {t("openGoogle")}
                </button>
                <button
                  type="button"
                  className="button"
                  onClick={() =>
                    backend.copyText(session.url).then(
                      () => setCopied(true),
                      (error) => setProblem(toProblem(error)),
                    )
                  }
                >
                  <Copy />
                  {copied ? t("copied") : t("copyLink")}
                </button>
              </div>
            </li>
            <li>{t("step2")}</li>
          </ol>
          <label className="field">
            {t("code")}
            <input
              data-autofocus
              required
              autoComplete="off"
              spellCheck={false}
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
          </label>
          <footer>
            <button type="button" className="button" disabled={busy !== null} onClick={cancel}>
              {t("cancel")}
            </button>
            <button className="button primary" disabled={busy !== null || !code.trim()}>
              {busy ? t("finishing") : t("finish")}
            </button>
          </footer>
        </form>
      )}
    </Dialog>
  );
}
