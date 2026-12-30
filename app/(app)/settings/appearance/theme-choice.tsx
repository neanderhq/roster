"use client";

import { useSyncExternalStore } from "react";
import { CircleCheck, Monitor, Moon, Sun } from "lucide-react";
import { themeKey } from "@/components/house/theme";

/** The choice of the user menu, with a third way: none, so the page follows the computer. */
type Theme = "system" | "light" | "dark";
const THEMES = [
  { value: "system", label: "Same as this device", note: "Changes when your device does", icon: Monitor },
  { value: "light", label: "Light", note: "Always light", icon: Sun },
  { value: "dark", label: "Dark", note: "Always dark", icon: Moon },
] as const;

function readTheme(): Theme {
  try {
    const saved = localStorage.getItem(themeKey);
    return saved === "dark" || saved === "light" ? saved : "system";
  } catch {
    return "system";
  }
}

const listeners = new Set<() => void>();
function watchTheme(listener: () => void) {
  listeners.add(listener);
  // The user menu changes the class on <html>, and so do other tabs.
  const watch = new MutationObserver(listener);
  watch.observe(document.documentElement, { attributeFilter: ["class"] });
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    watch.disconnect();
    window.removeEventListener("storage", listener);
  };
}

function chooseTheme(theme: Theme) {
  try {
    if (theme === "system") localStorage.removeItem(themeKey);
    else localStorage.setItem(themeKey, theme);
  } catch {
    // Storage may be off. Keep it for this visit.
  }
  document.documentElement.classList.toggle("dark", theme === "system" ? matchMedia("(prefers-color-scheme: dark)").matches : theme === "dark");
  listeners.forEach((listener) => listener());
}

export function ThemeChoice() {
  const theme = useSyncExternalStore(watchTheme, readTheme, () => null);
  return (
    <fieldset data-choice-cards="">
      <legend className="sr-only">Theme</legend>
      {THEMES.map(({ value, label, note, icon: Icon }) => (
        <label key={value} data-choice-card="">
          <input type="radio" name="theme" value={value} checked={theme === value} onChange={() => chooseTheme(value)} />
          <Icon aria-hidden="true" />
          <strong>{label}</strong>
          {/* Plain muted grey is too faint on the chosen card. */}
          <span className="text-[color-mix(in_srgb,var(--muted-foreground)_80%,var(--foreground))]!">{note}</span>
          <CircleCheck data-choice-check="" aria-hidden="true" />
        </label>
      ))}
    </fieldset>
  );
}
