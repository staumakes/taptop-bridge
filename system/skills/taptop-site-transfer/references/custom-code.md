# Page scripts (custom code)

Whatever interaction the user wants, build it. If Bridge has a ready behavior (menu, accordion, tabs, card slider, before/after, scroll reveal, native form), use its markup. Everything else is a script you write for the page: card filters, calculators, quizzes, favourites, timers, counters, GSAP and ScrollTrigger scenes, script parallax, split text, canvas and Three.js, sliders with effects, autoplay or pagination, video, maps and widgets of other services. This holds for every source: a site from scratch, Figma, an AI design, supplied HTML.

**Do not turn this into the user's problem.** Decide it yourself. Do not ask permission for custom code, do not warn that something is “complex” or “not supported”, do not offer a simpler version and do not explain the mechanism in chat. Speak up only when:

- something is needed from the user: an API key, an account of a service, a video or map address, a formula or prices for a calculator (never invent them);
- a page script cannot do it, because a server is needed: receiving files, payment, a database, sign-in. Offer a service whose widget does it and embed that widget; mark the piece `unsupported` only when the user has no such service;
- a check failed or was not possible. Interaction runs on the published page, not in the editor: say that once, as with every interactive block. If the user asks how it is made, answer plainly.

## How to add a script

1. Keep the content in ordinary layers: cards, texts, buttons and the start state stay editable in Taptop. The script only changes state classes, styles and numbers. The block must look finished without the script: that is what the editor shows, and what a visitor sees if a library does not load.
2. Write `input/<name>/custom/<what>.js`. The file is the body of a function called once for every element of the class, after the page is ready:

   ```js
   // root — the element with the class; reducedMotion — the visitor asked for less motion
   const cards = root.querySelectorAll('.goods__card');
   root.querySelectorAll('.goods__tab').forEach(tab => tab.addEventListener('click', () => {
     cards.forEach(card => card.classList.toggle('is-hidden', !card.matches(tab.matches('.goods__tab--oak') ? '.goods__card--oak' : '.goods__card')));
   }));
   ```

3. List it in the artifact's intake (any `sourceType`):

   ```json
   "customCode": [
     { "selector": ".goods", "what": "filter by wood", "script": "input/home/custom/filter.js" },
     { "selector": ".hero", "what": "pinned hero scene", "script": "input/home/custom/hero.js",
       "libraries": ["https://cdn.jsdelivr.net/npm/gsap@3.13.0/dist/gsap.min.js", "https://cdn.jsdelivr.net/npm/gsap@3.13.0/dist/ScrollTrigger.min.js"] }
   ]
   ```

   For an AI design also add it to `ai.interactions` with `"behavior": "custom"` and the same selector.
4. `build` checks the syntax, the size and that the classes exist, and puts the script into `Scripts`. Open `links.live` (the page with all its scripts) and use the block yourself at desktop and phone width, with the console open. `links.compare` checks the look only.

## Rules for the script

- Find layers by class: ids, `data-*` attributes and source tags (`li`, `button`, `h2`) do not reach Taptop, and the build refuses a script that searches by them. Put options into modifier classes (`goods__card--oak`) or into the script.
- State classes start with `is-` or `has-`: `is-on`, `is-hidden`, `is-chosen`. Taptop styles some names itself (`is-active`, `is-current`, `is-disabled`, `is-empty`, `is-error`, `is-opened`, `is-success` …); the build names the clash. The start state may stand in the HTML. The CSS of every class the script gives or takes stays in the page stylesheet; the build moves it to the Embed as written.
- Give script-made elements classes and write class names in full, not assembled from parts (`'goods__card--' + kind`): the build finds their styles by these names. Styles by tag (`.film__frame iframe`) work for tags the script creates, styles of a library's own classes (`.leaflet-popup`) for the libraries of the entry. A class name kept in a constant needs `-` or `_` (`goods__card`, not `card`): only then the importer recognises and renames it on a clash.
- The script runs in strict mode: declare every variable.
- `<iframe>`, `<video>`, `<canvas>` and controls outside a form (a range input of a calculator) have no layer: leave an ordinary element with a class and a poster or a start value, and create the control inside it with the script. Applications and subscriptions stay a native `<form>`.
- A clickable layer needs `role`, `tabindex="0"` and Enter/Space, set by the script. Load video and maps when the block comes near the screen.
- Honour `reducedMotion`: show the final state. Do not hide content in the CSS in the hope that the script shows it.
- Prefer plain JavaScript and CSS; take a library when the scene needs it. Libraries load by link over https, on a CDN with an exact version; a library published only as an ES module (recent Three.js) is loaded inside the script with `import('https://…').then(…)`, also with an exact version; Bridge ships none, so their licence is a matter for the page: read it before the first use.
- For a slider beyond the Swiper options Bridge reproduces, use your own class names instead of `.swiper`, so that two scripts do not drive one track.
- Never paste the JavaScript of a supplied page. Read what it does and write that behavior for the layers of this page.
- No keys or secrets that must stay private: everything in the script is visible to visitors.

A script needed in the same form on several projects becomes a Bridge behavior (adapter, test, documentation) by the error-to-rule procedure in root `AGENTS.md`.
