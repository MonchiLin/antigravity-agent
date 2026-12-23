import {
  Button,
  Cell,
  Curve,
  Details,
  Group,
  IconButton,
  Letter,
  Line,
  List,
  Meter,
  type Point,
} from "@antigravity-agent/ui";
import { Folder, MessageSquareText, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { type Account, backend, type Bucket, type QuotaPoint } from "../backend";
import { ago, duration, moment, useI18n } from "../i18n";
import { aheadOf, mainLimits, pastOf, resetTime } from "../limits";
import { usePrivate } from "../privacy";
import { needsUser, percent, wasReset } from "../quota";
import { useShell } from "../shell";
import { changedAt, useTalks } from "../talks";
import { AccountProblem, OpenApp } from "./account";

const DAY = 86_400_000;
const PAST = 7 * DAY;
const AHEAD = 4 * DAY;
/** Without a check for this long the app wasn't running, so the line stops. */
const GAP = DAY / 4;
const FEW = 4;

/** An account next to a list: what is left of it, and what it is used for. */
export function AccountDetails({ account, onClose }: { account: Account; onClose: () => void }) {
  const { t, language } = useI18n();
  const shown = usePrivate();
  const { state, now, go } = useShell();
  const { talks } = useTalks();
  const { week, short } = mainLimits(account);
  const usable = !account.paused && !needsUser(account);
  const projects = state.projects
    .filter((project) => project.accountId === account.id)
    .sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0));
  const own = (talks ?? []).filter((talk) => talk.accountId === account.id);
  const others = [
    ...(short ? [{ name: t("fiveHour"), bucket: short }] : []),
    ...(account.quota?.groups.slice(1) ?? []).flatMap((group) =>
      group.buckets.map((bucket) => ({
        name: `${group.name.split(" ")[0]}${t("comma")}${bucket.window === "weekly" ? t("weekly") : bucket.window === "5h" ? t("fiveHour") : bucket.name}`,
        bucket,
      })),
    ),
  ];
  return (
    <Details
      title={account.name}
      lead={[account.plan?.name.replace(/^Google AI /, ""), shown(account.email ?? "")].filter(Boolean).join(t("comma"))}
      picture={<Letter large name={account.name} hue={account.color} />}
      close={t("closeDetails")}
      onClose={onClose}
    >
      <div className="details-actions">
        <OpenApp account={account} kind="main" />
        {usable && (
          <IconButton
            name={t("refreshAll")}
            busy={state.refreshing.includes(account.id)}
            onClick={() => backend.refreshAccount(account.id).catch(() => {})}
          >
            <RefreshCw />
          </IconButton>
        )}
        <Button onClick={() => go({ name: "account", id: account.id })}>{t("openPage")}</Button>
      </div>
      <AccountProblem account={account} />
      {account.paused && <p className="details-note">{t("pausedHint")}</p>}
      {usable && week && <Week key={account.id} account={account} bucket={week} />}
      {usable && others.length > 0 && (
        <ul className="details-limits">
          {others.map(({ name, bucket }) => {
            const reset = resetTime(bucket);
            return (
              <li key={bucket.id}>
                <span title={name}>{name}</span>
                <Meter name={name} left={wasReset(bucket) ? null : bucket.remaining} text={wasReset(bucket) ? t("resetNow") : undefined} />
                <b>{wasReset(bucket) ? "–" : percent(bucket.remaining)}</b>
                <small>{wasReset(bucket) ? t("resetNow") : reset ? moment(language, reset, now) : ""}</small>
              </li>
            );
          })}
        </ul>
      )}
      {projects.length > 0 && (
        <Group title={t("projects")} count={projects.length}>
          <List label={t("projects")} columns={[{ id: "name", width: "minmax(0, 1fr)" }, { id: "at", width: "auto" }]}>
            {projects.slice(0, FEW).map((project) => (
              <Line key={project.id} name={project.name} open={() => go({ name: "projects", id: project.id })}>
                <Cell>
                  <Folder className="line-icon" />
                  <span>{project.name}</span>
                </Cell>
                <Cell soft>{project.lastOpenedAt ? ago(language, project.lastOpenedAt, now) : ""}</Cell>
              </Line>
            ))}
          </List>
        </Group>
      )}
      {own.length > 0 && (
        <Group
          title={t("conversations")}
          count={own.length}
          action={
            <Button small kind="quiet" onClick={() => go({ name: "talks", account: account.id })}>
              {t("allTalks")}
            </Button>
          }
        >
          <List label={t("conversations")} columns={[{ id: "title", width: "minmax(0, 1fr)" }, { id: "at", width: "auto" }]}>
            {own.slice(0, FEW).map((talk) => (
              <Line
                key={talk.id}
                name={shown(talk.title) || t("untitled")}
                open={() => go({ name: "talks", id: talk.id, account: account.id })}
              >
                <Cell>
                  <MessageSquareText className="line-icon" />
                  <span>{shown(talk.title) || t("untitled")}</span>
                </Cell>
                <Cell soft>{moment(language, changedAt(talk), now)}</Cell>
              </Line>
            ))}
          </List>
        </Group>
      )}
      {account.note && (
        <Group title={t("note")}>
          <p className="details-note">{shown(account.note)}</p>
        </Group>
      )}
    </Details>
  );
}

/** What is left this week, how it came to that, and how it will go on. */
function Week({ account, bucket }: { account: Account; bucket: Bucket }) {
  const { t, language } = useI18n();
  const { now } = useShell();
  const [points, setPoints] = useState<QuotaPoint[]>([]);
  const [seen, setSeen] = useState<{ point: Point; forecast: boolean } | null>(null);
  const checked = account.quota?.updatedAt;
  useEffect(() => {
    let current = true;
    // Without the history, the present is still worth showing.
    backend.quotaHistory(account.id).then((list) => current && setPoints(list), () => {});
    return () => {
      current = false;
    };
  }, [account.id, checked]);

  if (wasReset(bucket)) return <p className="details-note">{t("weekReset")}</p>;
  const start = now - PAST;
  const end = now + AHEAD;
  const past = pastOf(points, bucket, start, now);
  const ahead = aheadOf(bucket, now, end);
  const reset = resetTime(bucket);
  const runsOut = bucket.runsOut && bucket.runsOut * 1000 > now ? bucket.runsOut * 1000 : null;
  return (
    <section className="week" aria-label={t("weekly")}>
      <div className="week-now">
        <strong>
          {percent(seen?.point.left ?? bucket.remaining)}
          <i>%</i>
        </strong>
        <p>
          <span>{t(seen ? (seen.forecast ? "leftThen" : "leftWas") : "leftWeek")}</span>
          <small>
            {seen
              ? moment(language, seen.point.at, now)
              : [
                  reset && t("resetsAt", { at: moment(language, reset, now) }),
                  runsOut ? t("lastsFor", { time: duration(language, runsOut - now) }) : ahead.length > 0 && t("lastsWeek"),
                ]
                  .filter(Boolean)
                  .join(t("comma"))}
          </small>
        </p>
      </div>
      <Curve
        name={t("weekly")}
        past={past}
        ahead={ahead}
        start={start}
        end={ahead.length > 0 ? end : now}
        now={now}
        gap={GAP}
        ends={
          ahead.length > 0
            ? [t("daysAgo", { n: 7 }), t("now"), t("inDays", { n: 4 })]
            : [t("daysAgo", { n: 7 }), t("now")]
        }
        describe={({ at, left }, forecast) =>
          `${moment(language, at, now)}: ${t("left", { percent: percent(left) })}${forecast ? ` (${t("expected")})` : ""}`
        }
        onLook={(point, forecast) => setSeen(point && { point, forecast })}
      />
      <p className="week-checked">
        {account.quota && t("updated", { time: ago(language, account.quota.updatedAt, now) })}
      </p>
    </section>
  );
}

