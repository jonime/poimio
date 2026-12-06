"use client";

import { MenuIcon } from "lucide-react";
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
import { Separator } from "@/components/ui/separator";

const navItems = [
  { href: "/", label: "Feed" },
  { href: "/liked", label: "Liked" },
  { href: "/history", label: "History" },
  { href: "/search", label: "Search" },
] as const;

const guestNavItems = [{ href: "/", label: "Home" }] as const;

const moreItems = (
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
);

export function AppNav({ guest = false }: { guest?: boolean }) {
  const pathname = usePathname();
  const items = guest ? guestNavItems : navItems;

  return (
    <nav className="flex items-center gap-1" aria-label="Main navigation">
      {!guest && (
        <div className="sm:hidden">
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger
              render={
                <Button variant="ghost" aria-label="Menu">
                  <MenuIcon data-icon="inline-start" aria-hidden="true" />
                  Menu
                </Button>
              }
            />
            <DropdownMenuContent>
              <DropdownMenuGroup>
                {navItems.map((item) => {
                  const current = item.href === pathname;
                  return (
                    <DropdownMenuLinkItem
                      key={item.href}
                      render={
                        <Link
                          href={item.href as Route}
                          aria-current={current ? "page" : undefined}
                        />
                      }
                      closeOnClick
                    >
                      {item.label}
                    </DropdownMenuLinkItem>
                  );
                })}
              </DropdownMenuGroup>
              <Separator className="my-1" />
              {moreItems}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
      <div className={guest ? "flex items-center gap-1" : "hidden items-center gap-1 sm:flex"}>
        {items.map((item) => {
          const current = item.href === pathname;
          return (
            <Button
              key={item.href}
              variant={current ? "default" : "ghost"}
              nativeButton={false}
              render={
                <Link href={item.href as Route} aria-current={current ? "page" : undefined} />
              }
            >
              {item.label}
            </Button>
          );
        })}
      </div>
      <div className={guest ? undefined : "hidden sm:block"}>
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger render={<Button variant="ghost" />}>More</DropdownMenuTrigger>
          <DropdownMenuContent>{moreItems}</DropdownMenuContent>
        </DropdownMenu>
      </div>
    </nav>
  );
}
