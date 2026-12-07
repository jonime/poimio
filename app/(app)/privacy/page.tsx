import type { Metadata } from "next";
import { PublicInfoPage } from "@/components/public-info-page";
import { siteUrl } from "@/lib/public-home";
import { operatorName, privacyEmail } from "@/lib/public-operator";

export const ensureStatic = "shell";

export const metadata: Metadata = {
  title: "Privacy Policy | Poimio",
  description: "How Poimio handles account information and recommendation feedback.",
  alternates: { canonical: `${siteUrl}privacy` },
};

export default function PrivacyPage() {
  return (
    <PublicInfoPage
      title="Privacy Policy"
      subtitle={
        <p className="text-sm text-muted-foreground">
          Last updated: <time dateTime="2026-12-07">7 December 2026</time>
        </p>
      }
    >
      <section aria-labelledby="operator">
        <h2 id="operator">Who operates Poimio</h2>
        <p>
          Poimio is a personal course project operated by {operatorName}, the data controller. It
          recommends links to Finnish and English articles and videos based on your feedback. For
          privacy questions or requests, email <a href={`mailto:${privacyEmail}`}>{privacyEmail}</a>
          .
        </p>
      </section>

      <section aria-labelledby="information">
        <h2 id="information">Information we process</h2>
        <ul>
          <li>
            Trial accounts use an anonymous Supabase Auth account and a browser session instead of
            Google sign-in. Your feedback and other account data remain private to that account.
            Signing out or clearing the session can make the trial inaccessible unless you connect
            Google first.
          </li>
          <li>
            Account information supplied through Google sign-in, including your email address, name,
            profile image URL where supplied, and account identifiers. Supabase Auth stores
            authentication and session information. Poimio does not receive your Google password or
            request access to Gmail, Drive, or your contacts.
          </li>
          <li>
            Your feedback: items you like, mark as not interested, or mark as seen, together with
            timestamps and whether you used a button or swipe. This information is associated with
            your account.
          </li>
          <li>Feed items you open, with the time of the first open.</li>
          <li>
            A log of feedback changes, including Undo, and a log of items your feed showed you,
            including their position and reason. Both logs are kept for 30 days and deleted with
            your account.
          </li>
          <li>
            Technical information needed to deliver and secure the service, such as IP addresses,
            browser information, and request or authentication logs processed by our hosting
            providers.
          </li>
          <li>
            Information you send us when contacting us about the service or exercising your privacy
            rights.
          </li>
        </ul>
      </section>

      <section aria-labelledby="purpose">
        <h2 id="purpose">How and why we use information</h2>
        <p>
          We use account information to sign you in and keep your feedback separate from other
          users. We use feedback to personalise your feed, hide rated items, and show your liked
          items. Opened items are used as a weak signal for similar items, are not shown in the feed
          again, and are listed in History. Recommendations are automated, but do not make decisions
          with legal or similarly significant effects. Your feedback is not shared with other users.
        </p>
        <p>
          We use these logs to measure how well recommendations work. Administrators see only
          aggregates where every figure covers at least three users, never individual activity. If
          there are fewer users, an administrator sees only their own usage. Shared source and item
          records used in these aggregates are not personal data and follow their own retention.
        </p>
        <p>
          Our legal basis for account and recommendation processing is providing the service you
          request (performance of a contract). Security, troubleshooting, and handling enquiries
          rely on our legitimate interests in maintaining and protecting the service. We do not sell
          your personal information or use it for advertising.
        </p>
      </section>

      <section aria-labelledby="providers">
        <h2 id="providers">Service providers and external content</h2>
        <p>
          Google handles Google sign-in. Supabase provides authentication and database storage, and
          Vercel hosts the application. These providers process information needed to perform their
          respective services.
        </p>
        <p>
          Vercel Speed Insights measures how quickly pages load and respond. Vercel receives
          performance measurements along with the page URL, browser and device information, network
          speed, and country. See{" "}
          <a href="https://vercel.com/docs/speed-insights/privacy-policy">
            what Speed Insights collects
          </a>
          .
        </p>
        <p>
          OpenAI processes public feed titles and descriptions to create numerical representations
          used for recommendations. Tune feed requests send the request text you enter. When you
          search, Poimio sends your search text to OpenAI to find similar items, under OpenAI&apos;s
          API data policy. Poimio does not store or log your search text. An account-linked record
          of the search&apos;s kind and time counts toward the daily limit. Poimio does not send
          source names, account information, click history, or seen-item history to OpenAI.
          Recommendation comparisons run in the database.
        </p>
        <p>
          Thumbnails may load directly from external publishers or image hosts, which receive your
          IP address and browser request information. Opening an article or video takes you to
          another website, whose own privacy policy applies.
        </p>
        <p>
          Providers may process information outside your country, including outside the European
          Economic Area. Their privacy documentation describes their processing locations and
          international-transfer safeguards:{" "}
          <a href="https://policies.google.com/privacy">Google</a>,{" "}
          <a href="https://supabase.com/privacy">Supabase</a>,{" "}
          <a href="https://vercel.com/legal/privacy-policy">Vercel</a>, and{" "}
          <a href="https://openai.com/policies/privacy-policy/">OpenAI</a>.
        </p>
      </section>

      <section aria-labelledby="source-discovery">
        <h2 id="source-discovery">Source discovery</h2>
        <p>
          Administrators can search the web for new sources. Only the topics an administrator types
          are sent to OpenAI for this; no user data is included.
        </p>
        <p>
          Your likes may be used, together with other users&apos; likes, to score candidate sources
          for the shared pool. Other users&apos; likes are used only when at least three users can
          be scored; before that, only the scanning administrator&apos;s own likes are used. Only
          coarse aggregate scores are stored, and those scores are visible to administrators.
          Candidates contain no personal data and are kept until deleted. Source-discovery scores
          computed before an account is deleted may continue to reflect an administrator&apos;s
          likes in aggregate form, without a user ID.
        </p>
      </section>

      <section aria-labelledby="cookies">
        <h2 id="cookies">Cookies</h2>
        <p>
          Poimio uses necessary authentication cookies to maintain your session. Google and websites
          you visit through external links may use their own cookies under their own policies.
        </p>
        <p>
          <code>poimio_onboarding_dismissed</code>: a session cookie that only remembers that the
          topic picker was dismissed in this browser session.
        </p>
        <p>
          Your theme choice (Light, Dark, or System) is stored in your browser&apos;s local storage
          and is not sent to Poimio.
        </p>
      </section>

      <section aria-labelledby="retention">
        <h2 id="retention">Retention and deletion</h2>
        <p>
          Trial accounts and their personal data are scheduled for deletion after 30 days from
          account creation. Connect Google before then to keep the account and its data; a connected
          account is no longer a trial. Trial data is not merged into an existing Google account.
        </p>
        <p>
          You can delete your account at any time on the{" "}
          <a href="/preferences/account">Account page</a>. This immediately removes your account and
          the personal data stored for your feed: feedback, preferences, hidden sources, item opens,
          usage logs, and LLM usage records. Your existing source and feed content is not deleted.
        </p>
        <p>
          Authentication audit logs, provider logs, and backups follow their own retention. Supabase
          Auth records authentication events in hosted log storage and can also store them in its
          database. Supabase currently documents hosted log retention as one day on Free, seven days
          on Pro, 28 days on Team, and 90 days on Enterprise. See{" "}
          <a href="https://supabase.com/docs/guides/observability/logs">Supabase log retention</a>{" "}
          and{" "}
          <a href="https://supabase.com/docs/guides/auth/audit-logs">Supabase Auth audit logs</a>.
          Deletion is not a promise of immediate removal from provider logs or backups.
        </p>
        <p>
          You can still email <a href={`mailto:${privacyEmail}`}>{privacyEmail}</a> to request
          deletion or help with your account. We may need to verify your identity before acting.
        </p>
        <p>
          Deleting Poimio does not revoke the Google sign-in permission. Do that separately in{" "}
          <a href="https://myaccount.google.com/connections">Google third-party connections</a>.
        </p>
      </section>

      <section aria-labelledby="rights">
        <h2 id="rights">Your rights</h2>
        <p>
          You can download a copy of the data stored for your account on the{" "}
          <a href="/preferences/account">Account page</a>. Other personal data, including provider
          logs or information outside that export, can be requested by email. Where applicable under
          data-protection law, you may request access, correction, deletion, restriction, or a
          portable copy of your personal information, and object to processing based on legitimate
          interests. Contact <a href={`mailto:${privacyEmail}`}>{privacyEmail}</a> to exercise these
          rights. You may also lodge a complaint with your local data-protection authority. Removing
          Poimio from your Google account connections revokes Google access, but deleting Poimio
          from your Google connections does not itself delete information already stored in Poimio.
        </p>
      </section>

      <section aria-labelledby="changes">
        <h2 id="changes">Changes to this policy</h2>
        <p>
          We will update this page when our data handling changes and revise the date above.
          Material changes will be brought to users&apos; attention within the service.
        </p>
      </section>
    </PublicInfoPage>
  );
}
