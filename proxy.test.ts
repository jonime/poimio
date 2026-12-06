import { expect, it } from "vitest";
import { sessionRoutes } from "./proxy";

it("refreshes the session on the protected source discovery route", () => {
  expect(sessionRoutes.has("/admin/sources")).toBe(true);
  expect(sessionRoutes.has("/admin/metrics")).toBe(true);
  expect(sessionRoutes.has("/admin/metrics/export")).toBe(true);
  expect(sessionRoutes.has("/preferences/account")).toBe(true);
  expect(sessionRoutes.has("/preferences/account/export")).toBe(true);
  expect(sessionRoutes.has("/search")).toBe(true);
});
