import { useMemo, useState } from "react";
import { Button } from "@antigravity-agent/ui";
import type { Tool } from "../backend";
import { type DiffLine, diff } from "../diff";
import { useI18n } from "../i18n";

/** Longer changes are only shown when asked for. */
const FIRST = 60;

/** The lines a step removed and added. */
export function Diff({ changes, shown }: { changes: Tool["changes"]; shown: (text: string) => string }) {
  const lines = useMemo(
    () =>
      changes.flatMap(({ before, after }, i) => [
        ...(i > 0 ? [{ kind: "skipped" as const, text: "" }] : []),
        ...diff(before, after),
      ]),
    [changes],
  );
  return <Lines lines={lines} shown={shown} />;
}

export function Lines({ lines, shown }: { lines: DiffLine[]; shown: (text: string) => string }) {
  const { t } = useI18n();
  const [whole, setWhole] = useState(false);
  const visible = whole ? lines : lines.slice(0, FIRST);
  const names = { gone: t("lineGone"), new: t("lineNew") };
  return (
    <div className="diff">
      <pre>
        {visible.map((line, i) => (
          <span key={i} data-kind={line.kind}>
            <i aria-label={line.kind === "gone" || line.kind === "new" ? names[line.kind] : undefined}>
              {{ gone: "−", new: "+", same: " ", skipped: "⋯" }[line.kind]}
            </i>
            {shown(line.text)}
            {"\n"}
          </span>
        ))}
      </pre>
      {visible.length < lines.length && (
        <Button small onClick={() => setWhole(true)}>
          {t("showLines", { n: lines.length - visible.length })}
        </Button>
      )}
    </div>
  );
}
