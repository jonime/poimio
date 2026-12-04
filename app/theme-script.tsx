export type ThemeChoice = "light" | "dark" | "system";

declare global {
  interface Window {
    __poimioSetTheme: (choice: ThemeChoice) => void;
  }
}

export function resolveTheme(choice: ThemeChoice, systemDark: boolean): boolean {
  return choice === "dark" || (choice === "system" && systemDark);
}

function initializeTheme(resolve: typeof resolveTheme) {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  let choice: ThemeChoice = "system";

  try {
    const stored = localStorage.getItem("poimio-theme");
    if (stored === "light" || stored === "dark" || stored === "system") choice = stored;
  } catch {}

  function applyTheme() {
    const dark = resolve(choice, media.matches);
    document.documentElement.classList.toggle("dark", dark);
    for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
      meta.setAttribute("content", dark ? "#0a0a0a" : "#ffffff");
    }
  }

  function setTheme(next: ThemeChoice) {
    if (choice === "system") media.removeEventListener("change", applyTheme);
    choice = next;
    try {
      localStorage.setItem("poimio-theme", choice);
    } catch {}
    if (choice === "system") media.addEventListener("change", applyTheme);
    applyTheme();
  }

  window.__poimioSetTheme = setTheme;
  if (choice === "system") media.addEventListener("change", applyTheme);
  applyTheme();
}

export const themeScript = `(${initializeTheme.toString()})(${resolveTheme.toString()})`;

export function ThemeScript() {
  return (
    <script
      // biome-ignore lint/security/noDangerouslySetInnerHtml: The script is static application code.
      dangerouslySetInnerHTML={{ __html: themeScript }}
    />
  );
}
