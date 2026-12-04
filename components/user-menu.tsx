"use client";

import {
  ChevronDownIcon,
  LogOutIcon,
  RssIcon,
  SlidersHorizontalIcon,
  UserRoundIcon,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { signOut } from "@/app/auth/actions";
import type { ThemeChoice } from "@/app/theme-script";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuLinkItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function UserMenu({
  displayName,
  isAdmin = false,
}: {
  displayName: string | null | undefined;
  isAdmin?: boolean;
}) {
  const firstName = displayName?.trim().split(/\s+/)[0];
  const signOutFormRef = useRef<HTMLFormElement | null>(null);
  const [theme, setTheme] = useState<ThemeChoice>("system");

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem("poimio-theme");
      if (stored === "light" || stored === "dark" || stored === "system") setTheme(stored);
    } catch {}
  }, []);

  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger
          render={<Button variant="ghost" aria-label="User menu" title={firstName ?? "Account"} />}
        >
          <UserRoundIcon data-icon="inline-start" aria-hidden="true" />
          {firstName && <span className="hidden sm:inline">{firstName}</span>}
          <ChevronDownIcon className="hidden sm:block" data-icon="inline-end" aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuGroup>
            <DropdownMenuLinkItem render={<Link href="/preferences/tune" />} closeOnClick>
              <SlidersHorizontalIcon data-icon="inline-start" aria-hidden="true" />
              Tune feed
            </DropdownMenuLinkItem>
            <DropdownMenuLinkItem render={<Link href="/preferences/sources" />} closeOnClick>
              <RssIcon data-icon="inline-start" aria-hidden="true" />
              Sources
            </DropdownMenuLinkItem>
            <DropdownMenuLinkItem render={<Link href="/preferences/account" />} closeOnClick>
              <UserRoundIcon data-icon="inline-start" aria-hidden="true" />
              Account
            </DropdownMenuLinkItem>
            {isAdmin && (
              <DropdownMenuLinkItem render={<Link href="/admin/sources" />} closeOnClick>
                Source discovery
              </DropdownMenuLinkItem>
            )}
            <DropdownMenuItem onClick={() => signOutFormRef.current?.requestSubmit()}>
              <LogOutIcon data-icon="inline-start" aria-hidden="true" />
              Log out
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuGroup>
            <DropdownMenuLabel>Theme</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={theme}
              onValueChange={(choice: ThemeChoice) => {
                setTheme(choice);
                window.__poimioSetTheme(choice);
              }}
            >
              <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="system">System</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <form ref={signOutFormRef} action={signOut} className="hidden" />
    </>
  );
}
