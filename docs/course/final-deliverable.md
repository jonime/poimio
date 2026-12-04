# AI Project - Final Version

## What were the final results of project?

Poimio is a deployed, bilingual content-discovery app at poimio.cc. It collects RSS, Atom, and YouTube content and recommends Finnish and English articles and videos based on feedback. It also offers onboarding, natural-language preferences, source controls, story grouping, and related-item discovery.

In held-out evaluation, the production ranking outperformed nearest-liked and simple baselines. Average-vector scored slightly higher overall, but covered fewer personas. The evaluation used AI-generated relevance labels rather than real-user judgments, and confidence in the Finnish labels was weaker.

## How many hours each member put to the project and their roles?

One member (solo project): project lead, developer, evaluator, and documenter. Estimated effort: about 135 hours, based on the course plan. Hours were not tracked; Git shows 345 commits over 26 active dates, but timestamps do not measure effort.

## What did you learn from the project?

Multilingual embeddings can encode language bias as well as topic similarity; language-centering improved cross-language recommendations. Early experiments do not guarantee the same ranking works for users with multiple interests, so time-based splits, frozen parameters, baselines, and held-out testing matter. AI-generated labels are useful for scale but need manual checks, especially across languages. Small quality gates also helped identify features to simplify or cut.

## What would you do differently?

I would recruit test users and collect real feedback earlier, reserve more time for evaluation and Finnish-language label review, and track working hours from the start. I would also validate feature value with small experiments before investing in implementation; the interest-summary experiment, for example, did not meet its quality target and was removed.

