import { Button } from "@antigravity-agent/ui";
import { type CSSProperties, useState } from "react";

const GROUNDS = [
  ["ground", "Window and sidebar"],
  ["panel", "Page"],
  ["lift", "Button, current page"],
  ["hover", "Line under the pointer"],
  ["pick", "Chosen line"],
  ["need", "Waits for the user"],
];
const TEXTS = [
  ["ink", "Names and text"],
  ["mid", "Sidebar, lesser numbers"],
  ["soft", "Hints, times, headings of lists"],
  ["teal", "Chosen, can be done, enough left"],
  ["gold", "Waits for the user, less than 25% left"],
  ["red", "Doesn't work, less than 10% left"],
];
const LINES = [
  ["line", "Between lines"],
  ["edge", "Base of a chart"],
  ["need-line", "Around what waits"],
];

const color = (name: string) => `var(--ui-${name})`;

export function Colors() {
  return (
    <>
      <h3>Every text colour on every ground</h3>
      <div className="grounds">
        {GROUNDS.map(([ground, use]) => (
          <div key={ground} style={{ background: color(ground) }}>
            <strong>{ground}</strong>
            <small>{use}</small>
            {TEXTS.map(([text]) => (
              <span key={text} style={{ color: color(text) }}>
                {text} 额度 62%
              </span>
            ))}
          </div>
        ))}
      </div>
      <h3>What they mean</h3>
      <dl className="swatches">
        {[...TEXTS, ...LINES].map(([name, use]) => (
          <div key={name}>
            <dt>
              <i style={{ background: color(name) }} />
              {name}
            </dt>
            <dd>{use}</dd>
          </div>
        ))}
      </dl>
      <h3>To tell accounts apart</h3>
      <div className="hues">
        {["Work", "个人", "Open source", "客户", "Test", "運維", "Family", "备用"].map((name, i) => (
          <span key={name}>
            <i style={{ "--hue": color(`hue-${i}`) } as CSSProperties}>{name[0]}</i>
            {name}
          </span>
        ))}
      </div>
    </>
  );
}

const SIZES = [
  ["text-figure", "34 / 34, 600", "62%"],
  ["text-title", "15 / 20, 600", "Overview 概览 概覽"],
  ["text", "13 / 20, 400", "Resets on Monday at 16:33. 周一 16:33 重置。週一 16:33 重設。"],
  ["text-small", "12 / 20, 400", "Checked 4 minutes ago. 4 分钟前查询。4 分鐘前查詢。"],
  ["text-tiny", "11 / 18, 400", "7 days ago 7 天前"],
];

export function Type() {
  return (
    <>
      <dl className="sizes">
        {SIZES.map(([name, size, text]) => (
          <div key={name}>
            <dt>
              {name}
              <small>{size}</small>
            </dt>
            <dd style={{ font: `var(--ui-${name})` }}>{text}</dd>
          </div>
        ))}
      </dl>
      <h3>Weights</h3>
      <p>
        400 Account 账号 帳號 <span style={{ fontWeight: 500 }}>500 Account 账号 帳號</span>{" "}
        <span style={{ fontWeight: 600 }}>600 Account 账号 帳號</span>
      </p>
      <h3>Numbers in a column have the same width</h3>
      <p className="column">
        100
        <br />
        71
        <br />8
      </p>
    </>
  );
}

const names = (prefix: string, all: string[]) => all.map((name) => prefix + name);

export function Shapes() {
  return (
    <>
      <h3>Spacing</h3>
      <div className="shapes">
        {names("space-", ["1", "2", "3", "4", "5"]).map((name) => (
          <figure key={name}>
            <i className="space" style={{ width: color(name) }} />
            <figcaption>{name}</figcaption>
          </figure>
        ))}
      </div>
      <h3>Corners</h3>
      <div className="shapes">
        {names("round", ["-small", "", "-box", "-panel"]).map((name) => (
          <figure key={name}>
            <i className="box" style={{ borderRadius: color(name) }} />
            <figcaption>{name}</figcaption>
          </figure>
        ))}
      </div>
      <h3>Shadows</h3>
      <div className="shapes">
        {names("shadow-", ["rest", "float"]).map((name) => (
          <figure key={name}>
            <i className="box plain" style={{ boxShadow: color(name) }} />
            <figcaption>{name}</figcaption>
          </figure>
        ))}
      </div>
    </>
  );
}

export function Motion() {
  const [moved, setMoved] = useState(false);
  return (
    <>
      <Button onClick={() => setMoved(!moved)}>Move</Button>
      <div className="motion" data-moved={moved || undefined}>
        {["fast", "pop", "slide"].map((name) => (
          <p key={name}>
            <span>{name}</span>
            <i style={{ transitionDuration: color(name) }} />
          </p>
        ))}
      </div>
    </>
  );
}
