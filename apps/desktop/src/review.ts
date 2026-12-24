import type { Used } from "./backend";
import { all, dayOf } from "./format";

/** One line of a list, with its part of everything. */
export type Share = { name: string; part: number };

export type Facts = {
  tokens: number;
  talks: number;
  /** Days with work, and the most of them one after the other. */
  days: number;
  row: number;
  /** The tokens of each hour of the day, in the user's time zone. */
  hours: number[];
};

export function factsOf(used: Used[]): Facts {
  const hours = Array<number>(24).fill(0);
  const days = new Set<number>();
  let tokens = 0;
  for (const item of used) {
    const at = item.at * 1000;
    tokens += all(item);
    hours[new Date(at).getHours()] += all(item);
    days.add(dayOf(at));
  }
  let row = 0;
  for (const day of days) {
    const next = new Date(day);
    // Only from the first day of a row on.
    next.setDate(next.getDate() - 1);
    if (days.has(next.getTime())) continue;
    next.setDate(next.getDate() + 1);
    let length = 0;
    for (; days.has(next.getTime()); next.setDate(next.getDate() + 1)) length++;
    row = Math.max(row, length);
  }
  return { tokens, talks: new Set(used.map((u) => u.conversationId)).size, days: days.size, row, hours };
}

/** The texts of the picture, in the user's language. */
export type Picture = {
  title: string;
  period: string;
  total: { label: string; value: string };
  numbers: { label: string; value: string }[];
  lists: { label: string; lines: (Share & { share: string })[] }[];
  hours: { label: string; most: string; values: number[]; names: string[] };
  notes: string[];
};

const WIDTH = 640;
const PAD = 32;
/** Sharp on every screen, and in a chat that makes it smaller. */
const SCALE = 2;
const LINE = 34;
const CHART = 72;

/** Draws the picture. Its height depends on what is in it. */
export function draw(canvas: HTMLCanvasElement, picture: Picture) {
  const pen = canvas.getContext("2d");
  if (!pen) return;
  const inner = WIDTH - PAD * 2;
  const most = Math.max(...picture.lists.map(({ lines }) => lines.length));
  const height = 168 + 64 + 40 + most * LINE + 56 + CHART + 40 + picture.notes.length * 18 + PAD - 8;
  canvas.width = WIDTH * SCALE;
  canvas.height = height * SCALE;
  pen.scale(SCALE, SCALE);

  // A canvas doesn't know the variables of the page.
  const style = getComputedStyle(canvas);
  const colour = (name: string) => {
    canvas.style.color = `var(--ui-${name})`;
    const value = style.color;
    canvas.style.color = "";
    return value;
  };
  const [panel, line, ink, soft, mark] = ["panel", "line", "ink", "soft", "chart-0"].map(colour);
  const write = (
    text: string,
    x: number,
    y: number,
    { size = 12, bold = false, fill = soft, right = false, width = inner } = {},
  ) => {
    pen.font = `${bold ? 600 : 400} ${size}px ${style.fontFamily}`;
    pen.fillStyle = fill;
    pen.textAlign = right ? "right" : "left";
    let shown = text;
    while (shown && pen.measureText(shown === text ? text : `${shown}…`).width > width) shown = shown.slice(0, -1);
    pen.fillText(shown === text ? text : `${shown.trimEnd()}…`, x, y);
  };
  const box = (x: number, y: number, width: number, height: number, fill: string, round: number | number[]) => {
    pen.fillStyle = fill;
    pen.beginPath();
    pen.roundRect(x, y, width, height, round);
    pen.fill();
  };

  box(0, 0, WIDTH, height, panel, 0);
  write(picture.title, PAD, 45, { size: 15, bold: true, fill: ink, width: inner / 2 });
  write(picture.period, WIDTH - PAD, 45, { right: true, width: inner / 2 });
  write(picture.total.label, PAD, 88);
  write(picture.total.value, PAD, 134, { size: 44, bold: true, fill: ink });

  let y = 180;
  const column = inner / picture.numbers.length;
  picture.numbers.forEach(({ label, value }, i) => {
    write(label, PAD + column * i, y, { width: column - 12 });
    write(value, PAD + column * i, y + 27, { size: 20, bold: true, fill: ink, width: column - 12 });
  });

  y = 248;
  const gap = 32;
  const wide = (inner - gap * (picture.lists.length - 1)) / picture.lists.length;
  picture.lists.forEach(({ label, lines }, i) => {
    const x = PAD + (wide + gap) * i;
    write(label, x, y);
    lines.forEach(({ name, part, share }, n) => {
      const at = y + 26 + n * LINE;
      write(name, x, at, { size: 13, fill: ink, width: wide - 56 });
      write(share, x + wide, at, { size: 13, fill: ink, right: true });
      box(x, at + 8, wide, 4, line, 2);
      box(x, at + 8, Math.max(4, wide * part), 4, mark, 2);
    });
  });

  y += 40 + most * LINE + 8;
  write(picture.hours.label, PAD, y, { width: inner / 2 });
  write(picture.hours.most, WIDTH - PAD, y, { right: true, width: inner / 2 });
  const foot = y + 16 + CHART;
  const top = Math.max(...picture.hours.values, 1);
  const step = inner / 24;
  picture.hours.values.forEach((value, hour) => {
    const tall = value > 0 ? Math.max(2, (value / top) * CHART) : 0;
    if (tall) box(PAD + step * hour + 1, foot - tall, step - 2, tall, mark, [Math.min(4, tall), Math.min(4, tall), 0, 0]);
  });
  box(PAD, foot, inner, 1, line, 0);
  for (const hour of [0, 6, 12, 18]) write(picture.hours.names[hour], PAD + step * hour + 1, foot + 18, { size: 11 });

  picture.notes.forEach((note, i) => write(note, PAD, foot + 50 + i * 18, { size: 11 }));
}
