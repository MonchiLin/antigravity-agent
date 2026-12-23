import {
  Button,
  Checkbox,
  Hues,
  IconButton,
  Option,
  Options,
  Radios,
  SearchField,
  Select,
  Switch,
  TextArea,
  TextField,
} from "@antigravity-agent/ui";
import { useState } from "react";

const Plus = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d="M8 3v10M3 8h10" />
  </svg>
);
const Refresh = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d="M13 8a5 5 0 1 1-1.5-3.5L13 6m0-3v3h-3" />
  </svg>
);

export function Buttons() {
  const [busy, setBusy] = useState(false);
  const [pressed, setPressed] = useState(true);
  const [count, setCount] = useState(0);
  const wait = () => {
    setBusy(true);
    setCount(count + 1);
    setTimeout(() => setBusy(false), 1500);
  };
  return (
    <>
      <h3>Kinds</h3>
      <div className="examples">
        <Button kind="main">Open App</Button>
        <Button icon={<Plus />}>添加项目</Button>
        <Button kind="danger">Remove</Button>
        <Button kind="quiet">Open</Button>
      </div>
      <h3>For lines of a list</h3>
      <div className="examples">
        <Button small kind="main">
          Open App
        </Button>
        <Button small icon={<Plus />}>
          新增專案
        </Button>
        <Button small kind="danger">
          Remove
        </Button>
        <IconButton small name="Refresh quota">
          <Refresh />
        </IconButton>
      </div>
      <h3>A quiet button shows itself with its line</h3>
      <div className="example-line" data-line>
        shop-backend
        <Button small kind="quiet">
          Open
        </Button>
      </div>
      <h3>Only an icon</h3>
      <div className="examples">
        <IconButton name="Refresh quota">
          <Refresh />
        </IconButton>
        <IconButton name="Keep on top" aria-pressed={pressed} onClick={() => setPressed(!pressed)}>
          <Plus />
        </IconButton>
        <IconButton name="Refresh quota" disabled>
          <Refresh />
        </IconButton>
      </div>
      <h3>Busy and disabled</h3>
      <div className="examples">
        <Button id="busy" busy={busy} onClick={wait}>
          Check again
        </Button>
        <span>Pressed {count} times</span>
        <Button kind="main" busy>
          Signing in
        </Button>
        <IconButton name="Refreshing" busy>
          <Refresh />
        </IconButton>
        <Button disabled>Open</Button>
        <Button kind="main" disabled>
          Open App
        </Button>
      </div>
    </>
  );
}

export function Fields() {
  const [search, setSearch] = useState("shop");
  const [port, setPort] = useState("99999");
  return (
    <div className="fields">
      <TextField label="Name" defaultValue="Work" />
      <TextField label="Proxy" placeholder="http://127.0.0.1:7890" hint="Only for this account." />
      <TextField
        label="Port"
        inputMode="numeric"
        value={port}
        onChange={(event) => setPort(event.target.value)}
        error={Number(port) > 65535 ? "The highest port is 65535." : undefined}
      />
      <TextField label="Email" defaultValue="work@example.com" disabled />
      <Select label="Terminal" defaultValue="wt">
        <option value="wt">Windows Terminal with a name that is much too long for this field</option>
        <option value="ps">PowerShell</option>
      </Select>
      <Select label="模型" hint="打开项目时使用。" disabled>
        <option>agy 的默认模型</option>
      </Select>
      <TextArea label="Notes" defaultValue={"公司项目，发票找财务\nSecond line"} />
      <SearchField label="Search projects" clear="Clear search" value={search} onChange={setSearch} />
    </div>
  );
}

export function Choices() {
  const [on, setOn] = useState(true);
  const [chosen, setChosen] = useState([true, false]);
  const [mode, setMode] = useState("ask");
  const all = chosen.every(Boolean);
  return (
    <div className="stack">
      <Switch label="Notify me about tasks" hint="When a task ends or waits for your answer." checked={on} onChange={setOn} />
      <Switch label="登录时启动" checked={!on} onChange={(checked) => setOn(!checked)} />
      <Switch label="Not available on Linux" checked={false} disabled onChange={() => {}} />
      <Checkbox label="All accounts" checked={all} some={chosen.some(Boolean)} onChange={(checked) => setChosen([checked, checked])} />
      {["Work", "个人"].map((name, i) => (
        <Checkbox
          key={name}
          label={name}
          hint={i ? undefined : "work@example.com"}
          checked={chosen[i]}
          onChange={(checked) => setChosen(chosen.map((was, k) => (k === i ? checked : was)))}
        />
      ))}
      <Checkbox label="Signed out" checked disabled onChange={() => {}} />
      <Radios
        label="When an account runs out"
        value={mode}
        onChange={setMode}
        options={[
          { value: "off", label: "Do nothing" },
          { value: "ask", label: "Ask me", hint: "Shows a notification with the account to switch to." },
          { value: "auto", label: "Switch by itself" },
        ]}
      />
    </div>
  );
}

export function Settings() {
  const [hue, setHue] = useState(4);
  const [on, setOn] = useState(true);
  return (
    <div>
      <Options title="Name and look">
        <Option label="Name">
          <TextField hideLabel label="Name" defaultValue="个人" />
        </Option>
        <Option label="Colour">
          <Hues label="Colour" value={hue} names={["Teal", "Amber", "Violet", "Rose", "Green", "Blue"]} onChange={setHue} />
        </Option>
      </Options>
      <Options title="Shared" hint="With what you use without this app.">
        <Switch label="Use my Skills" hint="Takes effect the next time it opens." checked={on} onChange={setOn} />
        <Option label="Sign in again" hint="The old sign-in stays until the new one works.">
          <Button>Sign in again</Button>
        </Option>
      </Options>
    </div>
  );
}
