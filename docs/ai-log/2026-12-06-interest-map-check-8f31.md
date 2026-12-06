# Interest map calculation and check (spec 037)

- Date: 2026-12-06
- Task: Spec 037 task 1, interest map calculation and frozen-snapshot check (in progress).
- Tool: Codex
- Model: GPT-6.1 Terra (confirmed by the user).
- AI work: Added UMAP and an initial seeded map calculation, synthetic tests, and a snapshot-based persona check. Validated the copied frozen snapshot against the committed manifest and label set. None of the three thresholds passed the specified rule: each produced one qualifying single persona and failed the composite rule. Median calculation time for 200 likes and 20 preferences was approximately 523 ms over five runs. The check stopped before threshold selection and visual review, as required by the spec.
- Human: Approved implementation and confirmed the model; threshold rule and preview results await discussion and review.

- Follow-up: The user approved an amended naming rule allowing repeated topics and up to two close matches. The rule was chosen after inspecting the same cases, so the check is exploratory. The rerun selected T = 0.20 (three single personas and both composites pass); median calculation time was about 515 ms. Six previews await the human visual verdict. Lint, typecheck, and the full test suite passed; the full suite required running outside the sandbox because sandboxed Node subprocess output was empty.
- Human: Reviewed the six chosen-threshold previews and said they look good; all six passed the visual review.
- Implementation: Added the authenticated, paged map loader, the Liked page view, accessible group links, and chart colors. Browser verification used temporary local-only fixtures and removed them afterward. The map loaded without page errors or horizontal overflow in light and dark modes at desktop and 320 px. Light chart colors contrast at least 5.8:1 against the card; dark colors exceed 8:1.
- Browser screenshots: [light desktop](assets/037-map-light.png), [dark desktop](assets/037-map-dark.png), [light 320 px](assets/037-map-light-mobile.png), [dark 320 px](assets/037-map-dark-mobile.png).
- Verification: Local Supabase integration suite passed 174 tests with zero skipped. Focused action and component tests passed. The full unit suite passed outside the sandbox.
- Final check rerun: T = 0.20, median 614 ms; the six recorded visual verdicts were preserved. Final lint, typecheck, and unit tests passed.
