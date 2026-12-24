import { Button, IconButton, Options, Switch } from "@antigravity-agent/ui";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import {
  type Account,
  backend,
  type Extra,
  type Extras as Found,
  type Problem,
  toProblem,
} from "../backend";
import { useI18n } from "../i18n";
import { PluginDialog } from "./PluginDialog";
import { PluginReview } from "./PluginReview";
import { ServerDialog } from "./ServerDialog";
import { ProblemNote } from "./ui";

/** What an account can use, with agy's own switches where there are any. */
export function Extras({ account }: { account: Account }) {
  const { t } = useI18n();
  const [extras, setExtras] = useState<Found | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState<"plugin" | "mcp" | null>(null);
  /** Asked about before it is removed. */
  const [leaving, setLeaving] = useState<string | null>(null);
  /** Plugins whose commands the user should see, one after the other. */
  const [review, setReview] = useState<string[]>([]);
  /** The server that is being changed. */
  const [changing, setChanging] = useState<string | null>(null);

  const look = useCallback(
    () => backend.listExtras(account.id).then(setExtras, (error) => setProblem(toProblem(error))),
    [account.id],
  );
  useEffect(() => {
    look();
  }, [look]);

  const act = async (action: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    try {
      await action();
      // Shows what is true now, not what was asked for.
      setExtras(await backend.listExtras(account.id));
    } catch (error) {
      setProblem(toProblem(error));
    }
    setBusy(false);
  };

  const switches = (
    title: string,
    kind: "plugin" | "mcp",
    list: Extra[],
    more: {
      add: ReactNode;
      ask: (name: string) => string;
      remove: (name: string) => Promise<void>;
      change?: (name: string) => void;
    },
  ) => (
    <Options title={title}>
      {list.length === 0 && <p className="details-note">{t("extrasNone")}</p>}
      {list.map(({ name, on, shared }) =>
        leaving === `${kind} ${name}` ? (
          <div key={name} className="extra-leaving" role="alert">
            <p>{more.ask(name)}</p>
            <Button small disabled={busy} onClick={() => setLeaving(null)}>
              {t("cancel")}
            </Button>
            <Button small kind="danger" busy={busy} onClick={() => act(() => more.remove(name)).then(() => setLeaving(null))}>
              {t("remove")}
            </Button>
          </div>
        ) : (
          <div key={name} className="extra">
            <Switch
              label={name}
              hint={shared ? t("extrasShared") : undefined}
              checked={on}
              disabled={busy}
              onChange={(on) =>
                // Turning a plugin on is the moment to see what it runs.
                on && kind === "plugin"
                  ? act(async () => {
                      const { runs, unclear } = await backend.pluginCommands(account.id, name);
                      if (runs.length + unclear.length > 0) setReview([name]);
                      else await backend.turnExtra(account.id, kind, name, true);
                    })
                  : act(() => backend.turnExtra(account.id, kind, name, on))
              }
            />
            {!shared && more.change && (
              <IconButton
                small
                name={t("changeServer", { name })}
                disabled={busy}
                onClick={() => more.change?.(name)}
              >
                <Pencil />
              </IconButton>
            )}
            {!shared && (
              <IconButton
                small
                name={t("removeNamed", { name })}
                disabled={busy}
                onClick={() => setLeaving(`${kind} ${name}`)}
              >
                <Trash2 />
              </IconButton>
            )}
          </div>
        ),
      )}
      <div className="extra-add">{more.add}</div>
    </Options>
  );

  const Adding = adding === "plugin" ? PluginDialog : ServerDialog;
  return (
    <div className="options">
      {problem && <ProblemNote problem={problem} />}
      <p className="details-note">{t("extrasHint")}</p>
      {!extras && !problem && <p className="details-note">{t("loading")}</p>}
      {extras && (
        <>
          {switches(t("extrasPlugins"), "plugin", extras.plugins, {
            add: (
              <Button small icon={<Plus />} onClick={() => setAdding("plugin")}>
                {t("addPlugin")}
              </Button>
            ),
            ask: (name) => t("removePluginAsk", { name }),
            remove: (name) => backend.removePlugin(account.id, name),
          })}
          {switches(t("extrasServers"), "mcp", extras.servers, {
            add: (
              <Button small icon={<Plus />} onClick={() => setAdding("mcp")}>
                {t("addServer")}
              </Button>
            ),
            ask: (name) => t("removeServerAsk", { name }),
            remove: (name) => backend.removeMcpServer(account.id, name),
            change: setChanging,
          })}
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
      {changing !== null && (
        <ServerDialog
          account={account}
          name={changing}
          onClose={() => setChanging(null)}
          onAdded={() => {
            setChanging(null);
            look();
          }}
        />
      )}
      {review.length > 0 && (
        <PluginReview
          key={review[0]}
          account={account}
          name={review[0]}
          onClose={() => setReview(review.slice(1))}
          onDone={() => {
            setReview(review.slice(1));
            look();
          }}
        />
      )}
      {adding && (
        <Adding
          account={account}
          onClose={() => setAdding(null)}
          onAdded={(names?: string[]) => {
            setAdding(null);
            setReview(names ?? []);
            look();
          }}
        />
      )}
    </div>
  );
}
