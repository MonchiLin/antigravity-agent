import { Button, Cell, Checkbox, type Column, Letter, levelOf, Line, List, Menu, Meter } from "@antigravity-agent/ui";
import { TriangleAlert } from "lucide-react";
import { type RefObject, useRef } from "react";
import { type Account, type Bucket, type Settings } from "../backend";
import { describe, duration, moment, oldBecause, useI18n } from "../i18n";
import { endOf, mainLimits, otherWeek, resetTime } from "../limits";
import { usePrivate } from "../privacy";
import { backAt, byQuota, isBlocked, isOld, isUsedUp, left, needsSignIn, needsUser, percent, type QuotaWindow, wasReset } from "../quota";
import { useShell } from "../shell";
import { OpenApp, useAccountMenu } from "./account";
import { Grip, Old } from "./ui";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Only the largest unit: it is a guess anyway. */
const roughly = (time: number) =>
  time < HOUR ? time : time < 2 * DAY ? Math.round(time / HOUR) * HOUR : Math.round(time / DAY) * DAY;

/** Accounts with their limits, one line each. */
export function AccountList({ accounts, chosen, onChoose, full, compact, resetDisplay, picked, onPick, reorder, comparison }: {
  accounts: Account[];
  comparison?: QuotaWindow;
  chosen: string | null;
  onChoose: (id: string) => void;
  /** Two rows of text and a menu, for the page about accounts. */
  full?: boolean;
  /** Single-line dense layout on the Accounts page. */
  compact?: boolean;
  /** Controls visibility of reset countdown text next to quota bars. */
  resetDisplay?: Settings["resetDisplay"];
  /** While several are being chosen. */
  picked?: ReadonlySet<string>;
  onPick?: (id: string) => void;
  /** Missing while the order isn't the user's own. */
  reorder?: (account: Account, index: number) => { onMove: (step: -1 | 1) => void; onDrop: (target: string) => void };
}) {
  const { t } = useI18n();
  const { state, now, accounts: all } = useShell();
  const period = comparison ?? "both";
  const dense = !!(full && compact);
  const effectiveReset = resetDisplay ?? state.settings.resetDisplay;
  const showModel = period !== "both" && new Set(accounts.map((a) => a.quota?.groups[0]?.name).filter(Boolean)).size > 1;
  const other = dense ? undefined : accounts.find((a) => otherWeek(a))?.quota?.groups[1]?.name.split(" ")[0];
  // Numbers from hours ago don't make an account the best one while others have new ones.
  const known = (comparison ? accounts : all).filter((a) => left(a) !== null);
  const current = known.filter((a) => !isOld(a, state.settings.refreshMinutes, now));
  const compared = current.length > 0 ? current : known;
  const first = compared.length > 1 ? compared.sort(byQuota)[0] : undefined;
  // Without a pace yet, the column would only take the room of the meters.
  const paced = !dense && accounts.some((a) => endOf(a, now) || typeof mainLimits(a).week?.pace === "number");
  const columns: Column[] = [
    ...(picked ? [{ id: "pick", width: "16px" }] : reorder ? [{ id: "grip", width: "16px" }] : []),
    { id: "name", width: dense ? "minmax(80px, 1.35fr)" : full ? "minmax(72px, 1.5fr)" : "minmax(80px, 1.5fr)" },
    ...(period === "both" ? [
      { id: "short", width: dense ? "minmax(72px, 1.2fr)" : "minmax(64px, 1.25fr)", title: t("shortLeft"), from: dense ? 440 : full ? 600 : 440 } as const,
    ] : []),
    { id: "main", width: dense ? "minmax(84px, 1.35fr)" : "minmax(84px, 1.4fr)", title: t(comparison === "5h" ? "shortLeft" : "weekLeft") },
    ...(other ? [{ id: "other", width: "48px", title: other, end: true, from: full ? 760 : 600 } as const] : []),
    ...(paced ? [{ id: "lasts", width: "72px", title: t("lasts"), from: full ? 760 : 600 } as const] : []),
    ...(state.app && !dense ? [{ id: "app", width: "88px", from: full ? 440 : 600 } as const] : []),
    ...(full ? [{ id: "menu", width: "26px" }] : []),
  ];
  return (
    <div data-reset-display={effectiveReset}>
      <List label={t("accounts")} columns={columns} raised={!full} tall={full && !dense}>
        {accounts.map((account, index) => (
          <AccountLine
            key={account.id}
            account={account}
            period={period}
            showModel={showModel}
            first={account.id === first?.id}
            other={!!other}
            paced={paced}
            chosen={chosen === account.id}
            full={full}
            dense={dense}
            resetDisplay={effectiveReset}
            picked={picked?.has(account.id)}
            onOpen={() => (picked ? onPick?.(account.id) : onChoose(account.id))}
            reorder={reorder?.(account, index)}
          />
        ))}
      </List>
    </div>
  );
}

function AccountLine({ account, period, showModel, first, other, paced, chosen, full, dense, resetDisplay, picked, onOpen, reorder }: {
  account: Account;
  period: QuotaWindow;
  showModel: boolean;
  /** The one to use next. */
  first: boolean;
  other: boolean;
  paced: boolean;
  chosen: boolean;
  full: boolean | undefined;
  dense: boolean;
  resetDisplay: Settings["resetDisplay"];
  picked: boolean | undefined;
  onOpen: () => void;
  reorder: { onMove: (step: -1 | 1) => void; onDrop: (target: string) => void } | undefined;
}) {
  const { t, language } = useI18n();
  const shown = usePrivate();
  const { now, state, signIn } = useShell();
  const line = useRef<HTMLLIElement>(null);
  const { week, short } = mainLimits(account);
  const fiveHour = (
    <Left
      name={t("fiveHour")}
      bucket={short}
      blocked={!!short && isBlocked(account.quota, short)}
      faded={period === "both"}
      resetDisplay={resetDisplay}
    />
  );
  const rest = otherWeek(account);
  const end = endOf(account, now);
  const stopped = needsUser(account) || account.paused;
  const plan = account.plan && (account.plan.id === "free-tier" ? t("freePlan") : account.plan.name.replace(/^Google AI /, ""));
  const why = account.paused ? t("paused") : shown(describe(t, account.problem ?? { code: "unknown", detail: null }));
  const about = shown(account.note || (account.email ?? ""));
  const old = oldBecause(t, language, account, state.settings.refreshMinutes, now);
  const picking = picked !== undefined;
  const wide = full ? 760 : 600;
  return (
    <Line
      ref={line}
      item={reorder && { kind: "account", id: account.id }}
      name={t(picking ? "chooseNamed" : "detailsOf", { name: account.name })}
      chosen={picking ? picked : chosen}
      faded={account.paused}
      open={onOpen}
    >
      {picking ? (
        <Cell>
          <Checkbox hideLabel label={t("chooseNamed", { name: account.name })} checked={picked} onChange={onOpen} />
        </Cell>
      ) : (
        reorder && (
          <Cell>
            <Grip name={account.name} {...reorder} />
          </Cell>
        )
      )}
      <Cell>
        <Letter name={account.name} hue={account.color} />
        {full && !dense ? (
          <span className="two-rows">
            <span>
              <strong title={account.name}>{account.name}</strong>
              {old && <Old why={old} />}
              {first && <First account={account} />}
              {showModel && <small>{account.quota?.groups[0]?.name}</small>}
              {plan && <small>{plan}</small>}
            </span>
            <span>
              {account.tags.slice(0, 2).map((tag) => (
                <small key={tag} className="tag-small">
                  {tag}
                </small>
              ))}
              {account.tags.length > 2 && (
                <small className="tag-small" title={account.tags.slice(2).join(", ")}>
                  +{account.tags.length - 2}
                </small>
              )}
              <small title={about}>{about}</small>
            </span>
          </span>
        ) : (
          <>
            <strong title={account.name}>{account.name}</strong>
            {dense && needsUser(account) && (
              <span className="compact-alert" title={why} aria-label={why}>
                <TriangleAlert className="need-icon" data-bad="" />
              </span>
            )}
            {old && <Old why={old} />}
            {first ? <First account={account} /> : !dense && plan && <small>{plan}</small>}
            {dense && showModel && <small>{account.quota?.groups[0]?.name}</small>}
          </>
        )}
      </Cell>
      {period === "both" && <Cell from={dense ? 440 : full ? 600 : 440}>{!stopped && fiveHour}</Cell>}
      <Cell>
        {stopped ? (
          <span className={account.paused ? "stopped" : "bad"} title={account.paused ? t("pausedHint") : why}>
            {why}
          </span>
        ) : period === "5h" ? fiveHour : (
          <Left name={t("weekly")} bucket={week} resetDisplay={resetDisplay} />
        )}
      </Cell>
      {other && (
        <Cell end from={wide}>
          {!stopped && rest && !wasReset(rest) && (
            <span className="value" data-level={levelOf(rest.remaining)}>
              {percent(rest.remaining)}
            </span>
          )}
        </Cell>
      )}
      {paced && (
        <Cell soft from={wide}>
          {!stopped &&
            (end ? (
              <span className="soon" title={t("runsOut", { time: duration(language, end - now), at: moment(language, end, now) })}>
                {duration(language, roughly(end - now))}
              </span>
            ) : (
              typeof week?.pace === "number" && t("enough")
            ))}
        </Cell>
      )}
      {state.app && !dense && (
        <Cell end from={full ? 440 : 600}>
          {account.paused ? null : needsSignIn(account) ? (
            <Button small onClick={() => signIn(account)}>
              {t("signInAgain")}
            </Button>
          ) : (
            <OpenApp account={account} kind="quiet" small />
          )}
        </Cell>
      )}
      {full && (
        <Cell>
          <AccountMenu account={account} area={line} />
        </Cell>
      )}
    </Line>
  );
}

function AccountMenu({ account, area }: { account: Account; area: RefObject<HTMLElement | null> }) {
  const { t } = useI18n();
  return <Menu small label={t("accountActions", { name: account.name })} area={area} items={useAccountMenu(account)} />;
}

/** The account with the most left. With nothing left anywhere, it is the one that can be
 * used again first. */
function First({ account }: { account: Account }) {
  const { t, language } = useI18n();
  const { now } = useShell();
  if (!isUsedUp(left(account) ?? 1))
    return (
      <span className="best" title={t("bestHint")}>
        {t("best")}
      </span>
    );
  const back = backAt(account);
  return (
    back && (
      <span className="best" data-later="" title={t("backFirstHint", { at: moment(language, back, now) })}>
        {t("backFirst")}
      </span>
    )
  );
}

/** A limit in the space of a cell. The reset only shows while there is room. */
function Left({ name, bucket, blocked, faded, resetDisplay = "always" }: {
  name: string;
  bucket: Bucket | undefined;
  blocked?: boolean;
  faded?: boolean;
  resetDisplay?: Settings["resetDisplay"];
}) {
  const { t, language } = useI18n();
  const { now } = useShell();
  if (!bucket)
    return (
      <span className="value" title={t("noLimit")}>
        –
      </span>
    );
  if (blocked)
    return (
      <span className="value" title={t("weekUsedUp")}>
        –
      </span>
    );
  if (wasReset(bucket)) return <small>{t("resetNow")}</small>;
  const reset = resetTime(bucket);
  return (
    <span className="left" title={reset ? t("resetsAt", { at: moment(language, reset, now) }) : undefined}>
      <Meter name={name} left={bucket.remaining} faded={faded} />
      <b className="value" data-level={levelOf(bucket.remaining)} data-faded={faded || undefined}>
        {percent(bucket.remaining)}
      </b>
      {reset && resetDisplay !== "hidden" && <small>{moment(language, reset, now, true)}</small>}
    </span>
  );
}
