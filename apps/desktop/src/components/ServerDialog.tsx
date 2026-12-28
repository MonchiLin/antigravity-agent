import { Button, Dialog, TextArea, TextField } from "@antigravity-agent/ui";
import { type FormEvent, useEffect, useId, useState } from "react";
import { type Account, backend, type KnownServer, type Problem, toProblem } from "../backend";
import { useI18n } from "../i18n";
import { ProblemNote } from "./ui";

/** Adds an MCP server to one account, or changes one that it has. */
export function ServerDialog({ account, name, onClose, onAdded }: {
  account: Account;
  /** Of the one that is changed. */
  name?: string;
  onClose: () => void;
  onAdded: () => void;
}) {
  const { t } = useI18n();
  const [server, setServer] = useState({ name: name ?? "", target: "", args: "", values: "" });
  const [known, setKnown] = useState<KnownServer | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const form = useId();
  useEffect(() => {
    if (name === undefined) return;
    let current = true;
    backend.knownMcpServer(account.id, name).then(
      (found) => {
        if (!current) return;
        setKnown(found);
        setServer({ name, target: found.target ?? "", args: found.args ?? "", values: found.names.join("\n") });
      },
      (error) => current && setProblem(toProblem(error)),
    );
    return () => {
      current = false;
    };
  }, [account.id, name]);
  const changing = name !== undefined;
  const hidden = { target: known?.target === null, args: known?.args === null };
  // The same rule as in the core.
  const remote = hidden.target && !server.target.trim() ? known?.remote : /^https?:\/\//i.test(server.target.trim());
  const field = (key: keyof typeof server) => ({
    value: server[key],
    onChange: (event: { target: { value: string } }) => setServer({ ...server, [key]: event.target.value }),
  });
  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      await (changing ? backend.changeMcpServer : backend.addMcpServer)(account.id, server);
      onAdded();
    } catch (error) {
      setProblem(toProblem(error));
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={changing ? t("changeServer", { name }) : t("addServer")}
      close={t("close")}
      onClose={onClose}
      actions={
        <>
          <Button onClick={onClose}>{t("cancel")}</Button>
          <Button type="submit" form={form} kind="main" busy={busy} disabled={changing ? !known || (!hidden.target && !server.target.trim()) : !server.name.trim() || !server.target.trim()}>
            {t(changing ? "save" : "add")}
          </Button>
        </>
      }
    >
      {problem && <ProblemNote problem={problem} />}
      <form id={form} className="dialog-form" onSubmit={save}>
        {!changing && <TextField data-autofocus="" label={t("name")} maxLength={64} {...field("name")} />}
        <TextField
          data-autofocus={changing ? "" : undefined}
          label={t("serverTarget")}
          hint={t(hidden.target ? "serverHidden" : "serverTargetHint")}
          {...field("target")}
        />
        {!remote && (
          <TextArea
            label={t("serverArgs")}
            hint={t(hidden.args ? "serverHidden" : "serverArgsHint")}
            {...field("args")}
          />
        )}
        <TextArea
          label={t(remote ? "serverHeaders" : "serverEnv")}
          hint={
            known && known.names.length > 0
              ? t(remote ? "serverHeadersKeepHint" : "serverEnvKeepHint")
              : t(remote ? "serverHeadersHint" : "serverEnvHint")
          }
          {...field("values")}
        />
      </form>
      <p className="dialog-note">{t("serverNote", { name: account.name })}</p>
    </Dialog>
  );
}
