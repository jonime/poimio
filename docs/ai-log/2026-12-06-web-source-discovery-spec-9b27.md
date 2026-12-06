# Web-search source discovery spec (038)

- Date: 2026-12-06
- Task: Web-search source discovery spec (038), replacing the deferred stage (b) of spec 027
- Tool: GitHub Copilot chat (VS Code)
- Model: Claude Opus 5.5 (confirmed by the user)
- AI work: Assessed what remained of the deferred stage (b): spec 001 task 15 is done, spec 036's `discoverManualSource` already resolves websites to feeds through the safe transport, and the candidate and run tables already accept `web_search`. Found that `decide_source_candidate` returns `unsupported` for web candidates and that catalog scoring is private to `scanInactiveCatalog`. Drafted spec 038: a `source_discovery` usage kind (5 per 24 hours), a shared `evaluateDiscoveryFeeds` step extracted from the catalog scan, one `gpt-6-luna` web-search call with a strict parser, site-to-feed resolution through `discoverManualSource`, scoring like catalog candidates, approval like manual candidates, an admin page section, privacy text, and a live smoke check before the UI. Estimated about 5 h instead of the original 8–9 h.
- Human: Chose a new spec over reopening 027, scoring for web candidates, and building it after the interest map; declined an independent review; confirmed the model. Spec remains Draft; documentation only.
