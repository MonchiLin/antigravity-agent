import { Button, Dialog, TextField } from "@antigravity-agent/ui";
import { open as pickPath } from "@tauri-apps/plugin-dialog";
import { FolderOpen } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { type Account, backend, type Problem, toProblem } from "../backend";
import { useI18n } from "../i18n";
import { ProblemNote } from "./ui";

/** Installs a plugin for one account. */
export function PluginDialog({ account, onClose, onAdded }: {
  account: Account;
  onClose: () => void;
  /** With the plugins that are off until the user has seen what they run. */
  onAdded: (review?: string[]) => void;
}) {
  const { t } = useI18n();
  const [source, setSource] = useState("");
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const form = useId();
  const choose = async () => {
    const path = await pickPath({ directory: true }).catch(() => null);
    if (path) setSource(path);
  };
  const install = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      onAdded(await backend.installPlugin(account.id, source));
    } catch (error) {
      setProblem(toProblem(error));
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={t("addPlugin")}
      close={t("close")}
      busy={busy}
      onClose={onClose}
      actions={
        <>
          <Button disabled={busy} onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button type="submit" form={form} kind="main" busy={busy} disabled={!source.trim()}>
            {t(busy ? "installing" : "installPlugin")}
          </Button>
        </>
      }
    >
      {problem && <ProblemNote problem={problem} />}
      <form id={form} className="dialog-form" onSubmit={install}>
        <TextField
          data-autofocus=""
          label={t("pluginSource")}
          hint={t("pluginSourceHint")}
          value={source}
          disabled={busy}
          onChange={(event) => setSource(event.target.value)}
        />
        <div>
          <Button icon={<FolderOpen />} disabled={busy} onClick={choose}>
            {t("chooseFolder")}
          </Button>
        </div>
      </form>
      <p className="dialog-note">{t("pluginNote", { name: account.name })}</p>
    </Dialog>
  );
}
