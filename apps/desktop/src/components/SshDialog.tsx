import { Button, Dialog, TextField } from "@antigravity-agent/ui";
import { type FormEvent, useId, useState } from "react";
import { backend, type Problem, toProblem } from "../backend";
import { useI18n } from "../i18n";
import { ProblemNote } from "./ui";

/** Adds a folder on another computer. */
export function SshDialog({
  onClose,
  onAdded,
}: {
  onClose: () => void;
  onAdded: (id: string) => void;
}) {
  const { t } = useI18n();
  const [host, setHost] = useState("");
  const [folder, setFolder] = useState("~/");
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const form = useId();
  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      onAdded(await backend.addSshProject(host, folder));
    } catch (error) {
      setProblem(toProblem(error));
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={t("addSsh")}
      close={t("close")}
      onClose={onClose}
      actions={
        <>
          <Button onClick={onClose}>{t("cancel")}</Button>
          <Button type="submit" form={form} kind="main" busy={busy} disabled={!host.trim() || !folder.trim()}>
            {t("add")}
          </Button>
        </>
      }
    >
      {problem && <ProblemNote problem={problem} />}
      <form id={form} className="dialog-form" onSubmit={save}>
        <TextField
          data-autofocus=""
          label={t("sshHost")}
          hint={t("sshHostHint")}
          value={host}
          onChange={(event) => setHost(event.target.value)}
        />
        <TextField label={t("sshFolder")} value={folder} onChange={(event) => setFolder(event.target.value)} />
      </form>
      <p className="dialog-note">{t("sshHint")}</p>
    </Dialog>
  );
}
