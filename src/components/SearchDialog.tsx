import { useContext, useEffect, useState } from "react";
import { type Account, backend, type Found, type Problem, toProblem } from "../backend";
import { useI18n } from "../i18n";
import { usePrivate } from "../privacy";
import { Dialog, Notify, ProblemNote } from "./ui";

/** Finds conversations of all accounts and goes on with them. */
export function SearchDialog({ accounts, onClose }: { accounts: Account[]; onClose: () => void }) {
  const { t, language } = useI18n();
  const shown = usePrivate();
  const notify = useContext(Notify);
  const [text, setText] = useState("");
  const [found, setFound] = useState<{ text: string; list: Found[] } | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [opening, setOpening] = useState(false);
  const wanted = text.trim();

  useEffect(() => {
    // One letter is in everything, but one Chinese character can be a word.
    if (wanted.length < 2 && !/[^\p{ASCII}]/u.test(wanted)) return setFound(null);
    let current = true;
    const timer = setTimeout(() => {
      backend.searchConversations(wanted).then(
        (list) => {
          if (!current) return;
          setProblem(null);
          setFound({ text: wanted, list });
        },
        (error) => current && setProblem(toProblem(error)),
      );
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [wanted]);

  const goOn = async (item: Found, account: Account) => {
    setOpening(true);
    setProblem(null);
    try {
      await backend.resumeFound(item);
      onClose();
      notify({ text: t("continued", { name: account.name }) });
    } catch (error) {
      setProblem(toProblem(error));
      setOpening(false);
    }
  };

  return (
    <Dialog title={t("searchTalks")} onClose={onClose}>
      {problem && <ProblemNote problem={problem} />}
      <label className="field">
        <input
          data-autofocus
          type="search"
          aria-label={t("searchTalksField")}
          placeholder={t("searchTalksField")}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <small>{t("searchTalksHint")}</small>
      </label>
      <div aria-live="polite">
        {found?.list.length === 0 && <p>{t("noResults", { text: found.text })}</p>}
      </div>
      {found && found.list.length > 0 && (
        <ul className="found">
          {found.list.map((item) => {
            const account = accounts.find((a) => a.id === item.accountId);
            if (!account) return null;
            return (
              <li key={`${item.accountId} ${item.conversationId}`} data-color={account.color}>
                <div>
                  <h3>{shown(item.title) || t("untitled")}</h3>
                  {item.snippet && item.snippet.join("") !== item.title && (
                    <p>
                      {shown(item.snippet[0])}
                      <mark>{item.snippet[1]}</mark>
                      {shown(item.snippet[2])}
                    </p>
                  )}
                  <small title={shown(item.folder ?? "")}>
                    {account.name} · {new Date(item.changed.replace(" ", "T")).toLocaleDateString(language)}
                    {item.folder && ` · ${shown(item.folder)}`}
                  </small>
                </div>
                <button
                  className="button small"
                  disabled={opening || !item.folder || account.paused}
                  onClick={() => goOn(item, account)}
                >
                  {t("goOn")}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Dialog>
  );
}
