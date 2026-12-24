import { IconButton, SearchField } from "@antigravity-agent/ui";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { type RefObject, useEffect, useRef, useState } from "react";
import { find } from "../find";
import { useI18n } from "../i18n";

/** Marks a text in the element and goes from one place to the next. */
export function FindBar({ area, version, onClose }: {
  area: RefObject<HTMLElement | null>;
  /** Changes when there is another text in the element. */
  version: unknown;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const [ranges, setRanges] = useState<Range[]>([]);
  const [at, setAt] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  const wanted = text.trim();

  useEffect(() => field.current?.focus(), []);

  // biome-ignore lint: looked for again when the text in the element is another one
  useEffect(() => {
    const timer = setTimeout(() => {
      setRanges(area.current ? find(area.current, wanted) : []);
      setAt(0);
    }, 120);
    return () => clearTimeout(timer);
  }, [area, wanted, version]);

  const current = ranges[at];
  useEffect(() => {
    // Marked by the browser, so nothing in the page has to change for it.
    CSS.highlights?.set("found", new Highlight(...ranges));
    CSS.highlights?.set("found-now", new Highlight(...(current ? [current] : [])));
    const node = current?.startContainer.parentElement;
    if (node) {
      for (let up = node.closest("details"); up; up = up.parentElement?.closest("details") ?? null) up.open = true;
      node.scrollIntoView({ block: "center" });
    }
    return () => {
      CSS.highlights?.delete("found");
      CSS.highlights?.delete("found-now");
    };
  }, [ranges, current]);

  const go = (step: 1 | -1) => ranges.length > 0 && setAt((at + step + ranges.length) % ranges.length);
  return (
    // biome-ignore lint: only for the keys of the field in it
    <div
      className="find-bar"
      role="search"
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing) go(event.shiftKey ? -1 : 1);
        else if (event.key === "Escape") onClose();
        else return;
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      <SearchField ref={field} label={t("findInTalk")} clear={t("clearSearch")} value={text} onChange={setText} />
      <span className="find-count" role="status">
        {wanted && (ranges.length > 0 ? t("foundPlace", { at: at + 1, n: ranges.length }) : t("foundNone"))}
      </span>
      <IconButton small name={t("findPrevious")} disabled={ranges.length === 0} onClick={() => go(-1)}>
        <ChevronUp />
      </IconButton>
      <IconButton small name={t("findNext")} disabled={ranges.length === 0} onClick={() => go(1)}>
        <ChevronDown />
      </IconButton>
      <IconButton small name={t("close")} onClick={onClose}>
        <X />
      </IconButton>
    </div>
  );
}
