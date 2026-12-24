import { Button, Dialog, TextArea, TextField } from "@antigravity-agent/ui";
import { type FormEvent, useId, useState } from "react";
import { type Account, backend, type Problem, toProblem } from "../backend";
import { useI18n } from "../i18n";
import { ProblemNote } from "./ui";

/** Adds an MCP server to one account. */
export function ServerDialog({ account, onClose, onAdded }: {
  account: Account;
  onClose: () => void;
  onAdded: () => void;
}) {
  const { t } = useI18n();
  const [server, setServer] = useState({ name: "", target: "", args: "", values: "" });
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const form = useId();
  // The same rule as in the core.
  const remote = /^https?:\/\//i.test(server.target.trim());
  const field = (key: keyof typeof server) => ({
    value: server[key],
    onChange: (event: { target: { value: string } }) => setServer({ ...server, [key]: event.target.value }),
  });
  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      await backend.addMcpServer(account.id, server);
      onAdded();
    } catch (error) {
      setProblem(toProblem(error));
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={t("addServer")}
      close={t("close")}
      onClose={onClose}
      actions={
        <>
          <Button onClick={onClose}>{t("cancel")}</Button>
          <Button type="submit" form={form} kind="main" busy={busy} disabled={!server.name.trim() || !server.target.trim()}>
            {t("add")}
          </Button>
        </>
      }
    >
      {problem && <ProblemNote problem={problem} />}
      <form id={form} className="dialog-form" onSubmit={save}>
        <TextField data-autofocus="" label={t("name")} maxLength={64} {...field("name")} />
        <TextField label={t("serverTarget")} hint={t("serverTargetHint")} {...field("target")} />
        {!remote && <TextArea label={t("serverArgs")} hint={t("serverArgsHint")} {...field("args")} />}
        <TextArea
          label={t(remote ? "serverHeaders" : "serverEnv")}
          hint={t(remote ? "serverHeadersHint" : "serverEnvHint")}
          {...field("values")}
        />
      </form>
      <p className="dialog-note">{t("serverNote", { name: account.name })}</p>
    </Dialog>
  );
}
