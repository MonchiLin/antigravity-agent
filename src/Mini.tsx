import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { AppWindow, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { backend, type State } from "./backend";
import { tightest } from "./components/AccountCard";
import { resolveLanguage, translator } from "./i18n";

/** The small window that stays in front of the others. */
export function Mini() {
  const [state, setState] = useState<State | null>(null);
  const [, setNow] = useState(0);
  const box = useRef<HTMLElement>(null);
  // Where the pointer went down. Tauri's own drag regions start at once, and on Windows
  // a click without any movement then keeps the window from ever being dragged again.
  const pressed = useRef<[number, number] | null>(null);

  useEffect(() => {
    const stop = listen<State>("state", (event) => setState(event.payload));
    stop.then(backend.state).then(setState, () => {});
    // Limits also reset while nothing else changes.
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => {
      clearInterval(timer);
      stop.then((unlisten) => unlisten());
    };
  }, []);

  const zoom = state?.settings.zoom;
  const ready = state !== null;
  // Another zoom needs another size.
  useEffect(() => {
    if (!box.current || !ready) return;
    const observer = new ResizeObserver(([entry]) => {
      backend.fitMini(Math.ceil(entry.borderBoxSize[0].blockSize)).catch(() => {});
    });
    observer.observe(box.current);
    return () => observer.disconnect();
  }, [ready, zoom]);

  if (!state) return null;
  const language = resolveLanguage(state.settings.language);
  const t = translator(language);
  const { hiddenModels } = state.settings;
  const accounts = state.accounts.filter((account) => !account.paused);
  return (
    <main
      className="mini"
      lang={language}
      ref={box}
      onPointerDown={(event) => {
        const onButton = event.target instanceof Element && event.target.closest("button");
        if (event.button !== 0 || onButton) return;
        pressed.current = [event.screenX, event.screenY];
        // A quick movement leaves the small window at once.
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerUp={() => {
        pressed.current = null;
      }}
      onPointerMove={(event) => {
        if (!pressed.current) return;
        const [x, y] = pressed.current;
        if (Math.hypot(event.screenX - x, event.screenY - y) < 4) return;
        pressed.current = null;
        getCurrentWindow().startDragging().catch(() => {});
      }}
    >
      <header>
        <span>{t("miniWindow")}</span>
        <button className="icon-button" title={t("openMain")} aria-label={t("openMain")} onClick={backend.showWindow}>
          <AppWindow />
        </button>
        <button
          className="icon-button"
          title={t("close")}
          aria-label={t("close")}
          onClick={() => backend.saveSettings({ ...state.settings, miniWindow: false })}
        >
          <X />
        </button>
      </header>
      {accounts.length === 0 && <p className="muted">{t("noAccounts")}</p>}
      <ul>
        {accounts.map((account) => {
          const shown = account.quota?.groups.filter(({ name }) => !hiddenModels.includes(name));
          const quota = account.quota && shown?.length ? { ...account.quota, groups: shown } : account.quota;
          const low = tightest(quota);
          const percent = low && Math.floor(low.bucket.remaining * 100);
          // A connection that is down says nothing about the account.
          const problem =
            account.problem && !["network", "proxy", "timeout"].includes(account.problem.code);
          return (
            <li
              key={account.id}
              className="meter"
              data-color={account.color}
              data-level={
                percent === undefined || percent >= 30 ? "high" : percent < 10 ? "low" : "medium"
              }
            >
              <div>
                <span>{account.name}</span>
                <strong>
                  {problem
                    ? t("needsAttention")
                    : percent !== undefined
                      ? `${percent}%`
                      : quota
                        ? t("wasReset")
                        : "–"}
                </strong>
              </div>
              {!problem && percent !== undefined && (
                <progress
                  max={100}
                  value={percent}
                  aria-label={`${account.name} · ${low?.group}`}
                />
              )}
            </li>
          );
        })}
      </ul>
    </main>
  );
}
