import { Button, Cell, Checkbox, Empty, Line, List } from "@antigravity-agent/ui";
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
  /** Asked before the originals are deleted. */
  const [clearing, setClearing] = useState(false);
  const [leftovers, setLeftovers] = useState({ count: 0, bytes: 0 });
  /** Asked before those are deleted. */
  const [sweeping, setSweeping] = useState(false);
  // biome-ignore lint: what is left can change with the list
  useEffect(() => {
    let current = true;
    backend.countLeftovers(account.id).then((found) => current && setLeftovers(found), () => {});
    return () => {
      current = false;
    };
  }, [account.id, list]);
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

  /** Shows what is true afterwards, also when something went wrong. */
  const act = async (action: () => Promise<string>) => {
    setBusy(true);
    setProblem(null);
    try {
      notify({ text: await action() });
      setChosen(new Set());
    } catch (error) {
      setProblem(toProblem(error));
    }
    await backend.listConversations(account.id).then(setList, () => {});
    setClearing(false);
    setSweeping(false);
    setBusy(false);
  };
  const shrink = () =>
    act(async () => {
      const { count, freed } = await backend.shrinkConversations(
        account.id,
        picked.map((c) => c.id),
      );
      return count ? t("shrunkDone", { n: count, size: sizeText(freed) }) : t("shrunkNone");
    });
  const kept = list?.filter((c) => c.original !== null) ?? [];
  const only = picked.length === 1 && picked[0].original !== null ? picked[0] : undefined;

  const toggle = (id: string) => {
    const next = new Set(chosen);
    if (!next.delete(id)) next.add(id);
    setChosen(next);
  };

  return (
    <>
      {problem && <ProblemNote problem={problem} />}
      <div className="tab-head">
        <p>{t("conversationsHint")}</p>
        <Button small onClick={() => go({ name: "talks", account: account.id })}>
          {t("readTalks")}
        </Button>
      </div>
      {!list && !problem && <p className="details-note">{t("loading")}</p>}
      {list?.length === 0 && <Empty title={t("noConversations")} />}
      {list && leftovers.count > 0 && (
        <div className="tab-head" role={sweeping ? "alert" : undefined}>
          <p>{t(sweeping ? "leftoversAsk" : "leftovers", { n: leftovers.count, size: sizeText(leftovers.bytes) })}</p>
          {sweeping && (
            <Button small disabled={busy} onClick={() => setSweeping(false)}>
              {t("cancel")}
            </Button>
          )}
          <Button
            small
            kind={sweeping ? "danger" : undefined}
            disabled={busy}
            onClick={() =>
              sweeping
                ? act(() => backend.deleteLeftovers(account.id).then(() => t("leftoversDeleted")))
                : setSweeping(true)
            }
          >
            {t(sweeping ? "deleteForGood" : "deleteThese")}
          </Button>
        </div>
      )}
      {list && list.length > 0 && (
        <>
          <div className="tab-head" role="group" aria-label={t("olderThan")}>
            <p>{t("conversationsTotal", { n: list.length, size: total(list) })}</p>
            <span>{t("olderThan")}</span>
            {AGES.map((n) => (
              <Button key={n} small disabled={busy} onClick={() => pick(n)}>
                {t("days", { n })}
              </Button>
            ))}
          </div>
          {kept.length > 0 && (
            <div className="tab-head" role={clearing ? "alert" : undefined}>
              <p>
                {t(clearing ? "originalsAsk" : "originals", {
                  n: kept.length,
                  size: sizeText(kept.reduce((sum, c) => sum + (c.original ?? 0), 0)),
                })}
              </p>
              {clearing && (
                <Button small disabled={busy} onClick={() => setClearing(false)}>
                  {t("cancel")}
                </Button>
              )}
              <Button
                small
                kind={clearing ? "danger" : undefined}
                disabled={busy}
                onClick={() =>
                  clearing
                    ? act(() => backend.deleteOriginals(account.id).then(() => t("originalsDeleted")))
                    : setClearing(true)
                }
              >
                {t(clearing ? "deleteForGood" : "originalsDelete")}
              </Button>
            </div>
          )}
          <div className="tab-list">
            <List
              label={t("conversations")}
              columns={[
                { id: "pick", width: "16px" },
                { id: "title", width: "minmax(0, 1fr)" },
                { id: "open", width: "auto", from: 440 },
                { id: "size", width: "76px", end: true },
                { id: "day", width: "84px", end: true, from: 440 },
              ]}
            >
              {list.map((c) => {
                const title = c.title || t("untitled");
                const fixed = c.open || busy;
                return (
                  <Line key={c.id} name={title} chosen={chosen.has(c.id)} open={fixed ? undefined : () => toggle(c.id)}>
                    <Cell>
                      <Checkbox hideLabel label={title} checked={chosen.has(c.id)} disabled={fixed} onChange={() => toggle(c.id)} />
                    </Cell>
                    <Cell>
                      <span title={title}>{title}</span>
                    </Cell>
                    <Cell soft from={440}>
                      {c.open ? t("openNow") : c.original !== null && t("shrunk")}
                    </Cell>
                    <Cell soft end>
                      {c.size}
                    </Cell>
                    <Cell soft end from={440}>
                      {c.day}
                    </Cell>
                  </Line>
                );
              })}
            </List>
          </div>
          {picked.length > 0 && (
            <div className="several" role={asking ? "alert" : undefined}>
              <p>
                {asking
                  ? t("deleteAsk", { n: picked.length })
                  : t("picked", { n: picked.length, size: total(picked) })}
              </p>
              <Button small disabled={busy} onClick={() => (asking ? setAsking(false) : setChosen(new Set()))}>
                {t("cancel")}
              </Button>
              {!asking && only && (
                <Button
                  small
                  disabled={busy}
                  title={t("unshrinkHint")}
                  onClick={() =>
                    act(() => backend.unshrinkConversation(account.id, only.id).then(() => t("unshrunkDone")))
                  }
                >
                  {t("unshrink")}
                </Button>
              )}
              {!asking && picked.some((c) => c.original === null) && (
                <Button small busy={busy} title={t("shrinkHint")} onClick={shrink}>
                  {t("shrink")}
                </Button>
              )}
              <Button small kind="danger" disabled={busy && !asking} busy={busy && asking} onClick={asking ? remove : () => setAsking(true)}>
                {t(asking ? "deleteForGood" : "deleteThese")}
              </Button>
            </div>
          )}
        </>
      )}
    </>
  );
}
