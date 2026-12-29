import { Button, Cell, Checkbox, Dialog, Line, List } from "@antigravity-agent/ui";
import { useState } from "react";
import type { Settings } from "../backend";
import { useI18n } from "../i18n";
import { useShell } from "../shell";
import { Grip } from "./ui";

const sections = ["todo", "accounts", "resetSchedule", "recentProjects"] as const;
type Section = (typeof sections)[number];
type Layout = [Section, boolean][];

/** Keep hidden sections in place. A new section starts out visible at the end. */
export function homeLayout(saved: Settings["homeLayout"] = []): Layout {
  const layout: Layout = [];
  const remaining = new Set(sections);
  for (const [key, visible] of saved) {
    const section = sections.find((id) => id === key);
    if (section && remaining.delete(section)) layout.push([section, visible]);
  }
  for (const section of remaining) layout.push([section, true]);
  return layout;
}

export function HomeLayout({ initial, onClose }: { initial: Layout; onClose: () => void }) {
  const { t } = useI18n();
  const { save } = useShell();
  const [layout, setLayout] = useState(initial);
  const [busy, setBusy] = useState(false);
  const move = (from: number, to: number) => {
    if (to < 0 || to >= layout.length || from === to) return;
    const next = [...layout];
    const [section] = next.splice(from, 1);
    next.splice(to, 0, section);
    setLayout(next);
  };
  const apply = async () => {
    setBusy(true);
    await save({ homeLayout: layout });
    onClose();
  };
  return (
    <Dialog
      title={t("editOverview")}
      close={t("close")}
      onClose={onClose}
      busy={busy}
      actions={
        <>
          <Button disabled={busy} onClick={onClose}>{t("cancel")}</Button>
          <Button kind="main" busy={busy} onClick={apply}>{t("save")}</Button>
        </>
      }
    >
      <p>{t("moveHint")}</p>
      <div data-scroll="">
        <List label={t("home")} columns={[{ id: "grip", width: "20px" }, { id: "name", width: "1fr" }]}>
          {layout.map(([id, visible], index) => (
            <Line key={id} name={t(id)} item={{ kind: "home", id }}>
              <Cell>
                <Grip
                  name={t(id)}
                  onMove={(step) => move(index, index + step)}
                  onDrop={(target) => move(index, layout.findIndex(([key]) => key === target))}
                />
              </Cell>
              <Cell>
                <Checkbox
                  label={t(id)}
                  checked={visible}
                  onChange={(show) => setLayout(layout.map((row) => row[0] === id ? [id, show] : row))}
                />
              </Cell>
            </Line>
          ))}
        </List>
      </div>
      <Button kind="quiet" small onClick={() => setLayout(homeLayout())}>{t("defaultOverview")}</Button>
    </Dialog>
  );
}
