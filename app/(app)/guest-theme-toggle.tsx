"use client";

import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react";
import { useEffect, useState } from "react";
import type { ThemeChoice } from "@/app/theme-script";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

export function GuestThemeToggle() {
  const [theme, setTheme] = useState<ThemeChoice>("system");

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem("poimio-theme");
      if (stored === "light" || stored === "dark" || stored === "system") setTheme(stored);
    } catch {}
  }, []);

  return (
    <ToggleGroup
      aria-label="Theme"
      variant="outline"
      size="sm"
      spacing={0}
      value={[theme]}
      onValueChange={(choices) => {
        const choice = choices[0] as ThemeChoice | undefined;
        if (!choice) return;
        setTheme(choice);
        window.__poimioSetTheme(choice);
      }}
    >
      <ToggleGroupItem value="light" aria-label="Light theme" title="Light theme">
        <SunIcon aria-hidden="true" />
      </ToggleGroupItem>
      <ToggleGroupItem value="dark" aria-label="Dark theme" title="Dark theme">
        <MoonIcon aria-hidden="true" />
      </ToggleGroupItem>
      <ToggleGroupItem value="system" aria-label="System theme" title="System theme">
        <MonitorIcon aria-hidden="true" />
      </ToggleGroupItem>
    </ToggleGroup>
  );
}
