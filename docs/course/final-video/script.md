# Final Video Script

Draft narration for [plan.md](plan.md). Each quote line is one cue, optionally named `[name]`, spoken as its own clip and triggered by the matching action in `scripts/demo-capture.mts`. Timings are rough scene allocations, not measured speech durations. Generate and review the narration, pace the app actions, and update the timings after a rehearsal. The app footage is captured automatically from a prepared local demo using a fixed selection of real articles and videos; the evaluation uses a separate frozen dataset.

## 0:00–0:20 — Intro

On screen: short title, then the feed.

> [feed] Finding interesting things to read and watch across different sources takes time. Poimio brings Finnish and English articles and videos into one feed and learns what interests you.
> [demo-account] For this demonstration, I've prepared an account and selected real content so the examples are repeatable.

## 0:20–0:55 — Getting started

On screen: select topics and show the feed; pause on a description marked as AI-generated.

> [sign-in] A new user signs in with Google and picks a few topics to get started.
> [feed] The feed brings together stories and videos from different sources.
> [ai-summary] When a publisher doesn't provide a usable description, Poimio can generate one with AI and marks it clearly.
> [source-link] Each item links to the original source.

## 0:55–2:00 — Learning interests

On screen: like a relevant story, refresh, and pause on a recommendation explanation. Show a verified cross-language match, then Not interested and Seen.

> [like] When I like a story, Poimio uses that feedback to find related content.
> [recommendation] Here, it recommends a Finnish article because it's related to an English story I liked.
> [not-interested] I can also say I'm not interested in a topic.
> [seen] If I've simply seen something already, I can mark it Seen without teaching Poimio that I dislike the subject.

## 2:00–2:45 — Tune feed

On screen: show a prepared request and its editable more/less preferences. Return to a relevant feed result if verified in the demo.

> [request] I can also describe what I want in everyday language. This prepared request asks for more electric cars and less motorsport.
> [review] A language model helps turn it into preferences I can review and edit.
> [feed] Those preferences then help shape the feed.

## 2:45–3:55 — Discover more

On screen: type the rehearsed query on Search and point out English results. Then open a verified More like this result, ideally across languages. Show a same-story group if the prepared content supports it.

> [search] I can also search in my own words. Here I search for "sähköautot", Finnish for electric cars.
> [results] The results include English articles too, because Poimio compares meaning, not just words.
> [same-story] When multiple publishers cover the same story, Poimio can also group their coverage together.
> [more-like-this] If a story catches my eye, More like this finds related articles and videos, including in the other language.

Adjust the query to the one verified in the rehearsal.

## 3:55–4:20 — Other features

On screen: the Sources page grouped into Feeds and Videos with on/off switches; one or two of History, guest preview, or dark mode.

> [sources] On the Sources page, feeds and video channels are grouped separately, and I can choose which ones appear.
> [history] I can find items I've opened or marked Seen in History.
> [guest] There is also a preview for visitors who haven't signed in.

Adjust the last sentence to match the shots actually included.

## 4:20–5:20 — Adding sources (admin)

On screen: the add-source dialog on Sources with a real feed URL, the prefilled name and language, and approval. Then Source discovery with prepared topics under Search the web, the web-search candidates with their scores and recent titles, and one approval.

> [admin] The demo account is also an admin, which lets me add shared sources.
> [find-feed] I can paste a website or a YouTube channel, and Poimio finds its feed, checks that it works, and suggests a name and language before I approve it.
> [discovery] To discover new sources, I can give a few topics to a language model that searches the web. I ran this search beforehand.
> [candidates] Poimio then finds each suggested site's feed and scores how well it fits the existing content. I still decide what gets added.

## 5:20–6:10 — How AI helps

On screen: a simple feeds → meaning → personalized feed graphic.

> [embeddings] Behind all of this, Poimio uses AI embeddings, which are representations of meaning, to compare new stories with what a user likes. This helps it find related content even when the words or languages differ.
> [llm] A language model also helps with written preferences, missing descriptions, and finding new sources.

## 6:10–7:00 — Evaluation

On screen: a simple chart showing the production approach and one comparison, with the relevance and interest-coverage trade-off labeled. Use the held-out results in design §4.5.

> [setup] I compared several recommendation approaches on a separate held-out dataset.
> [tradeoff] The approach used in Poimio balanced relevance with coverage of different interests. Another approach scored a little higher for relevance, but covered fewer interests.
> [caveat] An AI model provided the relevance labels, so these results help compare approaches; they don't tell us how satisfied real users would be.

## 7:00–7:30 — Lesson and close

On screen: a simple Finnish/English topic visual, then the app URL.

> [lesson] One lesson was that the system could sometimes group content by language instead of topic. I adjusted how it compares content to improve cross-language matching.
> [next] Testing with real users is an important next step.
> [url] Poimio is available at poimio dot C C.
