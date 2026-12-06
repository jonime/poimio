# Interest map spec (037)

- Date: 2026-12-06
- Task: Interest map spec (037) and roadmap update
- Tool: GitHub Copilot chat (VS Code)
- Model: Claude Opus 5.5 (confirmed by the user)
- AI work: Checked embedding access for signed-in users, the 8 approved onboarding topics, and the unused grayscale chart tokens; verified `umap-js` 1.4.0 (MIT, one dependency, seedable). Drafted spec 037: a server-only `buildInterestMap` with seeded UMAP over likes and `more` preferences, spherical k-means (k 2–5 by silhouette) in the 512-dimension space, greedy topic labels above a threshold with a typical-title fallback, a Map view on the Liked page as an SVG with an accessible group list, five chart colors, and a frozen-snapshot persona check that picks the label threshold, plus a visual check and a 1.5 s timing gate. Moved the 036 roadmap row back into its table.
- Human: Chose UMAP (approving the `umap-js` dependency), topic-based group names, and the Liked page location; accepted the recommendation to show likes and `more` preferences without dislikes; declined an independent review; confirmed the model. Spec remains Draft; documentation only.
