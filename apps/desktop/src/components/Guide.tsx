import { Button } from "@antigravity-agent/ui";
import { Check } from "lucide-react";
import { useI18n } from "../i18n";

export type Step = {
  title: string;
  hint: string;
  done: boolean;
  /** Missing while there is something else to do first. */
  action?: { label: string; disabled?: boolean; onClick: () => void };
};

/** The way from installing to the first open project. */
export function Guide({ steps, onHide }: { steps: Step[]; onHide: () => void }) {
  const { t } = useI18n();
  const next = steps.findIndex((step) => !step.done);
  return (
    <section className="guide" aria-labelledby="guide-title">
      <header>
        <h2 id="guide-title">{t("guide")}</h2>
        <Button small kind="quiet" onClick={onHide}>
          {t("guideHide")}
        </Button>
      </header>
      <ol>
        {steps.map(({ title, hint, done, action }, index) => (
          <li key={title} data-done={done || undefined} aria-current={index === next ? "step" : undefined}>
            <span className="mark" role="img" aria-label={done ? t("guideDone") : String(index + 1)}>
              {done ? <Check /> : index + 1}
            </span>
            <div>
              <h3>{title}</h3>
              {!done && <p>{hint}</p>}
              {index === next && action && (
                <Button kind="main" disabled={action.disabled} onClick={action.onClick}>
                  {action.label}
                </Button>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
