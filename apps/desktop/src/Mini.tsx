import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { IconButton, Letter, levelOf, Meter } from "@antigravity-agent/ui";
import { AppWindow, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { backend, type State } from "./backend";
import { Old } from "./components/ui";
import { oldBecause, resolveLanguage, translator, usePageLanguage } from "./i18n";
import { needsUser, percent, tightest, visibleQuota } from "./quota";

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

  usePageLanguage(state ? resolveLanguage(state.settings.language) : undefined);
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
        <IconButton small name={t("openMain")} onClick={() => backend.showWindow()}>
          <AppWindow />
        </IconButton>
        <IconButton
          small
          name={t("close")}
          onClick={() => backend.saveSettings({ ...state.settings, miniWindow: false })}
        >
          <X />
        </IconButton>
      </header>
      {accounts.length === 0 && <p className="page-note">{t("noAccounts")}</p>}
      <ul>
        {accounts.map((account) => {
          const quota = visibleQuota(account, hiddenModels);
          const low = tightest(quota);
          const left = low && low.bucket.remaining;
          const old = oldBecause(t, language, account, state.settings.refreshMinutes, Date.now());
          return (
            <li key={account.id}>
              <Letter name={account.name} hue={account.color} />
              <span className="mini-name">
                <span title={account.name}>{account.name}</span>
                {old && <Old why={old} />}
              </span>
              {needsUser(account) ? (
                <small className="bad">{t("needsAttention")}</small>
              ) : left !== undefined ? (
                <>
                  <Meter name={`${account.name}, ${low?.group}`} left={left} />
                  <b className="value" data-level={levelOf(left)}>
                    {percent(left)}
                  </b>
                </>
              ) : (
                <small>{quota ? t("wasReset") : "–"}</small>
              )}
            </li>
          );
        })}
      </ul>
    </main>
  );
}
