import { execFileSync } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHuman, type Human } from "@humanjs/playwright";
import { type Browser, type BrowserContext, chromium, type Locator, type Page } from "playwright";
import { DEMO_USER_EMAIL, DEMO_USER_PASSWORD, requireDemoSupabaseUrl } from "../lib/demo-stack.ts";

// Captures the app scenes of the final video from the demo stack and dev server (pnpm demo:stack
// start, pnpm demo:dev) as demo/capture/<scene>.mp4. Every scene starts from a reset and a fresh
// browser at a fixed viewport, light theme, and a seeded cursor, so reruns look the same.
// Usage: pnpm demo:capture [scene ...]   (no arguments captures every scene)
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = resolve(root, "demo/capture");
const rawDir = resolve(outDir, "raw");
const base = process.env.DEMO_APP_URL ?? "http://localhost:3002";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url) throw new Error("Run through pnpm demo:capture");
requireDemoSupabaseUrl(url);

const manifest = JSON.parse(
  await readFile(resolve(root, "docs/course/final-video/manifest.json"), "utf8"),
) as { heroes: { id: string; role: string }[] };
const id = (role: string, index = 0) => {
  const hero = manifest.heroes.filter((h) => h.role === role)[index];
  if (!hero) throw new Error(`manifest has no ${role} #${index}`);
  return hero.id;
};

const timeout = { timeout: 30_000 };
const see = (locator: Locator) => locator.waitFor({ state: "visible", ...timeout });
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;
type Scene = {
  slug: string;
  likes?: boolean; // reset --with-likes (discovery and interest map scenes)
  onboarded?: boolean; // finish topic onboarding before recording
  google?: boolean; // start signed out and fake the Google sign-in
  run: (scene: { page: Page; human: Human }) => Promise<void>;
};

const card = (page: Page, itemId: string) => page.locator(`article[data-feed-item-id="${itemId}"]`);

// The feed loads more items while scrolling, so scroll until the locator exists, then centre it.
async function scrollTo(page: Page, human: Human, locator: Locator) {
  for (let i = 0; i < 40 && (await locator.count()) === 0; i++) {
    await page.mouse.wheel(0, 1600);
    await page.waitForTimeout(250);
  }
  await human.scroll(locator.first(), { block: "center" });
}

// Waits for the target to appear (pages render after navigation) and then clicks it like a person.
async function tap(human: Human, target: Locator) {
  await see(target.first());
  await human.click(target.first());
}

async function write(human: Human, target: Locator, text: string) {
  await see(target);
  await human.type(target, text);
}

async function refreshFeed(page: Page, human: Human) {
  await human.scroll("top");
  await tap(human, page.getByRole("button", { name: "Refresh feed" }));
  await pause(3000);
}

const scenes: Scene[] = [
  {
    slug: "intro",
    run: async ({ page, human }) => {
      await human.goto(`${base}/`);
      await see(page.locator("article, li").first());
      await pause(3000);
      await human.scroll({ by: 500 });
      await pause(2500);
    },
  },
  {
    slug: "getting-started",
    google: true,
    run: async ({ page, human }) => {
      await human.goto(`${base}/`);
      await pause(3500);
      await tap(human, page.getByRole("button", { name: /Sign in with Google/ }).first());
      for (const topic of ["AI and software", "World news"]) {
        await tap(human, page.locator('[data-slot="toggle-group-item"]', { hasText: topic }));
      }
      await tap(human, page.getByRole("button", { name: "Show my feed" }));
      await see(page.getByText(/Recent from/).first());
      await pause(2500);
      const described = card(page, id("ai-description", 0));
      await scrollTo(page, human, described);
      await pause(4000);
    },
  },
  {
    slug: "learning-interests",
    onboarded: true,
    run: async ({ page, human }) => {
      await human.goto(`${base}/`);
      const liked = card(page, id("liked-story"));
      await scrollTo(page, human, liked);
      await pause(2000);
      await tap(human, liked.getByRole("button", { name: "Like", exact: true }));
      await pause(1500);
      await refreshFeed(page, human);
      const match = card(page, id("cross-language-match", 1));
      await scrollTo(page, human, match);
      await see(match.getByText(/Similar to .*which you liked/));
      await pause(4500);
      const skipped = card(page, id("not-interested"));
      await scrollTo(page, human, skipped);
      await pause(1500);
      await tap(human, skipped.getByRole("button", { name: "Not interested", exact: true }));
      await pause(2000);
      const seen = card(page, id("seen-video"));
      await scrollTo(page, human, seen);
      await pause(1500);
      await tap(human, seen.getByRole("button", { name: "Seen", exact: true }));
      await pause(2500);
    },
  },
  {
    slug: "tune-feed",
    onboarded: true,
    run: async ({ page, human }) => {
      await human.goto(`${base}/preferences/tune`);
      await pause(1500);
      await write(
        human,
        page.locator("#preference-request"),
        "More electric cars, less motorsport",
      );
      await pause(1000);
      await tap(human, page.getByRole("button", { name: "Tune feed" }));
      await see(page.getByText("Electric cars").first());
      await see(page.getByText("Motorsport").first());
      await pause(5000);
      await human.goto(`${base}/`);
      await refreshFeed(page, human);
      const matched = page.getByText("Matches your preference: Electric cars");
      await scrollTo(page, human, matched);
      await pause(4000);
    },
  },
  {
    slug: "discover-more",
    onboarded: true,
    run: async ({ page, human }) => {
      await human.goto(`${base}/search`);
      await pause(1000);
      await write(human, page.getByPlaceholder(/sähköautot/), "sähköautot");
      await tap(human, page.locator("form").getByRole("button", { name: "Search", exact: true }));
      await see(page.locator("ul li a[target=_blank]").first());
      await pause(1500);
      await human.scroll({ by: 400 });
      await pause(4000);
      await human.goto(`${base}/`);
      const group = page.locator("article[data-feed-item-id]", { hasText: "Also covered by:" });
      await scrollTo(page, human, group);
      await pause(2000);
      await tap(human, group.first().getByRole("button", { name: /^More actions for/ }));
      await tap(human, page.getByRole("menuitem", { name: "More like this" }));
      await see(page.locator('[aria-label^="More like "]').first());
      await pause(5000);
    },
  },
  {
    slug: "other-features",
    onboarded: true,
    run: async ({ page, human }) => {
      await human.goto(`${base}/preferences/sources`);
      await see(page.getByText("Yle").first());
      await pause(3000);
      await human.scroll({ by: 500 });
      await pause(2500);
      await human.goto(`${base}/history`);
      await pause(3500);
      await page.context().clearCookies();
      await human.goto(`${base}/`);
      await pause(4000);
    },
  },
  {
    slug: "adding-sources",
    likes: true,
    run: async ({ page, human }) => {
      await human.goto(`${base}/preferences/sources`);
      await pause(1500);
      await tap(human, page.getByRole("button", { name: "Add source" }));
      await write(human, page.locator("#source-url"), "https://xkcd.com/atom.xml");
      await tap(human, page.getByRole("button", { name: "Find feed" }));
      await page.waitForFunction(
        () => document.querySelector<HTMLInputElement>("#source-name")?.value === "xkcd.com",
        undefined,
        timeout,
      );
      await pause(3000);
      await tap(human, page.getByRole("button", { name: "Submit for review" }));
      await tap(human, page.getByRole("button", { name: "Approve and add" }));
      await pause(3000);
      await human.goto(`${base}/admin/sources`);
      const candidate = page.getByRole("group", { name: "ETN.fi" });
      await see(candidate);
      await human.scroll(candidate, { block: "center" });
      await pause(5000);
      await tap(human, candidate.getByRole("button", { name: /Approve/ }));
      await pause(3000);
    },
  },
  {
    slug: "how-ai-helps",
    likes: true,
    run: async ({ page, human }) => {
      await human.goto(`${base}/liked`);
      await tap(human, page.getByRole("button", { name: "Map" }));
      await see(page.locator('[aria-label^="Map of"]'));
      await pause(5000);
      await human.move(page.locator('[aria-label^="Map of"]'));
      await pause(4000);
    },
  },
];

async function newContext(browser: Browser, storageState?: StorageState, recording = true) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1.5,
    colorScheme: "light",
    ...(recording ? { recordVideo: { dir: rawDir, size: { width: 1920, height: 1080 } } } : {}),
    ...(storageState ? { storageState } : {}),
  });
  // Hide the Next.js dev indicator and the local-only sign-in button; React may replace the DOM
  // during hydration, so re-apply continuously.
  await context.addInitScript((hide) => {
    localStorage.setItem("poimio-theme", "light");
    if (!hide) return;
    setInterval(() => {
      for (const portal of document.querySelectorAll<HTMLElement>("nextjs-portal")) {
        portal.style.display = "none";
      }
      for (const button of document.querySelectorAll<HTMLElement>("button")) {
        if (button.textContent?.trim() === "Local sign-in") button.style.display = "none";
      }
    }, 50);
  }, recording);
  return context;
}

// Resets the demo database, signs in off-camera, optionally onboards, and warms the dev server's
// route compilation so no compile delay appears on camera.
async function prepare(browser: Browser, scene: Scene): Promise<StorageState> {
  execFileSync("pnpm", ["demo:reset", ...(scene.likes ? ["--", "--with-likes"] : [])], {
    cwd: root,
    stdio: "ignore",
  });
  const context = await newContext(browser, undefined, false);
  const page = await context.newPage();
  await page.goto(`${base}/login`);
  await page.getByRole("button", { name: "Local sign-in" }).click();
  await page.locator("#email").fill(DEMO_USER_EMAIL);
  await page.locator("#password").fill(DEMO_USER_PASSWORD);
  await page.getByRole("button", { name: "Sign in with email" }).click();
  await see(page.getByRole("button", { name: "User menu" }));
  if (scene.onboarded) {
    for (const topic of ["AI and software", "World news"]) {
      await page.locator('[data-slot="toggle-group-item"]', { hasText: topic }).click();
    }
    await page.getByRole("button", { name: "Show my feed" }).click();
    await see(page.getByText(/Recent from/).first());
    if (scene.slug === "other-features") {
      const seen = card(page, id("seen-video"));
      for (let i = 0; i < 40 && (await seen.count()) === 0; i++) await page.mouse.wheel(0, 1500);
      await seen.first().scrollIntoViewIfNeeded(timeout);
      await seen.getByRole("button", { name: "Seen", exact: true }).click();
      await pause(1500);
    }
  }
  for (const path of [
    "/",
    "/search",
    "/history",
    "/liked",
    "/preferences/sources",
    "/preferences/tune",
    "/admin/sources",
  ]) {
    await page.goto(`${base}${path}`);
    await page.waitForLoadState("networkidle");
  }
  const state = await context.storageState();
  await context.close();
  return state;
}

async function capture(browser: Browser, scene: Scene) {
  const state = await prepare(browser, scene);
  const context = await newContext(browser, scene.google ? undefined : state);
  if (scene.google) {
    // The real Google button runs; the redirect to Google is answered with the saved session.
    await context.route("**/auth/v1/authorize**", async (route) => {
      await context.addCookies(state.cookies);
      await route.fulfill({ status: 302, headers: { location: `${base}/` } });
    });
  }
  const page = await context.newPage();
  const human = await createHuman(page, {
    personality: {
      extends: "careful",
      mouse: { misclickProbability: 0, overshootProbability: 0 },
      typing: { typoProbability: 0 },
    },
    seed: `poimio-${scene.slug}`,
    speed: "human",
  });
  await scene.run({ page, human });
  await pause(1000);
  const video = page.video();
  await context.close();
  const file = resolve(outDir, `${scene.slug}.mp4`);
  await video?.saveAs(resolve(rawDir, `${scene.slug}.webm`));
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-y",
    "-i",
    resolve(rawDir, `${scene.slug}.webm`),
    "-r",
    "30",
    "-c:v",
    "libx264",
    "-crf",
    "16",
    "-pix_fmt",
    "yuv420p",
    file,
  ]);
  const seconds = execFileSync(
    "ffprobe",
    ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file],
    { encoding: "utf8" },
  ).trim();
  console.log(`captured ${scene.slug}: ${Number.parseFloat(seconds).toFixed(1)} s`);
}

const wanted = process.argv.slice(2).filter((arg) => arg !== "--");
const selected = wanted.length > 0 ? scenes.filter((s) => wanted.includes(s.slug)) : scenes;
if (selected.length === 0) {
  throw new Error(`Unknown scene; choose from ${scenes.map((s) => s.slug).join(", ")}`);
}
await mkdir(outDir, { recursive: true });
const browser = await chromium.launch();
try {
  for (const scene of selected) await capture(browser, scene);
} finally {
  await browser.close();
}
