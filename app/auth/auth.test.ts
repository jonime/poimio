import { createElement, type ReactNode } from "react";
import { renderToReadableStream, renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppHeader } from "@/components/app-header";
import AppLayout from "../(app)/layout";
import Home, { metadata as homeMetadata } from "../(app)/page";
import PrivacyPage, { metadata as privacyMetadata } from "../(app)/privacy/page";
import { GuestPreview } from "../feed/guest-preview";
import Login from "../login/page";
import { PasswordSignInForm } from "../login/password-sign-in-form";
import { signInAnonymously, signInWithPassword, signOut } from "./actions";
import { GET } from "./callback/route";

const { auth, createClient, rpc, usePathname, logFeedServed, cookies } = vi.hoisted(() => ({
  auth: {
    getClaims: vi.fn(),
    signInAnonymously: vi.fn(),
    signInWithPassword: vi.fn(),
    signOut: vi.fn(),
    exchangeCodeForSession: vi.fn(),
  },
  rpc: vi.fn(),
  createClient: vi.fn(),
  usePathname: vi.fn(),
  logFeedServed: vi.fn(),
  cookies: vi.fn(),
}));

vi.mock("../../lib/supabase/server", () => ({ createClient }));
vi.mock("../../lib/feed-served", () => ({ logFeedServed }));
vi.mock("../feed/guest-preview", () => ({
  GuestPreview: vi.fn(() => createElement("div", null, "Public preview cards")),
}));
vi.mock("next/headers", () => ({ cookies }));
vi.mock("next/navigation", () => ({
  redirect: (destination: string): never => {
    throw new Error(`REDIRECT:${destination}`);
  },
  usePathname,
  useRouter: () => ({ refresh: vi.fn() }),
}));

const verifiedClaims = {
  data: { claims: { sub: "user-a", email: "user-a@example.com" } },
  error: null,
};

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
  usePathname.mockReturnValue("/");
  createClient.mockResolvedValue({ auth, rpc });
  cookies.mockResolvedValue({ get: () => undefined });
  auth.getClaims.mockResolvedValue(verifiedClaims);
  auth.signOut.mockResolvedValue({ error: null });
  auth.signInWithPassword.mockResolvedValue({ error: null });
  auth.signInAnonymously.mockResolvedValue({ error: null });
  rpc.mockImplementation((name: string) =>
    Promise.resolve(name === "is_admin" ? { data: true, error: null } : { data: [], error: null }),
  );
  auth.exchangeCodeForSession.mockResolvedValue({ error: null });
});

function homePage(error?: string, account?: string) {
  return Home({
    searchParams: Promise.resolve({ ...(error && { error }), ...(account && { account }) }),
  });
}

function withAppLayout(children: ReactNode) {
  return AppLayout({ children });
}

async function renderPage(page: ReturnType<typeof withAppLayout>) {
  const stream = await renderToReadableStream(page);
  await stream.allReady;
  return new Response(stream).text();
}

function renderHome(error?: string) {
  return renderPage(homePage(error));
}

describe("signed-in page", () => {
  it("renders the account-deleted notice from the home URL", async () => {
    auth.getClaims.mockResolvedValue({ data: null, error: null });
    const html = await renderPage(homePage(undefined, "deleted"));
    expect(html).toContain("Your account and personal feed data were deleted from the service.");
  });

  it("independently verifies identity before loading the feed", async () => {
    await renderHome();
    expect(auth.getClaims).toHaveBeenCalledExactlyOnceWith();
    expect(auth.getClaims).toHaveBeenCalledBefore(rpc);
    expect(GuestPreview).not.toHaveBeenCalled();
  });

  it("keeps public and personal output separate through sign-in and sign-out", async () => {
    auth.getClaims.mockResolvedValue({ data: null, error: null });
    const guest = await renderPage(withAppLayout(homePage()));
    auth.getClaims.mockResolvedValue(verifiedClaims);
    const signedIn = await renderPage(withAppLayout(homePage()));
    auth.getClaims.mockResolvedValue({ data: null, error: null });
    const signedOut = await renderPage(withAppLayout(homePage()));
    expect(guest).toContain("Public preview cards");
    expect(signedOut).toContain("Public preview cards");
    for (const html of [guest, signedOut]) {
      expect(html).not.toContain('aria-label="User menu"');
      expect(html).not.toContain("Main navigation");
      expect(html).not.toContain("Your feed");
    }
    expect(signedIn).toContain("Your feed");
    expect(signedIn).toContain('aria-label="User menu"');
    expect(signedIn).not.toContain("Public preview cards");
    expect(signedIn).not.toContain("Try it");
    expect(rpc.mock.calls.filter(([name]) => name === "is_admin")).toHaveLength(1);
    expect(GuestPreview).toHaveBeenCalledTimes(2);
  });

  it("renders callback errors even with an existing verified session", async () => {
    const html = await renderHome("callback");
    expect(html).toContain("Sign-in could not be completed. Please try again.");
    expect(html).toContain("Your feed");
    expect(GuestPreview).not.toHaveBeenCalled();
  });

  it("shows the first name, navigation, More menu, and user menu in the shared header", () => {
    const html = renderToStaticMarkup(createElement(AppHeader, { displayName: "Joni Mertoniemi" }));
    expect(html).toContain(">Joni</span>");
    expect(html).not.toContain("Mertoniemi");
    expect(html).not.toContain("user-a@example.com");
    expect(html).toContain('aria-label="User menu"');
    expect(html).toContain("Liked");
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).toContain(">More</button>");
    expect(html).toContain('aria-current="page"');
  });

  it("omits the identity label when no display name is available", () => {
    const html = renderToStaticMarkup(createElement(AppHeader, {}));
    expect(html).not.toContain("@example.com");
    expect(html).toContain('aria-label="User menu"');
  });

  it("keeps a header frame in the shell while the session is still loading", async () => {
    auth.getClaims.mockReturnValue(new Promise(() => {}));
    const renderShell = async () => {
      const controller = new AbortController();
      const stream = await renderToReadableStream(withAppLayout(createElement("main")), {
        signal: controller.signal,
        onError: () => {},
      });
      controller.abort();
      return new Response(stream).text();
    };
    usePathname.mockReturnValue("/privacy");
    const shell = await renderShell();
    expect(shell).toContain("<header");
    expect(shell).toContain('aria-label="Poimio home"');
    expect(shell).not.toContain('aria-label="User menu"');
    usePathname.mockReturnValue("/");
    expect(await renderShell()).not.toContain("<header");
  });

  it("loads and renders the first feed page with a refresh control", async () => {
    rpc.mockResolvedValueOnce({
      data: [
        {
          id: "item-1",
          url: "https://publisher.example/story",
          title: "A useful article",
          summary: "A short summary",
          summary_origin: "feed",
          type: "article",
          language: "en",
          thumbnail_url: "https://publisher.example/image.jpg",
          published_at: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
          source_name: "Example News",
          score: 0.9,
          reason: "similar",
          because_item_id: "liked-1",
          because_title: "A liked article",
        },
      ],
      error: null,
    });

    const html = await renderHome();

    expect(rpc).toHaveBeenCalledWith("get_feed", { p_limit: 30 });
    expect(rpc).toHaveBeenCalledWith("has_positive_signal");
    expect(logFeedServed).toHaveBeenCalledExactlyOnceWith(
      { auth, rpc },
      expect.arrayContaining([expect.objectContaining({ id: "item-1" })]),
      0,
    );
    expect(auth.getClaims).toHaveBeenCalledBefore(logFeedServed);
    expect(html).toContain("A useful article");
    expect(html).toContain("Example News");
    expect(html).toContain("1 hour ago");
    expect(html).toContain("A short summary");
    expect(html).toContain("Similar to A liked article, which you liked");
    expect(html).toContain('href="https://publisher.example/story"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('referrerPolicy="no-referrer"');
    expect(html).toContain('action="/" method="get"');
    expect(html).toContain("Refresh feed");
  });

  it("shows the topic card only for a cold-start feed without a dismissal cookie", async () => {
    rpc.mockImplementation((name: string) =>
      Promise.resolve(
        name === "has_positive_signal"
          ? { data: false, error: null }
          : {
              data: [
                {
                  id: "item-1",
                  url: "https://publisher.example/story",
                  title: "A useful article",
                  summary: "A short summary",
                  summary_origin: "feed",
                  type: "article",
                  language: "en",
                  thumbnail_url: null,
                  published_at: new Date().toISOString(),
                  source_name: "Example News",
                  score: 0.1,
                  reason: "recent",
                  because_item_id: null,
                  because_title: null,
                },
              ],
              error: null,
            },
      ),
    );
    const cold = await renderHome();
    expect(cold).toContain("What are you interested in?");
    expect(cold).toContain("A useful article");
    expect(logFeedServed).toHaveBeenCalledOnce();

    logFeedServed.mockClear();
    rpc.mockImplementation((name: string) =>
      Promise.resolve(
        name === "has_positive_signal" ? { data: true, error: null } : { data: [], error: null },
      ),
    );
    const personal = await renderHome();
    expect(personal).not.toContain("What are you interested in?");
    expect(logFeedServed).toHaveBeenCalledOnce();

    logFeedServed.mockClear();
    cookies.mockResolvedValue({ get: () => ({ value: "1" }) });
    rpc.mockImplementation((name: string) =>
      Promise.resolve(
        name === "has_positive_signal" ? { data: false, error: null } : { data: [], error: null },
      ),
    );
    expect(await renderHome()).not.toContain("What are you interested in?");

    rpc.mockImplementation((name: string) =>
      Promise.resolve(
        name === "has_positive_signal"
          ? { data: null, error: { message: "failed" } }
          : {
              data: [
                {
                  id: "item-1",
                  url: "https://publisher.example/story",
                  title: "A useful article",
                  summary: "A short summary",
                  summary_origin: "feed",
                  type: "article",
                  language: "en",
                  thumbnail_url: null,
                  published_at: new Date().toISOString(),
                  source_name: "Example News",
                  score: 0.1,
                  reason: "recent",
                  because_item_id: null,
                  because_title: null,
                },
              ],
              error: null,
            },
      ),
    );
    const failedCheck = await renderHome();
    expect(failedCheck).not.toContain("What are you interested in?");
    expect(failedCheck).toContain("A useful article");
  });

  it("does not log a failed first feed page", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: new Error("failed") });
    expect(await renderHome()).toContain("The feed could not be loaded");
    expect(logFeedServed).not.toHaveBeenCalled();
  });

  it.each([
    { origin: "ai_generated", visible: true },
    { origin: "feed", visible: false },
    { origin: "page_metadata", visible: false },
  ])("shows the AI summary badge only for $origin provenance", async ({ origin, visible }) => {
    rpc.mockResolvedValueOnce({
      data: [
        {
          id: "item-provenance",
          url: "https://publisher.example/story",
          title: "A useful article",
          summary: "A short summary",
          summary_origin: origin,
          type: "article",
          language: "en",
          thumbnail_url: null,
          published_at: new Date().toISOString(),
          source_name: "Example News",
          score: 0.9,
          reason: "recent",
          because_item_id: null,
          because_title: null,
        },
      ],
      error: null,
    });

    const html = await renderHome();

    expect(html.includes("AI summary")).toBe(visible);
  });

  it.each([
    { data: null, error: null },
    { data: { claims: {} }, error: null },
    { ...verifiedClaims, error: new Error("Unverified claims") },
  ])(
    "shows a public preview for missing or unverified identity independently of proxy",
    async (result) => {
      auth.getClaims.mockResolvedValueOnce(result);
      const html = await renderHome();
      expect(html).toContain("Latest picks");
      expect(html).toContain("Public preview cards");
      expect(html).not.toContain("Your feed");
      expect(rpc).not.toHaveBeenCalled();
      expect(GuestPreview).toHaveBeenCalledTimes(1);
    },
  );

  it("shows a retry message when sign-out fails", async () => {
    const html = await renderHome("sign-out");
    expect(html).toContain("Sign-out failed. Please try again.");
  });

  it("streams the verified header and feed controls while recommendations load", async () => {
    const feed = Promise.withResolvers<{ data: []; error: null }>();
    rpc.mockImplementation((name: string) =>
      name === "is_admin" ? Promise.resolve({ data: true, error: null }) : feed.promise,
    );
    const stream = await renderToReadableStream(withAppLayout(homePage()));
    const reader = stream.getReader();
    try {
      const decoder = new TextDecoder();
      let shell = "";
      while (!shell.includes("Loading your feed...") || !shell.includes("User menu")) {
        const chunk = await reader.read();
        if (chunk.done) break;
        shell += decoder.decode(chunk.value, { stream: true });
      }
      expect(shell).toContain("User menu");
      expect(shell).toContain("Your feed");
      expect(shell).toContain("Refresh feed");
      expect(shell).toContain("Loading your feed...");
      expect(auth.getClaims).toHaveBeenCalledBefore(rpc);
    } finally {
      feed.resolve({ data: [], error: null });
      while (!(await reader.read()).done) {}
    }
  });
});

describe("guest home", () => {
  beforeEach(() => {
    auth.getClaims.mockResolvedValue({ data: null, error: null });
  });

  it("publishes consistent homepage identity in the heading, metadata, and JSON-LD", async () => {
    const html = await renderHome();
    expect(html.replaceAll("<!-- -->", "")).toMatch(
      /<h1[^>]*>Poimio, your content discovery app<\/h1>/,
    );
    expect(homeMetadata.title).toBe("Poimio | Content discovery app");
    expect(homeMetadata.alternates?.canonical).toBe("https://www.poimio.cc/");
    expect(homeMetadata.openGraph).toMatchObject({
      type: "website",
      title: homeMetadata.title,
      url: homeMetadata.alternates?.canonical,
      images: [{ url: "https://www.poimio.cc/full.png", type: "image/png" }],
    });
    const json = html.match(/<script type="application\/ld\+json">(.+?)<\/script>/)?.[1];
    expect(JSON.parse(json ?? "")).toMatchObject({
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      name: "Poimio",
      description: homeMetadata.description,
      keywords: "content discovery app",
      url: homeMetadata.alternates?.canonical,
      publisher: {
        "@type": "Person",
        name: "Joni Mertoniemi",
        url: "https://www.poimio.cc/about",
        contactPoint: {
          "@type": "ContactPoint",
          contactType: "privacy",
          email: "privacy@poimio.cc",
          url: "https://www.poimio.cc/contact",
        },
      },
    });
  });

  it("streams the top sign-in button before the preview resolves", async () => {
    const preview = Promise.withResolvers<Awaited<ReturnType<typeof GuestPreview>>>();
    vi.mocked(GuestPreview).mockReturnValue(preview.promise);

    const stream = await renderToReadableStream(homePage(), {
      signal: AbortSignal.timeout(2_000),
    });
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    try {
      let shell = "";
      while (!shell.includes("Sign in with Google")) {
        const chunk = await reader.read();
        if (chunk.done) break;
        shell += decoder.decode(chunk.value, { stream: true });
      }
      expect(shell).toContain("Sign in with Google");
      expect(shell).not.toContain("Public preview cards");
    } finally {
      preview.resolve(createElement("div", null, "Public preview cards"));
    }
    let remaining = "";
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      remaining += decoder.decode(chunk.value, { stream: true });
    }
    expect(remaining + decoder.decode()).toContain("Public preview cards");
  });

  it("links to the public trust pages", async () => {
    const html = await renderHome();
    expect(html).toContain('href="/privacy"');
    expect(html).toContain("Privacy policy");
    expect(html).toContain('href="/about"');
    expect(html).toContain('href="/contact"');
  });

  it("offers Google sign-in and a private trial outside local development", async () => {
    const html = await renderHome();
    expect(html).toContain("Sign in with Google");
    expect(html.match(/Sign in with Google/g)).toHaveLength(2);
    expect(html).toContain("Try it");
    expect(html).toContain(
      "No account needed. Your trial is private to this browser and deleted after 30 days.",
    );
    expect(html.indexOf("Sign in with Google")).toBeLessThan(html.indexOf("Try it"));
    expect(html).not.toContain("Local sign-in");
    expect(html).toContain('aria-label="Theme"');
    expect(html).not.toContain('type="password"');
  });

  it.each(["localhost", "127.0.0.1", "[::1]"])(
    "also offers email/password in development with %s Supabase",
    async (hostname) => {
      vi.stubEnv("NODE_ENV", "development");
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", `http://${hostname}:55321`);
      const html = await renderHome();
      expect(html).toContain("Sign in with Google");
      expect(html).toContain("Local sign-in");
      expect(html.match(/Sign in with Google/g)).toHaveLength(2);
    },
  );

  it("renders the local email/password form fields", () => {
    const html = renderToStaticMarkup(createElement(PasswordSignInForm));
    expect(html).toContain('type="email"');
    expect(html).toContain('type="password"');
    expect(html).toContain('autoComplete="username"');
    expect(html).toContain('autoComplete="current-password"');
    expect(html).toContain("Sign in with email");
  });

  it.each([
    ["production", "http://127.0.0.1:55321"],
    ["development", "https://project.supabase.co"],
    ["development", "http://localhost.evil.example:55321"],
    ["development", "not a URL"],
    ["development", ""],
  ])("hides password login in %s with %s", async (mode, url) => {
    vi.stubEnv("NODE_ENV", mode);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", url);
    const html = await renderHome();
    expect(html).toContain("Sign in with Google");
    expect(html).not.toContain('type="password"');
    expect(html.match(/Sign in with Google/g)).toHaveLength(2);
    expect(html).not.toContain("Local sign-in");
  });

  it("displays a generic callback error rather than provider details", async () => {
    const html = await renderHome("callback");
    expect(html).toContain("Sign-in could not be completed. Please try again.");
  });
});

describe("privacy page", () => {
  beforeEach(() => usePathname.mockReturnValue("/privacy"));

  it("renders the policy and contact with Home and More navigation for guests", async () => {
    auth.getClaims.mockResolvedValueOnce({ data: null, error: null });
    const html = await renderPage(withAppLayout(createElement(PrivacyPage)));
    expect(privacyMetadata.title).toBe("Privacy Policy | Poimio");
    expect(html).toContain("Privacy Policy");
    expect(html).toContain("Joni Mertoniemi");
    expect(html).toContain('href="mailto:privacy@poimio.cc"');
    expect(html).toContain("You can delete your account at any time");
    expect(html).toContain('href="/preferences/account"');
    expect(html).toContain("Supabase currently documents hosted log retention");
    expect(html).toContain("one day on Free, seven days on Pro");
    expect(html).toContain("https://myaccount.google.com/connections");
    expect(html).toContain("download a copy of the data stored for your account");
    expect(html).toContain("poimio_onboarding_dismissed");
    expect(html).toContain(
      "a session cookie that only remembers that the topic picker was dismissed in this browser session",
    );
    expect(html).toContain("OpenAI");
    expect(html).toContain("Supabase");
    expect(html).toContain("Vercel");
    expect(html).toContain('href="/"');
    expect(html).toContain(">Home</a>");
    expect(html).toContain(">More</button>");
    expect(html).not.toContain(">Liked</a>");
    expect(html).not.toContain('aria-label="User menu"');
    expect(html).not.toContain("Back to Poimio");
    expect(auth.getClaims).toHaveBeenCalledExactlyOnceWith();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("renders the app header with a verified session", async () => {
    const html = await renderPage(withAppLayout(createElement(PrivacyPage)));
    expect(html).toContain(">More</button>");
    expect(html).toContain('aria-label="User menu"');
    expect(html).not.toContain("Back to Poimio");
  });
});

describe("local password sign-in action", () => {
  function credentials() {
    const formData = new FormData();
    formData.set("email", " user-a@example.com ");
    formData.set("password", " local-password ");
    return formData;
  }

  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:55321");
  });

  it.each(["localhost", "127.0.0.1", "[::1]"])(
    "signs in against %s, verifies claims, then redirects home",
    async (hostname) => {
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", `http://${hostname}:55321`);
      await expect(signInWithPassword(null, credentials())).rejects.toThrow("REDIRECT:/");
      expect(auth.signInWithPassword).toHaveBeenCalledExactlyOnceWith({
        email: "user-a@example.com",
        password: " local-password ",
      });
      expect(auth.getClaims).toHaveBeenCalledExactlyOnceWith();
      expect(auth.signInWithPassword).toHaveBeenCalledBefore(auth.getClaims);
    },
  );

  it.each([
    ["production", "http://127.0.0.1:55321"],
    ["test", "http://127.0.0.1:55321"],
    ["development", "https://project.supabase.co"],
    ["development", "http://localhost.evil.example:55321"],
    ["development", "http://localhost@evil.example:55321"],
    ["development", "ftp://localhost:55321"],
    ["development", "not a URL"],
    ["development", ""],
  ])("rejects %s with %s before creating a client", async (mode, url) => {
    vi.stubEnv("NODE_ENV", mode);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", url);
    expect(await signInWithPassword(null, credentials())).toBe("Password sign-in is unavailable.");
    expect(createClient).not.toHaveBeenCalled();
  });

  it.each([
    ["email", ""],
    ["email", "invalid"],
    ["email", `${"a".repeat(255)}@example.com`],
    ["password", ""],
    ["password", "a".repeat(4097)],
    ["email", new File(["email"], "email.txt")],
    ["password", new File(["password"], "password.txt")],
  ])("rejects invalid %s without contacting auth", async (field, value) => {
    const formData = credentials();
    formData.set(field, value);
    expect(await signInWithPassword(null, formData)).toBe(
      "Enter a valid email address and password.",
    );
    expect(createClient).not.toHaveBeenCalled();
  });

  it("rejects missing credentials", async () => {
    expect(await signInWithPassword(null, new FormData())).toBe(
      "Enter a valid email address and password.",
    );
    expect(createClient).not.toHaveBeenCalled();
  });

  it("does not expose provider errors or verify a failed sign-in", async () => {
    auth.signInWithPassword.mockResolvedValueOnce({
      error: new Error("Private provider details"),
    });
    expect(await signInWithPassword(null, credentials())).toBe(
      "Sign-in failed. Check your email and password and try again.",
    );
    expect(auth.getClaims).not.toHaveBeenCalled();
  });

  it("handles auth connection failures without exposing details", async () => {
    auth.signInWithPassword.mockRejectedValueOnce(new Error("Private details"));
    expect(await signInWithPassword(null, credentials())).toBe(
      "Sign-in failed. Check your email and password and try again.",
    );
  });

  it.each([
    { data: null, error: null },
    { data: { claims: {} }, error: null },
    { ...verifiedClaims, error: new Error("Invalid signature") },
  ])("clears the session when claims cannot be verified", async (result) => {
    auth.getClaims.mockResolvedValueOnce(result);
    expect(await signInWithPassword(null, credentials())).toBe(
      "Sign-in failed. Check your email and password and try again.",
    );
    expect(auth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
  });
});

describe("anonymous sign-in action", () => {
  it("verifies claims before redirecting", async () => {
    await expect(signInAnonymously(null)).rejects.toThrow("REDIRECT:/");
    expect(auth.signInAnonymously).toHaveBeenCalledExactlyOnceWith();
    expect(auth.getClaims).toHaveBeenCalledExactlyOnceWith();
    expect(auth.signInAnonymously).toHaveBeenCalledBefore(auth.getClaims);
  });

  it("returns a generic error when sign-in fails", async () => {
    auth.signInAnonymously.mockResolvedValueOnce({ error: new Error("Private details") });
    expect(await signInAnonymously(null)).toBe("Trial sign-in is unavailable. Please try again.");
    expect(auth.getClaims).not.toHaveBeenCalled();
  });

  it.each([
    { data: null, error: null },
    { data: { claims: {} }, error: null },
    { ...verifiedClaims, error: new Error("Invalid signature") },
  ])("clears an unverified session", async (result) => {
    auth.getClaims.mockResolvedValueOnce(result);
    expect(await signInAnonymously(null)).toBe("Trial sign-in is unavailable. Please try again.");
    expect(auth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
  });

  it("clears the session if claims verification throws", async () => {
    auth.getClaims.mockRejectedValueOnce(new Error("Private details"));
    expect(await signInAnonymously(null)).toBe("Trial sign-in is unavailable. Please try again.");
    expect(auth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
  });
});

describe("sign-out action", () => {
  it("verifies identity, signs out the current session, then redirects home", async () => {
    await expect(signOut()).rejects.toThrow("REDIRECT:/");
    expect(auth.getClaims).toHaveBeenCalledExactlyOnceWith();
    expect(auth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
    expect(auth.getClaims).toHaveBeenCalledBefore(auth.signOut);
  });

  it.each([
    { data: null, error: null },
    { data: { claims: {} }, error: null },
    { ...verifiedClaims, error: new Error("Invalid signature") },
  ])("does not mutate auth when identity verification fails", async (result) => {
    auth.getClaims.mockResolvedValueOnce(result);
    await expect(signOut()).rejects.toThrow("REDIRECT:/");
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it("returns to the signed-in page with a generic error if sign-out fails", async () => {
    auth.signOut.mockResolvedValueOnce({ error: new Error("Provider error") });
    await expect(signOut()).rejects.toThrow("REDIRECT:/?error=sign-out");
  });
});

describe("OAuth callback", () => {
  it("maps an existing identity from the OAuth redirect to link-exists", async () => {
    const response = await GET(
      new Request(
        "http://localhost:3001/auth/callback?error=server_error&error_code=identity_already_exists&error_description=private",
      ),
    );
    expect(response.headers.get("location")).toBe(
      "http://localhost:3001/preferences/account?error=link-exists",
    );
    expect(createClient).not.toHaveBeenCalled();
  });

  it("maps an existing identity during code exchange to link-exists", async () => {
    auth.exchangeCodeForSession.mockResolvedValueOnce({
      error: { code: "identity_already_exists" },
    });
    const response = await GET(new Request("http://localhost:3001/auth/callback?code=code"));
    expect(response.headers.get("location")).toBe(
      "http://localhost:3001/preferences/account?error=link-exists",
    );
  });

  it("returns other connection failures to the account page for a verified trial", async () => {
    auth.getClaims.mockResolvedValue({
      data: { claims: { sub: "user-a", is_anonymous: true } },
      error: null,
    });
    const response = await GET(
      new Request("http://localhost:3001/auth/callback?error=access_denied"),
    );
    expect(response.headers.get("location")).toBe(
      "http://localhost:3001/preferences/account?error=link-failed",
    );
  });
  it("exchanges the code and independently verifies claims before returning home", async () => {
    const response = await GET(new Request("http://localhost:3001/auth/callback?code=valid-code"));
    expect(auth.exchangeCodeForSession).toHaveBeenCalledExactlyOnceWith("valid-code");
    expect(auth.getClaims).toHaveBeenCalledExactlyOnceWith();
    expect(auth.exchangeCodeForSession).toHaveBeenCalledBefore(auth.getClaims);
    expect(response.headers.get("location")).toBe("http://localhost:3001/");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it.each(["", "?error=access_denied&error_description=private", "?code=code&error=access_denied"])(
    "rejects missing codes and OAuth errors: %s",
    async (query) => {
      const response = await GET(new Request(`http://localhost:3001/auth/callback${query}`));
      expect(response.headers.get("location")).toBe("http://localhost:3001/?error=callback");
      expect(auth.getClaims).toHaveBeenCalledExactlyOnceWith();
    },
  );

  it("rejects an invalid or expired exchange without trusting claims", async () => {
    auth.exchangeCodeForSession.mockResolvedValueOnce({
      error: new Error("Expired code"),
    });
    const response = await GET(new Request("http://localhost:3001/auth/callback?code=expired"));
    expect(response.headers.get("location")).toBe("http://localhost:3001/?error=callback");
    expect(auth.getClaims).toHaveBeenCalledExactlyOnceWith();
  });

  it.each([
    { data: null, error: null },
    { data: { claims: {} }, error: null },
    { ...verifiedClaims, error: new Error("Invalid signature") },
  ])("rejects the callback if the exchanged identity cannot be verified", async (result) => {
    auth.getClaims.mockResolvedValueOnce(result);
    const response = await GET(new Request("http://localhost:3001/auth/callback?code=code"));
    expect(response.headers.get("location")).toBe("http://localhost:3001/?error=callback");
  });

  it.each(["https://evil.example/", "//evil.example/", "/\\evil.example/", "/another-page"])(
    "ignores next redirect target %s and forwarded hosts",
    async (next) => {
      const url = new URL("http://localhost:3001/auth/callback?code=code");
      url.searchParams.set("next", next);
      const response = await GET(
        new Request(url, { headers: { "x-forwarded-host": "evil.example" } }),
      );
      expect(response.headers.get("location")).toBe("http://localhost:3001/");
    },
  );
});

describe("legacy login route", () => {
  it.each([
    [{}, "/"],
    [{ error: "callback" }, "/?error=callback"],
    [{ error: "provider-secret" }, "/"],
    [{ error: ["callback", "private"] }, "/"],
  ])("redirects old links without forwarding arbitrary errors", async (params, destination) => {
    await expect(Login({ searchParams: Promise.resolve(params) })).rejects.toThrow(
      `REDIRECT:${destination}`,
    );
  });
});
