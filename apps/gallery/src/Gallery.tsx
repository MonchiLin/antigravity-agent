import { useEffect, useState } from "react";
import { Select } from "@antigravity-agent/ui";
import { Charts, Meters } from "./Charts";
import { Buttons, Choices, Fields, Settings } from "./Controls";
import { Parts, Windows } from "./Layout";
import { Overlays } from "./Overlays";
import { Colors, Motion, Shapes, Type } from "./Foundations";

const THEMES = ["system", "light", "dark"] as const;
type Theme = (typeof THEMES)[number];

const SECTIONS = [
  { id: "colors", name: "Colours", Content: Colors },
  { id: "type", name: "Type", Content: Type },
  { id: "shapes", name: "Spacing, corners and shadows", Content: Shapes },
  { id: "motion", name: "Motion", Content: Motion },
  { id: "buttons", name: "Buttons", Content: Buttons },
  { id: "fields", name: "Fields", Content: Fields },
  { id: "choices", name: "Choices", Content: Choices },
  { id: "settings", name: "Settings", Content: Settings },
  { id: "parts", name: "Tabs and tables", Content: Parts },
  { id: "meters", name: "Meters", Content: Meters },
  { id: "charts", name: "Charts", Content: Charts },
  { id: "overlays", name: "Dialogs, menus and messages", Content: Overlays },
  { id: "windows", name: "Window, lists and details", Content: Windows },
];

/** Everything in the component package, without the app. */
export function Gallery() {
  const [theme, setTheme] = useState<Theme>(() => {
    const wanted = new URLSearchParams(location.search).get("theme");
    return THEMES.find((theme) => theme === wanted) ?? "system";
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  return (
    <div className="gallery">
      <nav aria-label="Sections">
        <h1>Components</h1>
        {SECTIONS.map(({ id, name }) => (
          <a key={id} href={`#${id}`}>
            {name}
          </a>
        ))}
        <div className="theme">
          <Select label="Theme" value={theme} onChange={(event) => setTheme(event.target.value as Theme)}>
            <option value="system">As the system</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </Select>
        </div>
      </nav>
      <main>
        {SECTIONS.map(({ id, name, Content }) => (
          <section key={id} id={id} aria-labelledby={`${id}-title`}>
            <h2 id={`${id}-title`}>{name}</h2>
            <Content />
          </section>
        ))}
      </main>
    </div>
  );
}
