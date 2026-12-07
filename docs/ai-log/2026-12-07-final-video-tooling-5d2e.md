# Final video tooling

- Date: 2026-12-07
- Task: Spec 039, final video tooling (demo content, isolated stack, rehearsal, narration, capture, graphics, assembly)
- Tool: GitHub Copilot
- Model: Claude Sonnet 5.5 (confirmed by the user)
- AI work: Built the demo pipeline: candidate finder and manifest, isolated Supabase stack with reset, UI rehearsal checks, cached OpenAI TTS narration split into per-action cues, Playwright capture with humanjs cursor, HTML graphics and evaluation chart, and ffmpeg assembly with SRT captions and a chapter transcript. Debugged the recorder (dropped frames, header jitter, cropped output) and the cue timing.
- Human: Chose the pipeline and TTS voice, approved the content selection and the humanjs dependency, reviewed narration and clips and requested pacing and sync changes, removed the interest map feature, and confirmed the model. Watching the final video with sound is still to do.
