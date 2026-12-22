import { useContext, useEffect, useState } from "react";
import {
  type Account,
  backend,
  type Conversation,
  type Problem,
  toProblem,
} from "../backend";
import { useI18n } from "../i18n";
import { Dialog, Notify, ProblemNote } from "./ui";

const AGES = [7, 30, 90];

function sizeText(bytes: number): string {
  const [value, unit] =
    bytes >= 1024 ** 3
      ? [bytes / 1024 ** 3, "GB"]
      : bytes >= 1024 ** 2
        ? [bytes / 1024 ** 2, "MB"]
        : [bytes / 1024, "KB"];
  return `${value.toFixed(1)} ${unit}`;
}

export function ConversationsDialog({
  account,
  onClose,
}: {
  account: Account;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const notify = useContext(Notify);
  const [list, setList] = useState<Conversation[] | null>(null);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

  useEffect(() => {
    backend
      .listConversations(account.id)
      .then(setList, (error) => setProblem(toProblem(error)));
  }, [account.id]);

  const picked = list?.filter((c) => chosen.has(c.id)) ?? [];
  const total = (some: Conversation[]) => sizeText(some.reduce((sum, c) => sum + c.bytes, 0));

  const pick = (days: number) => {
    const limit = Date.now() - days * 86_400_000;
    setChosen(
      new Set(
        list?.filter((c) => !c.open && Date.parse(`${c.day}T23:59:59`) < limit).map((c) => c.id),
      ),
    );
  };

  const remove = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await backend.deleteConversations(
        account.id,
        picked.map((c) => c.id),
      );
      notify({ text: t("conversationsDeleted", { n: picked.length }) });
      setChosen(new Set());
      setList(await backend.listConversations(account.id));
    } catch (error) {
      setProblem(toProblem(error));
    }
    setAsking(false);
    setBusy(false);
  };

  return (
    <Dialog title={t("conversationsOf", { name: account.name })} busy={busy} onClose={onClose}>
      {problem && <ProblemNote problem={problem} />}
      <small>{t("conversationsHint")}</small>
      {!list && !problem && <p className="muted">{t("loading")}</p>}
      {list?.length === 0 && <p>{t("noConversations")}</p>}
      {list && list.length > 0 && (
        <>
          <p>{t("conversationsTotal", { n: list.length, size: total(list) })}</p>
          <div className="actions" role="group" aria-label={t("olderThan")}>
            <span className="muted">{t("olderThan")}</span>
            {AGES.map((n) => (
              <button key={n} className="button small" disabled={busy} onClick={() => pick(n)}>
                {t("days", { n })}
              </button>
            ))}
          </div>
          <ul className="conversations">
            {list.map((c) => (
              <li key={c.id}>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={chosen.has(c.id)}
                    disabled={c.open || busy}
                    onChange={(event) => {
                      const next = new Set(chosen);
                      if (event.target.checked) next.add(c.id);
                      else next.delete(c.id);
                      setChosen(next);
                    }}
                  />
                  <span>
                    {c.title || t("untitled")}
                    <small>
                      {c.day} · {c.size}
                      {c.open && ` · ${t("openNow")}`}
                    </small>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          {asking && <p className="problem">{t("deleteAsk", { n: picked.length })}</p>}
          <footer>
            {asking ? (
              <>
                <button className="button" disabled={busy} onClick={() => setAsking(false)}>
                  {t("cancel")}
                </button>
                <button className="button danger" disabled={busy} onClick={remove}>
                  {t("deleteForGood")}
                </button>
              </>
            ) : (
              <button
                className="button danger"
                disabled={picked.length === 0}
                onClick={() => setAsking(true)}
              >
                {t("deleteSelected", { n: picked.length, size: total(picked) })}
              </button>
            )}
          </footer>
        </>
      )}
    </Dialog>
  );
}
