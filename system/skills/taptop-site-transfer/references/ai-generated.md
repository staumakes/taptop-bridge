# AI-generated design

Only after the user approves a brief and a visual direction. Record both in the intake (`sourceType: ai-generated`, `ai.brief`, `ai.visualDirection`, `ai.approved: true`); `npm run toolkit -- intake` fails with `MISSING_APPROVED_DIRECTION` otherwise.

When creating the design from scratch, first follow [site creation](../../taptop-site-create/SKILL.md). A proposal chosen by the agent while the user is away is not user approval; do not set `ai.approved: true` for it.

- Record the brief, the approved direction and every value you propose in `design-system/sources.md` (marked AI-proposed, with the date of approval). Write the kit with [kit data](kit-data.md).
- The approved direction is the source of evidence. Values you introduce (colors, type scale, spacing) are proposals until the user approves them; record them as AI-proposed, not as extracted.
- Build the UI kit first in the canonical scaffold, then pages that use its exact classes.
- Start every stylesheet you write for a section with `* { box-sizing: border-box; }` and `body { margin: 0; }`. Taptop pages already behave this way and the normalizer drops both rules (`GLOBAL_RULE_LOWERED`), so the import does not change. Without them the original renders content-box with an 8px body margin: a `width: 100%` section with side padding becomes wider than the screen, and the local comparison reports every element as shifted.
- Product illustrations (UI mock-ups inside sections) follow `design-system/illustration-style.md` when the project has one; reuse its samples in `design-system/illustrations/`. New references from the user extend that file instead of starting a parallel style.
- Text content comes from the user or from approved project material; use it verbatim and keep `ЗАГЛУШКА` marks visible. `ai.brief` may summarise the user-approved main message, block order and emotion-and-visual direction. Placeholder copy is marked as such, follows `context/voice.md` when the project has it, and is listed in the final report.
- A design-stage prototype is not import-ready by itself. Before `artifact add`, write the import version into `input/<name>/` and keep the prototype untouched. In the import version:
  - use Taptop breakpoints (991/767/479);
  - use kit role classes;
  - make images local (`REMOTE_IMAGE_SOURCE`);
  - use no `<use>`, no `url(#…)` and no pseudo-element decoration;
  - every interactive piece is a supported behavior with its generated Embed: `accordion`, `tabs`, `menu`, `compare` (before/after), Swiper markup plus `html.sliders` for card rails, and scroll reveals as a hidden class plus an `is-visible` state (`REVEAL_DECLARED`). Everything else is a page script: [custom code](custom-code.md). The markup table is in the design skill's [motion reference](../../taptop-site-design/references/motion.md).

  Never flatten a slider, a before/after or an animation into a static picture: the user expects it to work on the published page (lesson from a live import, 2026-12-02).
- The prototype lives in the project at `design/prototype/<page>.html` (copy it there if it was drawn elsewhere) and declare it in the intake as `ai.prototype`. List every interactive piece of it in `ai.interactions`: `{ "selector": ".rail", "what": "events slider", "behavior": "swiper" }`. The behavior is one of `accordion`, `tabs`, `menu`, `compare`, `swiper`, `reveal`, `form`, `custom` or `unsupported`. The build checks the list against the generated behaviors:
  - a piece with no behavior stops the build (`INTERACTION_NOT_COVERED`);
  - a piece missing from the page stops the build (`INTERACTION_UNMATCHED`);
  - a prototype or page with `<script>` and no list stops the build (`AI_INTERACTIONS_UNDECLARED`);
  - `custom` is a script you write yourself and list in `customCode` with the same selector ([custom code](custom-code.md)): filters, calculators, GSAP scenes, video, maps. No need to ask or to explain it to the user;
  - `unsupported` is only for what needs a server and no service of the user covers (`INTERACTION_UNSUPPORTED`). Tell the user about it and record it in `sources.md`.
  - a form is `form`: write it as a real `<form>` with labelled fields and one `<button type="submit">`; it becomes Taptop's native Form widget. Tell the user to choose the applications recipient in the form settings after import (`FORM_RECIPIENT_REQUIRED`).
- Responsive behavior you design is your decision, not a source fact; say so.
- This route never claims fidelity to a Figma file or website.
