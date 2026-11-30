# AWS SAA-C03 Simulator — Starting with OpenCode

This folder contains:

- `AWS_SAA_C03_SIMULATOR_IMPLEMENTATION_SPEC.md` — full product, technical and QA specification.
- `AGENTS.md` — project-level instructions that OpenCode can discover automatically.
- `OPENCODE_START_HERE.md` — quick start and first prompt.

## On Windows

1. Create a new empty development directory, e.g. `C:\Projects\aws-saa-exam-simulator`.
2. Copy the three files into that directory (NOT just the archive itself).
3. Open PowerShell in the directory and launch your installed OpenCode application/CLI according to its installation instructions.
4. Paste the following prompt:

```text
You are implementing my AWS SAA-C03 exam simulator.
Read AGENTS.md and the complete
AWS_SAA_C03_SIMULATOR_IMPLEMENTATION_SPEC.md, including all acceptance
criteria. This is a real working application, not a mockup.

Start by creating IMPLEMENTATION_STATUS.md, outlining milestones M0 to M6,
and inspecting the project directory. Then execute milestone M0 (scaffold,
TypeScript, Tailwind, SQLite migrations, tests, Windows run instructions)
and milestone M1 (65-question, 130-minute strict exam engine, hidden 50/15
scoring flags, quotas, timer, autosave, navigation, flags, submit, and
results). Use synthetic test fixtures ONLY for exam logic testing and be
transparent that the actual validated question bank must be built separately.

Keep the architecture ready for OpenAI and Gemini model discovery, encrypted
user-provided API keys, per-role model selection, question generation,
independent checking, and approval as required by the spec. Prioritize
reliability and correctness over visual polish.

At the end, show files changed, commands/tests actually run, working UI
routes, known gaps, and suggested next implementation prompt. Do not declare
features done without proof.
```

## When M0–M1 are accepted

Continue with the milestone-specific prompts already included in section **21.2** of the full specification. Do not try to ask OpenCode to build every feature in a single reply. Regularly review implementation against the FR traceability matrix in section 22.

## API settings

You will be able to configure keys in the finished simulator under the provider settings interface. Keep real credentials out of the repository, terminal recordings and shared screenshots. The simulator does not need keys to sit an already prepared examination.

## Important status

This bundle provides **planning and agent instructions**, not completed app source code, not 500 validated questions, and not a real AWS score predictor. Those components must be implemented and tested through the milestones.
