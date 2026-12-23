import { useEffect, useState } from "react";
import {
  type Account,
  backend,
  type Extra,
  type Extras,
  type Problem,
  toProblem,
} from "../backend";
import { useI18n } from "../i18n";
import { Check, Dialog, ProblemNote } from "./ui";

/** What an account can use, with agy's own switches where there are any. */
export function ExtrasDialog({ account, onClose }: { account: Account; onClose: () => void }) {
  const { t } = useI18n();
  const [extras, setExtras] = useState<Extras | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    backend.listExtras(account.id).then(setExtras, (error) => setProblem(toProblem(error)));
  }, [account.id]);

  const turn = async (kind: "plugin" | "mcp", name: string, on: boolean) => {
    setBusy(true);
    setProblem(null);
    try {
      await backend.turnExtra(account.id, kind, name, on);
      // Shows what is true now, not what was asked for.
      setExtras(await backend.listExtras(account.id));
    } catch (error) {
      setProblem(toProblem(error));
    }
    setBusy(false);
  };

  const switches = (title: string, kind: "plugin" | "mcp", list: Extra[]) => (
    <fieldset>
      <legend>{title}</legend>
      {list.length === 0 && <small>{t("extrasNone")}</small>}
      {list.map(({ name, on, shared }) => (
        <Check
          key={name}
          label={name}
          hint={shared ? t("extrasShared") : undefined}
          checked={on}
          disabled={busy}
          onChange={(on) => turn(kind, name, on)}
        />
      ))}
    </fieldset>
  );

  return (
    <Dialog title={t("extrasOf", { name: account.name })} onClose={onClose}>
      {problem && <ProblemNote problem={problem} />}
      <small>{t("extrasHint")}</small>
      {!extras && !problem && <p className="muted">{t("loading")}</p>}
      {extras && (
        <>
          {switches(t("extrasPlugins"), "plugin", extras.plugins)}
          {switches(t("extrasServers"), "mcp", extras.servers)}
          <fieldset>
            <legend>Skills ({extras.skills.length})</legend>
            <small>{t("skillsHint")}</small>
            <ul className="skills">
              {extras.skills.map(({ name, shared }) => (
                <li key={name}>
                  {name}
                  {shared && <small> · {t("extrasShared")}</small>}
                </li>
              ))}
            </ul>
          </fieldset>
        </>
      )}
    </Dialog>
  );
}
