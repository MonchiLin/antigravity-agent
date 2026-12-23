import { type FormEvent, useState } from "react";
import { backend, type Problem, toProblem } from "../backend";
import { useI18n } from "../i18n";
import { Dialog, ProblemNote } from "./ui";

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
  const save = async (event: FormEvent) => {
    event.preventDefault();
    try {
      onAdded(await backend.addSshProject(host, folder));
    } catch (error) {
      setProblem(toProblem(error));
    }
  };
  return (
    <Dialog title={t("addSsh")} onClose={onClose}>
      {problem && <ProblemNote problem={problem} />}
      <form onSubmit={save}>
        <label className="field">
          {t("sshHost")}
          <input data-autofocus value={host} onChange={(event) => setHost(event.target.value)} />
          <small>{t("sshHostHint")}</small>
        </label>
        <label className="field">
          {t("sshFolder")}
          <input value={folder} onChange={(event) => setFolder(event.target.value)} />
        </label>
        <small>{t("sshHint")}</small>
        <footer>
          <button type="button" className="button" onClick={onClose}>
            {t("cancel")}
          </button>
          <button className="button primary" disabled={!host.trim() || !folder.trim()}>
            {t("add")}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}
