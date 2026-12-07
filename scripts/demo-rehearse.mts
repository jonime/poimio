import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { type Browser, chromium, type Locator, type Page } from "playwright";
import { DEMO_USER_EMAIL, DEMO_USER_PASSWORD, requireDemoSupabaseUrl } from "../lib/demo-stack.ts";

// Rehearses every scripted scene against the demo stack and dev server (pnpm demo:stack start,
// pnpm demo:dev) and asserts the outcome each narration claims. It resets the demo database.
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const base = process.env.DEMO_APP_URL ?? "http://localhost:3002";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url) throw new Error("Run through pnpm demo:rehearse");
requireDemoSupabaseUrl(url);

const manifest = JSON.parse(
  await readFile(resolve(root, "docs/course/final-video/manifest.json"), "utf8"),
) as { heroes: { id: string; role: string }[] };
const id = (role: string, index = 0) => {
  const hero = manifest.heroes.filter((h) => h.role === role)[index];
  if (!hero) throw new Error(`manifest has no ${role} #${index}`);
  return hero.id;
};
const card = (page: Page, itemId: string) => page.locator(`article[data-feed-item-id="${itemId}"]`);

const timeout = { timeout: 30_000 };
const see = (locator: Locator) => locator.waitFor({ state: "visible", ...timeout });

function reset(withLikes: boolean) {
  execFileSync("pnpm", ["demo:reset", ...(withLikes ? ["--", "--with-likes"] : [])], {
    cwd: root,
    stdio: "ignore",
  });
}

async function newPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    colorScheme: "light",
  });
  await context.addInitScript(() => localStorage.setItem("poimio-theme", "light"));
  return context.newPage();
}

async function signIn(page: Page) {
  await page.goto(`${base}/login`);
  await page.getByRole("button", { name: "Local sign-in" }).click();
  await page.locator("#email").fill(DEMO_USER_EMAIL);
  await page.locator("#password").fill(DEMO_USER_PASSWORD);
  await page.getByRole("button", { name: "Sign in with email" }).click();
  await page
    .getByRole("button", { name: "User menu" })
    .waitFor({ state: "visible", timeout: 30_000 });
}

// The feed loads more items while scrolling, so scroll until the locator exists.
async function scrollTo(page: Page, locator: Locator) {
  for (let i = 0; i < 40 && (await locator.count()) === 0; i++) {
    await page.mouse.wheel(0, 1500);
    await page.waitForTimeout(400);
  }
  await locator.first().scrollIntoViewIfNeeded(timeout);
}

async function refreshFeed(page: Page) {
  await page.getByRole("button", { name: "Refresh feed" }).click();
  await page.waitForTimeout(2500);
}

let failures = 0;
async function scene(name: string, run: () => Promise<void>) {
  try {
    await run();
    console.log(`ok    ${name}`);
  } catch (error) {
    failures += 1;
    console.log(`FAIL  ${name}\n${String(error).split("\n").slice(0, 6).join("\n")}`);
  }
}

const browser = await chromium.launch();

reset(false);
let page = await newPage(browser);
await signIn(page);

await scene("onboarding shows a cold feed", async () => {
  for (const topic of ["AI and software", "World news"]) {
    await page.locator('[data-slot="toggle-group-item"]', { hasText: topic }).click();
  }
  await page.getByRole("button", { name: "Show my feed" }).click();
  await see(page.getByText(/Recent from/).first());
});

await scene("same-story group in the cold feed", async () => {
  await see(page.getByText("Also covered by:").first());
});

await scene("AI summary label", async () => {
  await page.goto(`${base}/`);
  for (const index of [0, 1]) {
    const item = card(page, id("ai-description", index));
    await scrollTo(page, item);
    await see(item.getByText("AI summary"));
  }
});

await scene("Not interested and Seen", async () => {
  await page.goto(`${base}/`);
  for (const [itemId, label] of [
    [id("not-interested"), "Not interested"],
    [id("seen-video"), "Seen"],
  ] as const) {
    const item = card(page, itemId);
    await scrollTo(page, item);
    await item.getByRole("button", { name: label, exact: true }).click();
    await item
      .locator(`button[aria-label="${label}"][aria-pressed="true"]`)
      .waitFor({ state: "attached", ...timeout });
  }
});

await scene("like a story and see recommendations", async () => {
  const liked = card(page, id("liked-story"));
  await scrollTo(page, liked);
  await liked.getByRole("button", { name: "Like", exact: true }).click();
  await liked
    .locator('button[aria-label="Like"][aria-pressed="true"]')
    .waitFor({ state: "attached", ...timeout });
  await refreshFeed(page);
  await see(page.getByText(/Similar to .*which you liked/).first());
  const top = await page
    .locator("article[data-feed-item-id]")
    .evaluateAll((els) => els.slice(0, 6).map((el) => el.getAttribute("data-feed-item-id")));
  if (!top.some((topId) => topId?.startsWith("042f52c1")))
    throw new Error(`Engadget Jensen not in top 6: ${top}`);
});

await scene("More like this", async () => {
  const first = page.locator("article[data-feed-item-id]").first();
  await first.getByRole("button", { name: /^More actions for/ }).click();
  await page.getByRole("menuitem", { name: "More like this" }).click();
  await see(page.locator('[aria-label^="More like "]').first());
});

await scene("tune feed", async () => {
  await page.goto(`${base}/preferences/tune`);
  await page.locator("#preference-request").fill("More electric cars, less motorsport");
  await page.getByRole("button", { name: "Tune feed" }).click();
  await see(page.getByText("Electric cars"));
  await see(page.getByText("Motorsport"));
  await page.goto(`${base}/`);
  await refreshFeed(page);
  const matched = page.getByText("Matches your preference: Electric cars");
  await scrollTo(page, matched);
  await see(matched.first());
});

await scene("search in both languages", async () => {
  await page.goto(`${base}/search`);
  const results = page.locator("ul li a[target=_blank]");
  const search = async (query: string) => {
    await page.getByPlaceholder(/sähköautot/).fill(query);
    await page.locator("form").getByRole("button", { name: "Search", exact: true }).click();
    await see(results.first());
  };
  await search("electric cars");
  if ((await results.count()) < 3) throw new Error("too few results");
  await search("sähköautot");
  await see(page.getByText("Suomeksi").first());
  await see(page.getByText("In English").first());
});

await scene("add a source as admin", async () => {
  await page.goto(`${base}/preferences/sources`);
  await page.getByRole("button", { name: "Add source" }).click();
  await page.locator("#source-url").fill("https://xkcd.com/atom.xml");
  await page.getByRole("button", { name: "Find feed" }).click();
  await page.waitForFunction(
    () => document.querySelector<HTMLInputElement>("#source-name")?.value === "xkcd.com",
    undefined,
    timeout,
  );
  await page.getByRole("button", { name: "Submit for review" }).click();
  await page.getByRole("button", { name: "Approve and add" }).click();
  await see(page.getByText("xkcd.com").first());
});

await scene("history and sources pages", async () => {
  await page.goto(`${base}/history`);
  await see(page.getByText(/LONGEST range EVs/).first());
  await page.goto(`${base}/preferences/sources`);
  await see(page.getByText("Yle").first());
});

await page.context().close();

reset(true);
page = await newPage(browser);

await scene("guest preview when signed out", async () => {
  await page.goto(`${base}/`);
  await see(page.locator("article").first());
});

await signIn(page);

await scene("restored web-search candidate", async () => {
  await page.goto(`${base}/admin/sources`);
  await see(page.getByText("ETN.fi").first());
  await see(page.getByText(/65%/).first());
});

await scene("interest map", async () => {
  await page.goto(`${base}/liked`);
  await page.getByRole("button", { name: "Map" }).click();
  await see(page.getByRole("img", { name: /Map of 9 liked items in 3 groups/ }));
  await see(page.getByText("Electric cars", { exact: true }).locator("visible=true").first());
});

await browser.close();
console.log(failures === 0 ? "All scenes passed" : `${failures} scene(s) failed`);
process.exit(failures === 0 ? 0 : 1);
