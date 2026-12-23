import type { Talk } from "../backend";
import { formats } from "../format";
import { useI18n } from "../i18n";

/** From here on it is worth starting a new conversation. */
const FULL = 0.8;
const RADIUS = 6;
const AROUND = 2 * Math.PI * RADIUS;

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
      <svg viewBox="0 0 16 16" role="img" aria-label={text}>
        <circle cx="8" cy="8" r={RADIUS} />
        <circle
          cx="8"
          cy="8"
          r={RADIUS}
          strokeDasharray={`${part * AROUND} ${AROUND}`}
          transform="rotate(-90 8 8)"
        />
      </svg>
      {(long || full) && <span aria-hidden="true">{long ? text : `${percent}%`}</span>}
    </span>
  );
}
