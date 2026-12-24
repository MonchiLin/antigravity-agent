import { Button, Dialog, Switch } from "@antigravity-agent/ui";
import { save as pickTarget } from "@tauri-apps/plugin-dialog";
import { Copy, Download } from "lucide-react";
import { useContext, useEffect, useRef, useState } from "react";
import { backend, type Problem, toProblem, type Used } from "../backend";
import { all, formats } from "../format";
import { useI18n } from "../i18n";
import { draw, factsOf, type Share } from "../review";
import { grouped, sumOf } from "./Bars";
import { Notify, ProblemNote } from "./ui";

const LINES = 3;

/** What the usage page shows, as a picture for others. It never has names of accounts. */
export function Review({ used, period, price, notes, projectName, onClose }: {
  /** At least some, or there is nothing to see. */
  used: Used[];
  /** In words, such as "Dec 1 – Dec 24". */
  period: string;
  price: string;
  /** What has to be known about the numbers. */
  notes: string[];
  projectName: (used: Used) => string;
  onClose: () => void;
}) {
  const { t, language } = useI18n();
  const notify = useContext(Notify);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [projects, setProjects] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

  const { short, exact, share } = formats(language);
  const facts = factsOf(used);
  const hour = (n: number) =>
    new Date(2026, 0, 1, n).toLocaleTimeString(language, { hour: "numeric", minute: "2-digit" });
  const busiest = facts.hours.indexOf(Math.max(...facts.hours));
  const largest = (key: (used: Used) => string): Share[] =>
    [...grouped(used, key)]
      .map(([name, list]) => ({ name, part: all(sumOf(list)) / facts.tokens }))
      .sort((a, b) => b.part - a.part)
      .slice(0, LINES);
  const lists = [
    { label: t("reviewModels"), lines: largest((u) => u.model || t("modelUnknown")) },
    ...(projects ? [{ label: t("reviewProjects"), lines: largest(projectName) }] : []),
  ].map(({ label, lines }) => ({ label, lines: lines.map((line) => ({ ...line, share: share(line.part) })) }));
  const numbers = [
    { label: t("conversations"), value: exact(facts.talks) },
    { label: t("reviewDays"), value: exact(facts.days) },
    { label: t("reviewRow"), value: exact(facts.row) },
    { label: t("cost"), value: price },
  ];
  const most = t("reviewMost", { from: hour(busiest), to: hour((busiest + 1) % 24) });

  // Every time, because everything in it can change with the language and the theme.
  useEffect(() => {
    if (canvas.current)
      draw(canvas.current, {
        title: t("reviewTitle"),
        period,
        total: { label: t("reviewTokens"), value: short(facts.tokens) },
        numbers,
        lists,
        hours: { label: t("reviewHours"), most, values: facts.hours, names: facts.hours.map((_, n) => hour(n)) },
        notes,
      });
  });

  const png = () =>
    new Promise<Blob>((done, fail) =>
      canvas.current?.toBlob((blob) => (blob ? done(blob) : fail(new Error("no picture"))), "image/png"),
    );
  const run = async (work: () => Promise<string | null>) => {
    setBusy(true);
    setProblem(null);
    try {
      const text = await work();
      if (text) notify({ text });
    } catch (error) {
      setProblem(toProblem(error));
    }
    setBusy(false);
  };
  const copy = () =>
    run(async () => {
      const { width = 0, height = 0 } = canvas.current ?? {};
      const picture = canvas.current?.getContext("2d")?.getImageData(0, 0, width, height);
      if (picture) await backend.copyPicture(picture);
      return t("reviewCopied");
    });
  const save = () =>
    run(async () => {
      const path = await pickTarget({
        defaultPath: "antigravity-usage.png",
        filters: [{ name: "PNG", extensions: ["png"] }],
      });
      if (!path) return null;
      await backend.savePicture(path, new Uint8Array(await (await png()).arrayBuffer()));
      return t("exported");
    });

  const spoken = [
    period,
    `${t("reviewTokens")}: ${exact(facts.tokens)}`,
    ...numbers.map(({ label, value }) => `${label}: ${value}`),
    ...lists.map(({ label, lines }) => `${label}: ${lines.map((line) => `${line.name} ${line.share}`).join(", ")}`),
    most,
  ].join(". ");

  return (
    <Dialog
      wide
      title={t("reviewOpen")}
      close={t("close")}
      onClose={onClose}
      actions={
        <>
          <Button icon={<Copy />} disabled={busy} onClick={copy}>
            {t("reviewCopy")}
          </Button>
          <Button kind="main" icon={<Download />} disabled={busy} onClick={save}>
            {t("reviewSave")}
          </Button>
        </>
      }
    >
      {problem && <ProblemNote problem={problem} onDismiss={() => setProblem(null)} />}
      <canvas ref={canvas} className="review" role="img" aria-label={spoken} />
      <Switch label={t("reviewWithProjects")} hint={t("reviewHint")} checked={projects} onChange={setProjects} />
    </Dialog>
  );
}
