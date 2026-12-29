import { Segments, Select } from "@antigravity-agent/ui";
import type { Account } from "../backend";
import { ago, moment, useI18n } from "../i18n";
import {
  type Availability,
  lowThresholdOf,
  type ModelWindow,
  percent,
  summarizeModel,
} from "../quota";
import { useShell } from "../shell";

const STATUSES: { id: Availability; label: "statusAvailable" | "statusLow" | "statusAttention" | "statusUnknown" }[] = [
  { id: "available", label: "statusAvailable" },
  { id: "low", label: "statusLow" },
  { id: "attention", label: "statusAttention" },
  { id: "unknown", label: "statusUnknown" },
];

/** Per-model-group count of available, low, needs-attention, and unknown accounts. */
export function ModelAvailability({
  accounts,
  models,
  selectedModel,
  selectedWindow,
  activeStatus,
  onSelectModel,
  onSelectWindow,
  onPickStatus,
}: {
  accounts: Account[];
  models: string[];
  selectedModel: string;
  selectedWindow: ModelWindow;
  activeStatus: Availability | "all";
  onSelectModel: (model: string) => void;
  onSelectWindow: (window: ModelWindow) => void;
  onPickStatus: (status: Availability | "all") => void;
}) {
  const { t, language } = useI18n();
  const { state, now } = useShell();
  const active = accounts.filter((a) => !a.paused);
  if (active.length === 0 || models.length === 0) return null;

  const model = models.includes(selectedModel) ? selectedModel : models[0];
  const windowsForModel = new Set(
    active.flatMap((a) =>
      (a.quota?.groups ?? [])
        .filter((g) => g.name === model)
        .flatMap((g) => g.buckets.map((b) => b.window)),
    ),
  );
  const hasBoth = windowsForModel.has("5h") && windowsForModel.has("weekly");
  const window: ModelWindow = hasBoth
    ? selectedWindow
    : windowsForModel.has("weekly")
      ? "weekly"
      : windowsForModel.has("5h")
        ? "5h"
        : selectedWindow;

  const summary = summarizeModel(active, model, window, lowThresholdOf(state.settings));
  const avgTitle =
    summary.oldestAt !== null && summary.newestAt !== null
      ? summary.oldestAt === summary.newestAt
        ? t("averageCheckedAt", { at: moment(language, summary.oldestAt * 1000, now) })
        : t("averageCheckedRange", {
            from: moment(language, summary.oldestAt * 1000, now),
            to: moment(language, summary.newestAt * 1000, now),
          })
      : undefined;

  return (
    <section className="model-availability" aria-label={t("modelAvailability")}>
      <div className="availability-controls">
        {models.length > 1 ? (
          <Select
            hideLabel
            label={t("model")}
            value={model}
            onChange={(event) => onSelectModel(event.target.value)}
          >
            {models.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </Select>
        ) : (
          <strong className="availability-model">{model}</strong>
        )}
        {hasBoth && (
          <Segments
            label={t("period")}
            value={window}
            options={[
              { id: "5h" as const, label: t("fiveHour") },
              { id: "weekly" as const, label: t("weekly") },
            ]}
            onChange={onSelectWindow}
          />
        )}
      </div>
      <div className="availability-counts" role="group" aria-label={t("modelAvailability")}>
        {STATUSES.map(({ id, label }) => {
          const count = summary.counts[id].length;
          const pressed = activeStatus === id;
          return (
            <button
              key={id}
              type="button"
              className="status-chip"
              data-status={id}
              aria-pressed={pressed}
              disabled={count === 0 && !pressed}
              onClick={() => onPickStatus(pressed ? "all" : id)}
            >
              <span>{t(label)}</span>
              <b>{count}</b>
            </button>
          );
        })}
      </div>
      <p className="availability-average" title={avgTitle}>
        {summary.average !== null && summary.oldestAt !== null
          ? t("averageBasedOn", {
              percent: percent(summary.average),
              n: summary.averageCount,
              time: ago(language, summary.oldestAt, now),
            })
          : t("averageUnknown")}
      </p>
    </section>
  );
}
