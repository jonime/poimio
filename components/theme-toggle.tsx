"use client";

import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react";
import { useEffect, useState } from "react";
import type { ThemeChoice } from "@/app/theme-script";
import { DropdownMenuRadioGroup, DropdownMenuRadioItem } from "@/components/ui/dropdown-menu";
import { toggleVariants } from "@/components/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

const choices = [
  { value: "light", label: "Light theme", icon: SunIcon },
  { value: "dark", label: "Dark theme", icon: MoonIcon },
  { value: "system", label: "System theme", icon: MonitorIcon },
] as const;

export function ThemeToggle({ inMenu = false }: { inMenu?: boolean }) {
  const [theme, setTheme] = useState<ThemeChoice>("system");

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem("poimio-theme");
      if (stored === "light" || stored === "dark" || stored === "system") setTheme(stored);
    } catch {}
  }, []);

  function chooseTheme(choice: ThemeChoice) {
    setTheme(choice);
    window.__poimioSetTheme(choice);
  }

  if (inMenu) {
    return (
      <DropdownMenuRadioGroup value={theme} onValueChange={chooseTheme} className="flex w-full">
        {choices.map(({ value, label, icon: Icon }) => (
          <DropdownMenuRadioItem
            key={value}
            value={value}
            aria-label={label}
            title={label}
            closeOnClick={false}
            className={toggleVariants({
              variant: "outline",
              size: "sm",
              className:
                "flex-1 rounded-none border-l-0 px-2 py-0 first:rounded-l-lg first:border-l last:rounded-r-lg aria-checked:bg-muted [&_[data-slot=dropdown-menu-radio-item-indicator]]:hidden",
            })}
          >
            <Icon aria-hidden="true" />
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
    );
  }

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
        chooseTheme(choice);
      }}
    >
      {choices.map(({ value, label, icon: Icon }) => (
        <ToggleGroupItem key={value} value={value} aria-label={label} title={label}>
          <Icon aria-hidden="true" />
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
