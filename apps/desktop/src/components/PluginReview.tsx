import { Button, Dialog, Note } from "@antigravity-agent/ui";
import { useEffect, useState } from "react";
import { type Account, backend, type PluginCommands, type Problem, toProblem } from "../backend";
import { useI18n } from "../i18n";
import { ProblemNote } from "./ui";

const KINDS = { hook: "runsHook", server: "runsServer", sidecar: "runsSidecar" } as const;

/** Shows what a plugin runs by itself before it is turned on. One without any is turned on
 * right away. */
export function PluginReview({ account, name, onClose, onDone }: {
  account: Account;
  name: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useI18n();
  const [found, setFound] = useState<PluginCommands | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  useEffect(() => {
    let current = true;
    backend.pluginCommands(account.id, name).then(
      (commands) => current && setFound(commands),
      (error) => current && setProblem(toProblem(error)),
    );
    return () => {
      current = false;
    };
  }, [account.id, name]);
  const turnOn = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await backend.turnExtra(account.id, "plugin", name, true);
      onDone();
    } catch (error) {
      setProblem(toProblem(error));
      setBusy(false);
    }
  };
  return (
    <Dialog
      wide
      title={t("runsTitle", { name })}
      close={t("close")}
      busy={busy}
      onClose={onClose}
      actions={
        <>
          <Button disabled={busy} onClick={onClose}>
            {t("runsLeaveOff")}
          </Button>
          <Button kind="main" busy={busy} disabled={!found} onClick={turnOn}>
            {t("runsTurnOn")}
          </Button>
        </>
      }
    >
      {problem && <ProblemNote problem={problem} />}
      <p>{t("runsHint")}</p>
      {!found && !problem && <p className="details-note">{t("loading")}</p>}
      {found && found.unclear.length > 0 && (
        <Note kind="care">{t("runsUnclear", { files: found.unclear.join(", ") })}</Note>
      )}
      {found && found.runs.length > 0 && (
        <ul className="plugin-runs">
          {found.runs.map(({ kind, when, command }, i) => (
            <li key={i}>
              <span>
                {t(KINDS[kind])}
                {when && <small> · {when}</small>}
              </span>
              <code>{command}</code>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
