import { IconButton } from "@antigravity-agent/ui";
import { Copy } from "lucide-react";
import { memo, type ReactNode } from "react";
import { useI18n } from "../i18n";
import { useShell } from "../shell";

/** Copies exactly what it is given. */
export function CopyButton({ name, text }: { name: string; text: string }) {
  const { t } = useI18n();
  const { copy } = useShell();
  return (
    <IconButton small name={name} onClick={() => copy(text, t("copied"))}>
      <Copy />
    </IconButton>
  );
}

function Code({ text }: { text: string }) {
  const { t } = useI18n();
  return (
    <div className="code">
      {/* biome-ignore lint: scrolls sideways, so the keyboard has to reach it */}
      <pre tabIndex={0}>
        <code>{text}</code>
      </pre>
      <CopyButton name={t("copyCode")} text={text} />
    </div>
  );
}

/** Code, bold and italic text, and links, which are only shown and never opened. */
function inline(text: string): ReactNode[] {
  const parts = text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*|(?<![\w*])\*[^*\s][^*\n]*\*(?![\w*])|\[[^\]\n]+\]\([^)\s]+\))/);
  return parts.map((part, i) => {
    if (i % 2 === 0) return part;
    if (part.startsWith("`")) return <code key={i}>{part.slice(1, -1)}</code>;
    if (part.startsWith("**")) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("*")) return <em key={i}>{part.slice(1, -1)}</em>;
    const [, label, target] = /^\[(.+)\]\((.+)\)$/.exec(part) ?? [];
    return (
      <span key={i} className="reference" title={target}>
        {label}
      </span>
    );
  });
}

const ITEM = /^(\s*)(?:[-*+]|(\d+)[.)])\s+(.*)$/;
const ROW = /^\s*\|(.+)\|\s*$/;
const cells = (line: string) => (ROW.exec(line)?.[1] ?? "").split("|").map((cell) => cell.trim());

function blocks(text: string): ReactNode[] {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const out: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const key = i;
    const fence = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      const from = ++i;
      while (i < lines.length && !lines[i].trim().startsWith(fence)) i++;
      out.push(<Code key={key} text={lines.slice(from, i).join("\n")} />);
      i++;
      continue;
    }
    if (!line.trim()) {
      i++;
      continue;
    }
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    if (heading) {
      out.push(<h4 key={key}>{inline(heading[1])}</h4>);
      i++;
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      out.push(<hr key={key} />);
      i++;
      continue;
    }
    if (ROW.test(line) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] ?? "")) {
      const head = cells(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && ROW.test(lines[i])) rows.push(cells(lines[i++]));
      out.push(
        <div key={key} className="wide">
          <table>
            <thead>
              <tr>
                {head.map((cell, n) => (
                  <th key={n}>{inline(cell)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, r) => (
                <tr key={r}>
                  {head.map((_, n) => (
                    <td key={n}>{inline(row[n] ?? "")}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    if (ITEM.test(line)) {
      const items: { depth: number; mark: string; text: string }[] = [];
      while (i < lines.length && lines[i].trim()) {
        const item = ITEM.exec(lines[i]);
        if (item) {
          const depth = Math.min(4, Math.floor(item[1].replace(/\t/g, "  ").length / 2));
          items.push({ depth, mark: item[2] ? `${item[2]}.` : "•", text: item[3] });
        } else if (/^\s/.test(lines[i])) {
          items[items.length - 1].text += ` ${lines[i].trim()}`;
        } else break;
        i++;
      }
      out.push(
        <ul key={key}>
          {items.map((item, n) => (
            <li key={n} style={{ marginLeft: `${item.depth * 18}px` }}>
              <span aria-hidden="true">{item.mark}</span>
              <div>{inline(item.text)}</div>
            </li>
          ))}
        </ul>,
      );
      continue;
    }
    const quote = /^\s*>\s?/;
    if (quote.test(line)) {
      const from = i;
      while (i < lines.length && quote.test(lines[i])) i++;
      const inside = lines.slice(from, i).map((l) => l.replace(quote, ""));
      out.push(<blockquote key={key}>{inline(inside.join("\n"))}</blockquote>);
      continue;
    }
    const from = i++;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^\s*(`{3,}|~{3,}|#{1,6}\s|>)/.test(lines[i]) &&
      !ITEM.test(lines[i]) &&
      !ROW.test(lines[i])
    )
      i++;
    out.push(<p key={key}>{inline(lines.slice(from, i).join("\n"))}</p>);
  }
  return out;
}

/** What an agent wrote. HTML in it is shown as text. */
export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return <div className="markdown">{blocks(text)}</div>;
});
