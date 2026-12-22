import { type FormEvent, useState } from "react";
import { type Account, backend, type Problem, toProblem } from "../backend";
import { useI18n } from "../i18n";
import { Check, Dialog, ProblemNote } from "./ui";

export function AccountDialog({
  account,
  onClose,
  onSignIn,
}: {
  account: Account;
  onClose: () => void;
  onSignIn: () => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(account.name);
  const [shareDevConfig, setShareDevConfig] = useState(account.shareDevConfig);
  const [shareSsh, setShareSsh] = useState(account.shareSsh);
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

  const attempt = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    try {
      await action();
      onClose();
    } catch (error) {
      setProblem(toProblem(error));
      setBusy(false);
    }
  };

  if (removing) {
    return (
      <Dialog title={t("removeAccountAsk", { name: account.name })} busy={busy} onClose={onClose}>
        {problem && <ProblemNote problem={problem} />}
        <p>{t("removeAccountHint")}</p>
        <footer>
          <button className="button" disabled={busy} autoFocus onClick={() => setRemoving(false)}>
            {t("cancel")}
          </button>
          <button
            className="button danger"
            disabled={busy}
            onClick={() => attempt(() => backend.removeAccount(account.id))}
          >
            {t("removeAccount")}
          </button>
        </footer>
      </Dialog>
    );
  }

  const save = (event: FormEvent) => {
    event.preventDefault();
    attempt(() => backend.editAccount({ id: account.id, name, shareDevConfig, shareSsh }));
  };

  return (
    <Dialog title={account.email ?? account.name} busy={busy} onClose={onClose}>
      {problem && <ProblemNote problem={problem} />}
      <form onSubmit={save}>
        <label className="field">
          {t("name")}
          <input
            required
            maxLength={40}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <Check
          label={t("shareDev")}
          hint={t("shareDevHint")}
          checked={shareDevConfig}
          onChange={setShareDevConfig}
        />
        <Check
          label={t("shareSsh")}
          hint={t("shareSshHint")}
          checked={shareSsh}
          onChange={setShareSsh}
        />
        <div className="actions">
          <button type="button" className="button" disabled={busy} onClick={onSignIn}>
            {t("signInAgain")}
          </button>
          <button
            type="button"
            className="button danger"
            disabled={busy}
            onClick={() => {
              setProblem(null);
              setRemoving(true);
            }}
          >
            {t("removeAccount")}
          </button>
        </div>
        <footer>
          <button type="button" className="button" disabled={busy} onClick={onClose}>
            {t("cancel")}
          </button>
          <button className="button primary" disabled={busy || !name.trim()}>
            {t("save")}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}
