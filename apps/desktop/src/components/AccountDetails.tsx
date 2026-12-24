import {
  Button,
  Cell,
  Details,
  Group,
  IconButton,
  Letter,
  Line,
  List,
  Meter,
} from "@antigravity-agent/ui";
import { Folder, MessageSquareText, RefreshCw } from "lucide-react";
import { type Account, backend } from "../backend";
import { ago, moment, useI18n } from "../i18n";
import { limitName, mainLimits, resetTime } from "../limits";
import { usePrivate } from "../privacy";
import { isBlocked, needsUser, percent, wasReset } from "../quota";
import { useShell } from "../shell";
import { changedAt, useTalks } from "../talks";
import { AccountProblem, OpenApp } from "./account";
import { LimitCurve, useHistory } from "./LimitCurve";

const FEW = 4;

/** An account next to a list: what is left of it, and what it is used for. */
export function AccountDetails({ account, onClose }: { account: Account; onClose: () => void }) {
  const { t, language } = useI18n();
  const shown = usePrivate();
  const { state, now, go } = useShell();
  const { talks } = useTalks();
  // Without the history, the present is still worth showing.
  const { points } = useHistory(account);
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
        name: limitName(t, group, bucket),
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
      {usable && week && <LimitCurve key={account.id} account={account} bucket={week} points={points ?? []} name={t("weekly")} />}
      {usable && others.length > 0 && (
        <ul className="details-limits">
          {others.map(({ name, bucket }) => {
            const reset = resetTime(bucket);
            // Then the number says nothing about what can be used.
            const instead = wasReset(bucket)
              ? t("resetNow")
              : isBlocked(account.quota, bucket)
                ? t("weekUsedUp")
                : undefined;
            return (
              <li key={bucket.id}>
                <span title={name}>{name}</span>
                <Meter name={name} left={instead ? null : bucket.remaining} text={instead} />
                <b>{instead ? "–" : percent(bucket.remaining)}</b>
                <small title={instead ?? (reset ? t("resetsAt", { at: moment(language, reset, now) }) : undefined)}>
                  {instead ?? (reset ? moment(language, reset, now, true) : "")}
                </small>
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
