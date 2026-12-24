import { Button, Dialog, Note, TextArea } from "@antigravity-agent/ui";
import { type FormEvent, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { backend, type Problem, type Rules, toProblem } from "../backend";
import { sizeText } from "../format";
import { useI18n } from "../i18n";
import { leftOut } from "../rules";
import { Notify, ProblemNote } from "./ui";

/** The rules of a project or an account. Nothing is written before the user saves. */
export function RulesDialog({ id, name, account, onClose }: {
  id: string;
  name: string;
  /** They are for all projects of an account. */
  account?: boolean;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const notify = useContext(Notify);
  const [rules, setRules] = useState<Rules | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  /** Asked before what was typed is thrown away. */
  const [leaving, setLeaving] = useState(false);
  const form = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const plain = (value: string) => value.replace(/\r\n/g, "\n");

  const load = useCallback(
    () =>
      backend.readRules(id).then(
        (found) => {
          setRules(found);
          setText(plain(found.text));
          setProblem(null);
        },
        (error) => setProblem(toProblem(error)),
      ),
    [id],
  );
  useEffect(() => {
    load();
  }, [load]);

  const changed = rules !== null && text !== plain(rules.text);
  const windows = rules?.text.includes("\r\n") ?? false;
  const out = useMemo(() => leftOut(text, windows), [text, windows]);
  /** Selects what agy leaves out, which also scrolls there. */
  const show = () => {
    const area = field.current;
    if (!area || !out) return;
    area.focus();
    // Only a changed selection scrolls, and only its end is brought into view.
    area.setSelectionRange(out.from, out.from);
    area.blur();
    area.focus();
    area.setSelectionRange(out.from, text.length, "backward");
  };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!rules || !changed) return;
    setBusy(true);
    setProblem(null);
    try {
      await backend.writeRules(id, rules.name, rules.text, text);
      onClose();
      notify({ text: t("saved") });
    } catch (error) {
      setProblem(toProblem(error));
      setBusy(false);
    }
  };
  const close = () => (changed && !leaving ? setLeaving(true) : onClose());
  return (
    <Dialog
      wide
      title={t("rulesTitle", { name })}
      close={t("close")}
      busy={busy}
      onClose={close}
      actions={
        <>
          <Button disabled={busy} onClick={close}>
            {t("cancel")}
          </Button>
          <Button type="submit" form={form} kind="main" busy={busy} disabled={!changed}>
            {t("save")}
          </Button>
        </>
      }
    >
      {leaving && changed && (
        <Note
          kind="care"
          action={
            <Button small kind="danger" onClick={onClose}>
              {t("rulesDiscard")}
            </Button>
          }
          close={t("close")}
          onClose={() => setLeaving(false)}
        >
          {t("rulesLeave")}
        </Note>
      )}
      {problem && <ProblemNote problem={problem} />}
      {problem?.code === "rules_changed" && (
        <div>
          <Button onClick={load}>{t("rulesReload")}</Button>
        </div>
      )}
      <p>{t(account ? "rulesAccount" : "rulesProject")}</p>
      {!rules && !problem && <p className="details-note">{t("loading")}</p>}
      {rules && (
        <form id={form} className="dialog-form rules-form" onSubmit={save}>
          {out && (
            <Note
              kind="care"
              action={
                <Button small onClick={show}>
                  {t("rulesOutShow")}
                </Button>
              }
            >
              {t("rulesOut", { size: sizeText(out.bytes) })}
            </Note>
          )}
          <TextArea
            ref={field}
            data-autofocus=""
            label={rules.name}
            hint={rules.also ? t("rulesAlso", { name: rules.also }) : undefined}
            rows={16}
            value={text}
            disabled={busy}
            onChange={(event) => {
              setText(event.target.value);
              setLeaving(false);
            }}
          />
        </form>
      )}
    </Dialog>
  );
}
