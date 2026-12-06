# Final Video Script

Draft narration for [plan.md](plan.md). Timings are rough scene allocations, not measured speech durations. Generate and review the narration, pace the app actions, and update the timings after a rehearsal. The app footage is captured automatically from a prepared local demo using a fixed selection of real articles and videos; the evaluation uses a separate frozen dataset.

## 0:00–0:20 — Intro

On screen: short title, then the feed.

> Finding interesting things to read and watch across different sources takes time. Poimio brings Finnish and English articles and videos into one feed and learns what interests you. For this demonstration, I've prepared an account and selected real content so the examples are repeatable.

## 0:20–0:55 — Getting started

On screen: select topics and show the feed; pause on a description marked as AI-generated.

> A new user can pick a few topics to get started. The feed brings together stories and videos from different sources. When a publisher doesn't provide a usable description, Poimio can generate one with AI and marks it clearly. Each item links to the original source.

## 0:55–2:00 — Learning interests

On screen: like a relevant story, refresh, and pause on a recommendation explanation. Show a verified cross-language match, then Not interested and Seen.

> When I like a story, Poimio uses that feedback to find related content. Here, it recommends a Finnish article because it's related to an English story I liked. I can also say I'm not interested in a topic. If I've simply seen something already, I can mark it Seen without teaching Poimio that I dislike the subject.

## 2:00–2:45 — Tune feed

On screen: show a prepared request and its editable more/less preferences. Return to a relevant feed result if verified in the demo.

> I can also describe what I want in everyday language. This prepared request asks for more electric cars and less motorsport. A language model helps turn it into preferences I can review and edit. Those preferences then help shape the feed.

## 2:45–3:25 — Discover more

On screen: open a verified More like this result, ideally across languages. Show a same-story group if the prepared content supports it.

> If a story catches my eye, More like this finds related articles and videos, including in the other language. When multiple publishers cover the same story, Poimio can also group their coverage together.

## 3:25–3:45 — Other features

On screen: briefly show source controls and one or two of History, guest preview, or dark mode.

> I can choose which sources appear, and find items I've opened or marked Seen in History. There is also a preview for visitors who haven't signed in.

Adjust the last sentence to match the shots actually included.

## 3:45–4:20 — How AI helps

On screen: a simple feeds → meaning → personalized feed graphic.

> Poimio collects content from feeds and uses AI embeddings—representations of meaning—to compare stories with the topics and content a user likes. This helps it find related content even when the words or languages differ. A language model also helps with written preferences and missing descriptions.

## 4:20–5:10 — Evaluation

On screen: a simple chart showing the production approach and one comparison, with the relevance and interest-coverage trade-off labeled. Use the held-out results in design §4.5.

> I compared several recommendation approaches on a separate held-out dataset. The approach used in Poimio balanced relevance with coverage of different interests. Another approach scored a little higher for relevance, but covered fewer interests. An AI model provided the relevance labels, so these results help compare approaches; they don't tell us how satisfied real users would be.

## 5:10–5:40 — Lesson and close

On screen: a simple Finnish/English topic visual, then the app URL.

> One lesson was that the system could sometimes group content by language instead of topic. I adjusted how it compares content to improve cross-language matching. Testing with real users is an important next step. Poimio is available at poimio dot C C.
