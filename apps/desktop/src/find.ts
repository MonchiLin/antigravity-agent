/** Everywhere the text is in the element, in any case, also across bold or code parts. */
export function find(root: HTMLElement, text: string, most = 1000): Range[] {
  const wanted = fold(text);
  if (!wanted) return [];
  const ranges: Range[] = [];
  let nodes: Text[] = [];
  let block: Element | null = null;
  const look = () => {
    const starts: number[] = [];
    let all = "";
    for (const node of nodes) {
      starts.push(all.length);
      all += fold(node.data);
    }
    const place = (at: number, end: boolean) => {
      const i = starts.findLastIndex((start) => (end ? start < at : start <= at));
      return [nodes[i], at - starts[i]] as const;
    };
    for (let at = all.indexOf(wanted); at >= 0 && ranges.length < most; at = all.indexOf(wanted, at + wanted.length)) {
      const range = document.createRange();
      range.setStart(...place(at, false));
      range.setEnd(...place(at + wanted.length, true));
      ranges.push(range);
    }
    nodes = [];
  };
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    // Text of two paragraphs isn't one text.
    const around = node.parentElement?.closest(BLOCKS) ?? null;
    if (around !== block) look();
    block = around;
    nodes.push(node);
  }
  look();
  return ranges;
}

const BLOCKS = "p, li, h1, h2, h3, h4, pre > span, pre, td, th, summary, blockquote, button, dt, dd";

/** The same length as before, so places in it are places in the text. */
const fold = (text: string) =>
  [...text].map((c) => (c.toLowerCase().length === c.length ? c.toLowerCase() : c)).join("");
