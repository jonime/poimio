import { JSDOM } from "jsdom";
import { renderToReadableStream } from "react-dom/server";
import { expect, it } from "vitest";
import PrivacyPage from "./page";

it("describes the aggregate scoring and admin fallback used by catalog discovery", async () => {
  const stream = await renderToReadableStream(PrivacyPage());
  await stream.allReady;
  const dom = new JSDOM(await new Response(stream).text());
  const text = dom.window.document.body.textContent ?? "";

  expect(text).toContain("at least three users can be scored");
  expect(text).toContain("only the scanning administrator's own likes are used");
  expect(text).toContain("Only coarse aggregate scores are stored");
  expect(text).toContain("Candidates contain no personal data");
  dom.window.close();
});

it("explains where the theme choice is stored", async () => {
  const stream = await renderToReadableStream(PrivacyPage());
  await stream.allReady;
  const dom = new JSDOM(await new Response(stream).text());
  const text = dom.window.document.body.textContent ?? "";

  expect(text).toContain(
    "Your theme choice (Light, Dark, or System) is stored in your browser's local storage and is not sent to Poimio.",
  );
  dom.window.close();
});

it("explains trial privacy, expiration, and connecting Google", async () => {
  const stream = await renderToReadableStream(PrivacyPage());
  await stream.allReady;
  const dom = new JSDOM(await new Response(stream).text());
  const text = dom.window.document.body.textContent ?? "";
  expect(text).toContain("Trial accounts use an anonymous Supabase Auth account");
  expect(text).toContain("scheduled for deletion after 30 days from account creation");
  expect(text).toContain("Connect Google before then to keep the account and its data");
  expect(text).toContain("Trial data is not merged into an existing Google account");
  dom.window.close();
});
