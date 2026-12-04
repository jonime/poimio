"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

export function GuestHeader({ children }: { children: ReactNode }) {
  // The public homepage has its own branding above the sign-in controls.
  return usePathname() === "/" ? null : children;
}

// The homepage may resolve to the guest landing, which has no header, so it
// keeps an empty fallback; other pages reserve the header while the session loads.
export function HeaderFallback({ children }: { children: ReactNode }) {
  return usePathname() === "/" ? null : children;
}
