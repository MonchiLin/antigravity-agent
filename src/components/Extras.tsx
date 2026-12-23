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
import { ProblemNote, Toggle } from "./ui";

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
    <section className="card">
      <h2>{title}</h2>
      {list.length === 0 && <p className="muted">{t("extrasNone")}</p>}
      {list.map(({ name, on, shared }) => (
        <Toggle
          key={name}
          label={name}
          hint={shared ? t("extrasShared") : undefined}
          checked={on}
          disabled={busy}
          onChange={(on) => turn(kind, name, on)}
        />
      ))}
    </section>
  );

  return (
    <div className="part">
      {problem && <ProblemNote problem={problem} />}
      <p className="muted">{t("extrasHint")}</p>
      {!extras && !problem && <p className="muted">{t("loading")}</p>}
      {extras && (
        <>
          {switches(t("extrasPlugins"), "plugin", extras.plugins)}
          {switches(t("extrasServers"), "mcp", extras.servers)}
          <section className="card">
            <h2>Skills ({extras.skills.length})</h2>
            <p className="muted">{t("skillsHint")}</p>
            <ul className="skills">
              {extras.skills.map(({ name, shared }) => (
                <li key={name}>
                  {name}
                  {shared && <small> · {t("extrasShared")}</small>}
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
