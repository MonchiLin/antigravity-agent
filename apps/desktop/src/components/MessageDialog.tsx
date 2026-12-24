import { Button, Dialog, TextArea } from "@antigravity-agent/ui";
import { type FormEvent, type KeyboardEvent, useContext, useId, useState } from "react";
import { backend, type Problem, type Project, toProblem } from "../backend";
import { useI18n } from "../i18n";
import { useShell } from "../shell";
import { SavedMessages } from "./SavedMessages";
import { Notify, ProblemNote } from "./ui";

/** Opens a project with a first message for agy. */
export function MessageDialog({ project, first = "", onClose }: {
  project: Project;
  /** Stands in the field at the beginning. */
  first?: string;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const { accounts } = useShell();
  const notify = useContext(Notify);
  const [text, setText] = useState(first);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const form = useId();
  const account = accounts.find((a) => a.id === project.accountId);
  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !text.trim()) return;
    setBusy(true);
    setProblem(null);
    try {
      const complete = await backend.openWithMessage(project.id, text);
      onClose();
      notify({
        text: t(complete ? "projectOpened" : "openedWithoutModel", {
          name: project.name,
          model: project.model?.name ?? "",
        }),
      });
    } catch (error) {
      // What was typed stays.
      setProblem(toProblem(error));
      setBusy(false);
    }
  };
  const keys = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey) || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.currentTarget.form?.requestSubmit();
  };
  return (
    <Dialog
      title={t("messageTitle", { name: project.name })}
      close={t("close")}
      busy={busy}
      onClose={onClose}
      actions={
        <>
          <Button disabled={busy} onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button type="submit" form={form} kind="main" busy={busy} disabled={!text.trim()}>
            {t("open")}
          </Button>
        </>
      }
    >
      {problem && <ProblemNote problem={problem} />}
      <form id={form} className="dialog-form" onSubmit={send}>
        <SavedMessages project={project} text={text} onChoose={setText} onProblem={setProblem} />
        <TextArea
          data-autofocus=""
          label={t("message")}
          hint={t("messageHint", { account: account?.name ?? "" })}
          rows={6}
          maxLength={6000}
          value={text}
          onKeyDown={keys}
          onChange={(event) => setText(event.target.value)}
        />
      </form>
    </Dialog>
  );
}
