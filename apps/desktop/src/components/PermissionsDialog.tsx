import { Button, Dialog, IconButton, Note, Select, TextField } from "@antigravity-agent/ui";
import { TriangleAlert, X } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { type Account, backend, type Effect, type PermissionRule, type Problem, toProblem } from "../backend";
import { useI18n } from "../i18n";
import { usePrivate } from "../privacy";
import { ProblemNote } from "./ui";

const EFFECTS = [
  ["allow", "permissionAllow"],
  ["ask", "permissionAsk"],
  ["deny", "permissionDeny"],
] as const;
const KINDS = [
  ["command", "permissionCommand", "git status"],
  ["write_file", "permissionWrite", "/path/to/folder"],
  ["read_file", "permissionRead", "/path/to/folder"],
  ["read_url", "permissionUrl", "github.com"],
  ["mcp", "permissionMcp", "server/*"],
] as const;
/** The whole computer or everything of a kind. */
const everything = (target: string) => /^(\*|regex:\s*\(?\.[*+]\)?|\/|[a-z]:[\\/]?)$/i.test(target.trim());

/** The kind of a rule in the user's words, and what it is about. */
function parts(rule: string) {
  const [, action, target] = /^(\w+)\((.*)\)$/s.exec(rule) ?? [];
  const kind = KINDS.find(([id]) => id === action);
  return kind && target ? ([kind[1], target] as const) : ([null, rule] as const);
}

/** What agy may do without asking when it runs as this account. Each change is saved at once. */
export function PermissionsDialog({ account, onClose }: { account: Account; onClose: () => void }) {
  const { t } = useI18n();
  const shown = usePrivate();
  const [rules, setRules] = useState<PermissionRule[] | null>(null);
  const [effect, setEffect] = useState<Effect>("ask");
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>("command");
  const [target, setTarget] = useState("");
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

  const load = useCallback(
    () => backend.listPermissions(account.id).then(setRules, (error) => setProblem(toProblem(error))),
    [account.id],
  );
  useEffect(() => {
    load();
  }, [load]);

  const act = async (action: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    let done = true;
    try {
      await action();
    } catch (error) {
      done = false;
      setProblem(toProblem(error));
    }
    await load();
    setBusy(false);
    return done;
  };
  const add = async (event?: FormEvent) => {
    event?.preventDefault();
    if (busy || !target.trim()) return;
    if (effect === "allow" && everything(target) && !asking) return setAsking(true);
    setAsking(false);
    if (await act(() => backend.addPermission(account.id, effect, `${kind}(${target.trim()})`))) setTarget("");
  };
  return (
    <Dialog wide title={t("permissionsTitle", { name: account.name })} close={t("close")} onClose={onClose}>
      {problem && <ProblemNote problem={problem} />}
      <p>{t("permissionsText")}</p>
      {rules && (
        <form className="permission-add" onSubmit={add}>
          <Select
            label={t("permissionEffect")}
            value={effect}
            onChange={(event) => {
              setEffect(event.target.value as Effect);
              setAsking(false);
            }}
          >
            {EFFECTS.map(([id, name]) => (
              <option key={id} value={id}>
                {t(name)}
              </option>
            ))}
          </Select>
          <Select
            label={t("permissionKind")}
            value={kind}
            onChange={(event) => {
              setKind(event.target.value as typeof kind);
              setAsking(false);
            }}
          >
            {KINDS.map(([id, name]) => (
              <option key={id} value={id}>
                {t(name)}
              </option>
            ))}
          </Select>
          <div>
            <TextField
              label={t("permissionTarget")}
              placeholder={KINDS.find(([id]) => id === kind)?.[2]}
              hint={kind === "command" ? t("permissionStart") : undefined}
              maxLength={300}
              value={target}
              onChange={(event) => {
                setTarget(event.target.value);
                setAsking(false);
              }}
            />
            <Button type="submit" busy={busy} disabled={!target.trim()}>
              {t("add")}
            </Button>
          </div>
        </form>
      )}
      {asking && (
        <Note
          kind="care"
          action={
            <Button small kind="danger" onClick={() => add()}>
              {t("permissionAllowAll")}
            </Button>
          }
          close={t("close")}
          onClose={() => setAsking(false)}
        >
          {t("permissionWide")}
        </Note>
      )}
      {!rules && !problem && <p className="details-note">{t("loading")}</p>}
      {rules &&
        EFFECTS.map(([id, name]) => {
          const mine = rules.filter((r) => r.effect === id);
          return (
            <section key={id} className="permission-list" aria-label={t(name)}>
              <h3>{t(name)}</h3>
              {mine.length === 0 && <p className="details-note">{t("extrasNone")}</p>}
              {mine.map(({ rule, shown: written, flaw, instead }) => {
                const [name, target] = parts(written);
                return (
                  <div key={rule}>
                    <span>
                      {name && <span>{t(name)}</span>}
                      <code>{shown(target)}</code>
                      {flaw && (
                        <small data-care={instead ? "" : undefined}>
                          {instead && <TriangleAlert />}
                          {t(flaw === "exact" ? "permissionExact" : id === "allow" ? "permissionLoose" : "permissionLeaky")}
                        </small>
                      )}
                    </span>
                    {instead && (
                      <Button
                        small
                        aria-label={`${t("permissionFix")}: ${shown(written)}`}
                        disabled={busy}
                        onClick={() => act(() => backend.addPermission(account.id, id, instead))}
                      >
                        {t("permissionFix")}
                      </Button>
                    )}
                    <IconButton
                      small
                      name={t("removeNamed", { name: shown(written) })}
                      disabled={busy}
                      onClick={() => act(() => backend.removePermission(account.id, id, rule))}
                    >
                      <X />
                    </IconButton>
                  </div>
                );
              })}
            </section>
          );
        })}
    </Dialog>
  );
}
