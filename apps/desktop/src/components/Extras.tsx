import { Options, Switch } from "@antigravity-agent/ui";
import { useEffect, useState } from "react";
import {
  type Account,
  backend,
  type Extra,
  type Extras as Found,
  type Problem,
  toProblem,
} from "../backend";
import { useI18n } from "../i18n";
import { ProblemNote } from "./ui";

/** What an account can use, with agy's own switches where there are any. */
export function Extras({ account }: { account: Account }) {
  const { t } = useI18n();
  const [extras, setExtras] = useState<Found | null>(null);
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
    <Options title={title}>
      {list.length === 0 && <p className="details-note">{t("extrasNone")}</p>}
      {list.map(({ name, on, shared }) => (
        <Switch
          key={name}
          label={name}
          hint={shared ? t("extrasShared") : undefined}
          checked={on}
          disabled={busy}
          onChange={(on) => turn(kind, name, on)}
        />
      ))}
    </Options>
  );

  return (
    <div className="options">
      {problem && <ProblemNote problem={problem} />}
      <p className="details-note">{t("extrasHint")}</p>
      {!extras && !problem && <p className="details-note">{t("loading")}</p>}
      {extras && (
        <>
          {switches(t("extrasPlugins"), "plugin", extras.plugins)}
          {switches(t("extrasServers"), "mcp", extras.servers)}
          <Options title={`Skills (${extras.skills.length})`} hint={t("skillsHint")}>
            <ul className="skills">
              {extras.skills.map(({ name, shared }) => (
                <li key={name}>
                  {name}
                  {shared && <small> · {t("extrasShared")}</small>}
                </li>
              ))}
            </ul>
          </Options>
        </>
      )}
    </div>
  );
}
