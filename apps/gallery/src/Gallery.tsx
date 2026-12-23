import { useEffect, useState } from "react";
import { Colors, Motion, Shapes, Type } from "./Foundations";

const THEMES = ["system", "light", "dark"] as const;
type Theme = (typeof THEMES)[number];

const SECTIONS = [
  { id: "colors", name: "Colours", Content: Colors },
  { id: "type", name: "Type", Content: Type },
  { id: "shapes", name: "Spacing, corners and shadows", Content: Shapes },
  { id: "motion", name: "Motion", Content: Motion },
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
        <label>
          Theme
          <select value={theme} onChange={(event) => setTheme(event.target.value as Theme)}>
            <option value="system">As the system</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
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
