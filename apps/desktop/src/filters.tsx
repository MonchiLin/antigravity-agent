import { Button, IconButton } from "@antigravity-agent/ui";
import { FunnelX } from "lucide-react";
import { useCallback, useState } from "react";
import { useI18n } from "./i18n";

/** What was chosen on each page. Only until the window is closed, so nothing stays hidden
 * because of a choice from last week. */
const kept = new Map<string, object>();

/** The filters of a page, which are still there when the user comes back to it. A link that
 * is about something certain, such as the usage of one project, starts with `link` alone. */
export function useFilters<T extends object>(page: string, none: T, link?: Partial<T>) {
  const [filters, set] = useState<T>(() => ({ ...none, ...(link ?? kept.get(page)) }));
  const choose = useCallback(
    (change: Partial<T>) =>
      set((old) => {
        const next = { ...old, ...change };
        kept.set(page, next);
        return next;
      }),
    [page],
  );
  return [filters, choose] as const;
}

/** Leads back to everything while something is chosen. */
export function ShowAll({ small, onClick }: { small?: boolean; onClick: () => void }) {
  const { t } = useI18n();
  const act = () => {
    // The button goes away, so the keyboard goes on from the first filter.
    document.querySelector<HTMLElement>("main .filters :is(input, select, button)")?.focus();
    onClick();
  };
  return small ? (
    <IconButton name={t("showAll")} onClick={act}>
      <FunnelX />
    </IconButton>
  ) : (
    <Button kind="quiet" icon={<FunnelX />} onClick={act}>
      {t("showAll")}
    </Button>
  );
}
