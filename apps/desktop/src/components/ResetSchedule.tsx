import { Button, Cell, Group, IconButton, Letter, levelOf, Line, List, Segments } from "@antigravity-agent/ui";
import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { type Account, backend } from "../backend";
import { duration, moment, useI18n } from "../i18n";
import { percent } from "../quota";
import { buildResetSchedule, type ScheduleRow, type ScheduleWindow } from "../schedule";
import { useShell } from "../shell";

/** Keep Overview readable on a single screen before expanding. */
const INITIAL = 6;

/** Cross-account chronological schedule of upcoming and pending quota resets. */
export function ResetSchedule({
  accounts,
  chosen,
  onChoose,
}: {
  accounts: Account[];
  chosen: string | null;
  onChoose: (id: string) => void;
}) {
  const { t, language } = useI18n();
  const { state, now, ready, run } = useShell();
  const [windowFilter, setWindowFilter] = useState<ScheduleWindow>("all");
  const [expanded, setExpanded] = useState(false);

  const { upcoming, pending, hasBothWindows } = buildResetSchedule(accounts, now, windowFilter);
  const rows = [...upcoming, ...pending];
  if (rows.length === 0) return null;

  const cut = !expanded && rows.length > INITIAL + 1;
  const shown = cut ? rows.slice(0, INITIAL) : rows;

  const labelFor = (row: ScheduleRow) => {
    if (!row.group) return null;
    const win =
      row.window === "weekly" ? t("weekly") : row.window === "5h" ? t("fiveHour") : (row.bucket?.name ?? row.window);
    return `${row.group.split(" ")[0]} · ${win}`;
  };

  return (
    <Group
      title={t("resetSchedule")}
      count={upcoming.length}
      action={
        <div className="schedule-actions">
          {hasBothWindows && (
            <Segments
              label={t("period")}
              value={windowFilter}
              options={[
                { id: "all" as const, label: t("resetScheduleAll") },
                { id: "5h" as const, label: t("fiveHour") },
                { id: "weekly" as const, label: t("weekly") },
              ]}
              onChange={(next) => {
                setWindowFilter(next);
                setExpanded(false);
              }}
            />
          )}
          {cut && (
            <Button small kind="quiet" onClick={() => setExpanded(true)}>
              {t("resetScheduleMore", { n: rows.length - INITIAL })}
            </Button>
          )}
        </div>
      }
    >
      <List
        raised
        label={t("resetSchedule")}
        columns={[
          { id: "account", width: "minmax(108px, 1.4fr)" },
          { id: "status", width: "minmax(88px, 1.2fr)", from: 440 },
          { id: "reset", width: "minmax(112px, auto)", end: true },
        ]}
      >
        {shown.map((row) => {
          const scope = labelFor(row);
          const refreshing = state.refreshing.includes(row.account.id);
          const pendingText =
            row.pendingReason === "expired"
              ? t("resetExpired")
              : row.pendingReason === "missing"
                ? t("resetMissing")
                : t("quotaUnknown");
          return (
            <Line
              key={row.id}
              name={`${row.account.name}${scope ? ` (${scope})` : ""}`}
              chosen={chosen === row.account.id}
              open={() => onChoose(row.account.id)}
            >
              <Cell>
                <Letter name={row.account.name} hue={row.account.color} />
                <strong title={row.account.name}>{row.account.name}</strong>
                {scope && <small className="schedule-scope">{scope}</small>}
              </Cell>
              <Cell from={440}>
                {row.pendingReason ? (
                  <span className="schedule-pending">{pendingText}</span>
                ) : row.blockedByWeekly ? (
                  <span
                    className="schedule-blocked"
                    title={
                      row.weeklyResetsAt
                        ? t("resetBlockedUntil", { at: moment(language, row.weeklyResetsAt, now) })
                        : t("resetBlockedPending")
                    }
                  >
                    {row.weeklyResetsAt
                      ? t("resetBlockedUntil", { at: moment(language, row.weeklyResetsAt, now) })
                      : t("resetBlockedPending")}
                  </span>
                ) : (
                  row.remaining !== null && (
                    <span className="value" data-level={levelOf(row.remaining)}>
                      {t("left", { percent: percent(row.remaining) })}
                    </span>
                  )
                )}
              </Cell>
              <Cell end>
                {row.resetsAt !== null ? (
                  <span
                    className="schedule-time"
                    title={`${t("resetsAt", { at: moment(language, row.resetsAt, now) })} (${duration(language, Math.max(0, row.resetsAt - now))})`}
                  >
                    {moment(language, row.resetsAt, now)}
                  </span>
                ) : (
                  <span className="schedule-pending-end">
                    <small>{t("resetPending")}</small>
                    <IconButton
                      small
                      name={t("refreshAll")}
                      disabled={!ready}
                      busy={refreshing}
                      onClick={() => run(() => backend.refreshAccount(row.account.id))}
                    >
                      <RefreshCw />
                    </IconButton>
                  </span>
                )}
              </Cell>
            </Line>
          );
        })}
      </List>
    </Group>
  );
}
