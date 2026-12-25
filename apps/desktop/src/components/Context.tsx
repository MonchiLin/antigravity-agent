import { Ring } from "@antigravity-agent/ui";
import { ChevronRight } from "lucide-react";
import type { TalkContent, Talk } from "../backend";
import { formats } from "../format";
import { type Key, useI18n } from "../i18n";
import { usePrivate } from "../privacy";

/** From here on it is worth starting a new conversation. */
const FULL = 0.8;

/** How full the model's memory of a conversation is. Quiet until it is nearly full. */
export function ContextRing({ context, long }: { context: Talk["context"]; long?: boolean }) {
  const { t, language } = useI18n();
  if (!context) return null;
  const { short } = formats(language);
  const part = Math.min(1, context.used / context.limit);
  const percent = Math.round(part * 100);
  const full = part >= FULL;
  const text = t("contextUsed", {
    percent,
    used: short(context.used),
    limit: short(context.limit),
  });
  return (
    <span
      className="context"
      data-full={full || undefined}
      title={full ? `${text}\n${t("contextFull")}` : text}
    >
      <Ring name={text} part={part} level={full ? "low" : "enough"} />
      {(long || full) && <span aria-hidden="true">{long ? text : `${percent}%`}</span>}
    </span>
  );
}

/** agy's names for the parts. Others are shown as they are. */
const PARTS: Record<string, Key> = {
  "System Prompt": "partSystem",
  Tools: "partTools",
  "MCP Tools": "partMcp",
  Rules: "partRules",
  "User Rules": "partRules",
  Skills: "partSkills",
  Subagents: "partSubagents",
  "Chat Messages": "partMessages",
};

/** What fills the context, to see whether tools, rules or the messages take the space, and
 * which rules had no room. */
export function ContextParts({ context, parts, leftOut }: { context: Talk["context"] } & Pick<TalkContent, "parts" | "leftOut">) {
  const { t, language } = useI18n();
  const shown = usePrivate();
  if (!context || parts.length === 0) return null;
  const { exact, share } = formats(language);
  return (
    <details className="fold context-parts">
      <summary>
        <ChevronRight />
        <span>
          {t("contextParts")}
          {leftOut.length > 0 && <span className="soon"> · {t("rulesLeftOut", { n: leftOut.length })}</span>}
        </span>
      </summary>
      <ul>
        {parts.map(({ name, tokens, largest }) => (
          <li key={name}>
            <span>
              {name in PARTS ? t(PARTS[name]) : name}
              {/* A single one says the same as the part itself. */}
              {largest.length > 1 && (
                <small>
                  {largest
                    .slice(0, 4)
                    .map(([one, n]) => `${one} ${exact(n)}`)
                    .join(" · ")}
                </small>
              )}
            </span>
            <meter min={0} max={context.used} value={tokens} aria-hidden="true" />
            <b>{exact(tokens)}</b>
            <b>{share(tokens / context.used)}</b>
          </li>
        ))}
      </ul>
      <p className="details-note">{t("contextPartsHint")}</p>
      {leftOut.length > 0 && (
        <>
          <p className="details-note">{t("rulesLeftOutHint")}</p>
          <ul className="left-out">
            {leftOut.map((path) => (
              // Several can have the same name, so the folder is there, too.
              <li key={path}>
                <span title={shown(path)}>{shown(path.split(/[\\/]/).slice(-2).join("/"))}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </details>
  );
}
