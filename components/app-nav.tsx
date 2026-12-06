"use client";

import { SearchIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLinkItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const navItems = [
  { href: "/", label: "Feed" },
  { href: "/liked", label: "Liked" },
  { href: "/history", label: "History" },
  { href: "/search", label: "Search", iconOnlyBelowSm: true },
] as const;

const guestNavItems = [{ href: "/", label: "Home" }] as const;

export function AppNav({ guest = false }: { guest?: boolean }) {
  const pathname = usePathname();
  const items = guest ? guestNavItems : navItems;

  return (
    <nav className="flex items-center gap-1" aria-label="Main navigation">
      {items.map((item) => {
        const current = item.href === pathname;
        const compact = "iconOnlyBelowSm" in item && item.iconOnlyBelowSm;
        return (
          <Button
            key={item.href}
            variant={current ? "default" : "ghost"}
            nativeButton={false}
            render={
              <Link
                href={item.href as Route}
                aria-current={current ? "page" : undefined}
                aria-label={compact ? item.label : undefined}
              />
            }
          >
            {compact ? (
              <>
                <SearchIcon aria-hidden="true" className="sm:hidden" />
                <span className="hidden sm:inline">{item.label}</span>
              </>
            ) : (
              item.label
            )}
          </Button>
        );
      })}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger render={<Button variant="ghost" />}>More</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuGroup>
            <DropdownMenuLinkItem render={<Link href="/about" />} closeOnClick>
              About
            </DropdownMenuLinkItem>
            <DropdownMenuLinkItem render={<Link href="/contact" />} closeOnClick>
              Contact
            </DropdownMenuLinkItem>
            <DropdownMenuLinkItem render={<Link href="/privacy" />} closeOnClick>
              Privacy policy
            </DropdownMenuLinkItem>
            <DropdownMenuLinkItem href="https://github.com/jonime/poimio" closeOnClick>
              GitHub
            </DropdownMenuLinkItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </nav>
  );
}
