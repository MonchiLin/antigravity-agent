import {
  Button,
  type Command,
  CommandPalette,
  Dialog,
  Menu,
  type Message,
  Messages,
  Note,
  TextField,
} from "@antigravity-agent/ui";
import { useRef, useState } from "react";

const COMMANDS = [
  { group: "Projects", title: "Open shop-backend", hint: "Work" },
  { group: "Projects", title: "打开 blog", hint: "个人" },
  { group: "Accounts", title: "Open App with Work", hint: "62% left this week" },
  { group: "Conversations", title: "Fix the order timeout", about: "…the pool was too small for the rush hour…", hint: "Work, Dec 23" },
  { group: "Pages", title: "Go to Usage" },
  { group: "Pages", title: "Go to a page with a name that is much too long for the palette, so it has to be cut off", hint: "Never" },
];

export function Overlays() {
  const [open, setOpen] = useState<"dialog" | "busy" | "palette" | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [text, setText] = useState("");
  const [last, setLast] = useState("nothing");
  const area = useRef<HTMLDivElement>(null);
  const close = () => {
    setOpen(null);
    setText("");
  };
  const fits = COMMANDS.filter((c) => c.title.toLowerCase().includes(text.trim().toLowerCase()));
  const groups = [...new Set(fits.map((c) => c.group))].map((group) => ({
    id: group,
    title: group,
    commands: fits.filter((c) => c.group === group).map((c): Command => ({ ...c, id: c.title, run: () => setLast(c.title) })),
  }));
  return (
    <>
      <div className="examples">
        <Button id="open-dialog" onClick={() => setOpen("dialog")}>
          Dialog
        </Button>
        <Button id="open-busy" onClick={() => setOpen("busy")}>
          Dialog that is busy
        </Button>
        <Button id="open-palette" onClick={() => setOpen("palette")}>
          Command palette
        </Button>
        <Button id="say" onClick={() => setMessage({ text: "已刷新 8 个账号的额度" })}>
          Message
        </Button>
        <Button id="say-undo" onClick={() => setMessage({ text: "Removed shop-backend from the list", undo: () => setLast("undone") })}>
          Message with undo
        </Button>
        <span id="last">Last: {last}</span>
      </div>
      <h3>Menu, also with a right click anywhere in the line</h3>
      <div className="example-line" data-line ref={area}>
        shop-backend
        <Menu
          small
          label="Actions for shop-backend"
          area={area}
          items={[
            { label: "Open folder", onSelect: () => setLast("folder") },
            { label: "Not possible now", disabled: true, onSelect: () => setLast("wrong") },
            { label: "复制路径", onSelect: () => setLast("copy") },
            { label: "Remove from the list", danger: true, onSelect: () => setLast("remove") },
          ]}
        />
      </div>
      <h3>Notes</h3>
      <div className="stack">
        <Note action={<Button small>Sign in again</Button>}>Work is signed out. Its quota can't be read.</Note>
        <Note more={{ label: "Details", text: "agy: dial tcp 127.0.0.1:7890: connection refused" }} close="Close" onClose={() => {}}>
          无法连接 Google。请检查网络或代理设置。
        </Note>
        <Note kind="care">This account shares its sign-in with the app you normally use.</Note>
      </div>
      {(open === "dialog" || open === "busy") && (
        <Dialog
          title="Add a project over SSH"
          close="Close"
          busy={open === "busy"}
          onClose={close}
          actions={
            <>
              <Button onClick={close}>Cancel</Button>
              <Button kind="main" busy={open === "busy"} onClick={close}>
                Add project
              </Button>
            </>
          }
        >
          <TextField label="Host" data-autofocus="" placeholder="me@example.com" />
          <TextField label="Folder" hint="From the root of that computer." />
        </Dialog>
      )}
      {open === "palette" && (
        <CommandPalette
          label="Search and commands"
          placeholder="Search, or do something"
          text={text}
          groups={groups}
          status={fits.length ? "↑ ↓ to choose, Enter to do it" : `Nothing found for “${text}”`}
          onText={setText}
          onClose={close}
        />
      )}
      <Messages message={message} undo="Undo" close="Close" onClose={() => setMessage(null)} />
    </>
  );
}
