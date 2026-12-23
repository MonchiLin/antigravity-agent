import { useContext, useEffect, useState } from "react";
import {
  type Account,
  backend,
  type Conversation,
  type Problem,
  toProblem,
} from "../backend";
import { useI18n } from "../i18n";
import { useShell } from "../shell";
import { Notify, ProblemNote } from "./ui";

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

/** The account's conversations in the terminal, with the space they take. */
export function Conversations({ account }: { account: Account }) {
  const { t } = useI18n();
  const notify = useContext(Notify);
  const { go } = useShell();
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
    <div className="part">
      {problem && <ProblemNote problem={problem} />}
      <div className="part-head">
        <p className="muted">{t("conversationsHint")}</p>
        <button className="link" onClick={() => go({ name: "talks", account: account.id })}>
          {t("readTalks")}
        </button>
      </div>
      {!list && !problem && <p className="muted">{t("loading")}</p>}
      {list?.length === 0 && <p>{t("noConversations")}</p>}
      {list && list.length > 0 && (
        <>
          <div className="actions between" role="group" aria-label={t("olderThan")}>
            <p>{t("conversationsTotal", { n: list.length, size: total(list) })}</p>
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
          {picked.length > 0 && (
            <div className="bar" role={asking ? "alert" : undefined}>
              <p>
                {asking
                  ? t("deleteAsk", { n: picked.length })
                  : t("picked", { n: picked.length, size: total(picked) })}
              </p>
              <button
                className="button"
                disabled={busy}
                onClick={() => (asking ? setAsking(false) : setChosen(new Set()))}
              >
                {t("cancel")}
              </button>
              <button
                className="button danger"
                disabled={busy}
                onClick={asking ? remove : () => setAsking(true)}
              >
                {t(asking ? "deleteForGood" : "deleteThese")}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
