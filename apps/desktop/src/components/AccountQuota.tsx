import { Segments } from "@antigravity-agent/ui";
import { useState } from "react";
import type { Account } from "../backend";
import { ago, useI18n } from "../i18n";
import { limitName, mainLimits } from "../limits";
import { needsSignIn } from "../quota";
import { useShell } from "../shell";
import { LimitCurve, useHistory } from "./LimitCurve";
import { ProblemNote } from "./ui";
import { PlanWorth, Worth } from "./Worth";

const RANGES = [1, 7, 30];

/** All limits of an account, the most important one first. */
export function AccountQuota({ account }: { account: Account }) {
  const { t, language } = useI18n();
  const { state, now } = useShell();
  const { points, problem } = useHistory(account);
  const [days, setDays] = useState(7);
  const { week } = mainLimits(account);
  if (!account.quota)
    return (
      <p className="details-note">
        {t(state.refreshing.includes(account.id) ? "checking" : account.paused ? "pausedHint" : "quotaUnknown")}
      </p>
    );
  // Its quota isn't checked, so only what was recorded is known.
  const past = account.paused || needsSignIn(account);
  const others = account.quota.groups.flatMap((group) =>
    group.buckets.filter((bucket) => past || bucket !== week).map((bucket) => ({ bucket, name: limitName(t, group, bucket) })),
  );
  const since = now / 1000 - days * 86_400;
  const recorded = points?.some(({ at, limits }) => at >= since && others.some(({ bucket }) => limits[bucket.id]));
  const line = { account, points: points ?? [], days };
  return (
    <div className="quota">
      {account.paused && <p className="details-note">{t("pausedHint")}</p>}
      <div className="quota-days">
        <Segments
          label={t("period")}
          value={days}
          options={RANGES.map((n) => ({ id: n, label: n === 1 ? t("lastDay") : t("lastDays", { n }) }))}
          onChange={setDays}
        />
      </div>
      {problem && <ProblemNote problem={problem} />}
      {week && !past && <LimitCurve key={`week ${days}`} {...line} bucket={week} name={t("weekly")} />}
      {past && points && !recorded && <p className="details-note">{t("historyNone")}</p>}
      {(past ? recorded : others.length > 0) && (
        <div className="limits-small" data-only={past || undefined}>
          {others.map(({ bucket, name }) => (
            <LimitCurve key={`${bucket.id} ${days}`} {...line} small past={past} bucket={bucket} name={name} />
          ))}
        </div>
      )}
      {!past && (() => {
        const cs = account.creditsState;
        if (cs?.kind === "available") {
          const level =
            cs.amount <= 0
              ? "least"
              : state.settings.creditsAlerts && cs.amount <= state.settings.creditsAlertThreshold
                ? "low"
                : undefined;
          return (
            <p className="quota-credits" title={t("updated", { time: ago(language, cs.checkedAt, now) })}>
              {t("credits")}{" "}
              <b className="value" data-level={level}>
                {cs.amount <= 0 ? t("creditsZero") : cs.amount.toLocaleString(language)}
              </b>
            </p>
          );
        }
        if (cs?.kind === "unreadable") {
          const known =
            account.credits !== null
              ? t("creditsLastKnown", { amount: account.credits.toLocaleString(language) })
              : undefined;
          return (
            <p className="quota-credits" title={known}>
              {t("credits")} <small>{t("creditsUnreadable")}</small>
            </p>
          );
        }
        if (cs?.kind === "unsupported") {
          return (
            <p className="quota-credits">
              {t("credits")} <small>{t("creditsUnsupported")}</small>
            </p>
          );
        }
        if (account.credits !== null && account.credits > 0) {
          return (
            <p className="quota-credits">
              {t("credits")} <b>{account.credits.toLocaleString(language)}</b>
            </p>
          );
        }
        return null;
      })()}
      <p className="details-note">{t("historyHint")}</p>
      {account.price && <PlanWorth account={account} price={account.price} />}
      {points && <Worth account={account} points={points} />}
    </div>
  );
}
