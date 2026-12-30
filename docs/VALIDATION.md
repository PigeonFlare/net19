# Validation

## Automated (`npm run check`)

Typecheck, unit tests, production build, packaging, then Chromium tests that load the built extension against local fixtures (any outside request fails the test).

Unit tests cover the settings shape, host permissions matching the themed domains, per-site pause, the wiki legacy-skin URL rules, every `evidence/<id>.json` (each 2019 feature cites a source, each post-2019 one says what the theme does with it), and the stylesheet contract: no generated text, no script-computed layout, no `html, body` backgrounds, dark tokens wherever light ones exist, and themes never switching a site's own mode.

Browser tests check that:

- themed sites get their theme and other sites get nothing;
- Wikipedia gets `useskin=vector`;
- Reddit stays on reddit.com signed in or out, with no account check;
- a light site on a dark device is recolored, and pictures keep their exact pixel colors in both directions;
- repository tabs stay below the title and actions at 1000, 1183 and 1280 pixels, including after the action row grows,
- YouTube labels the subscriber count, keeps the public precision and links to the stream archive,
- the popup switches remove themes and rules as expected.

## Header regressions

Run `npm run audit:headers` to repeat the repository and channel tests on GitHub and YouTube in both color schemes. The weekly workflow runs them separately from the fit scan. It saves screenshots for review. A blocked page, a missing control or a stream link that fails to load videos fails the check.

When fixing a visual bug, add the page type to `scripts/audit/pages.json`, reproduce the failure in a browser fixture at the reported width and check the control or text after the layout changes. Compare the real signed-in and signed-out pages. A fit result alone only describes how much content survived.

## Live audits

Run these for every theme you change, in both `SCHEME=light` and `SCHEME=dark`:

| Command | What it does |
| --- | --- |
| `npm run audit -- <id>` | Hovers header, sidebar and the first result titles, opens a menu, focuses and types into search; runs the page checks in every state, flags faint text, post-2019 labels and a search field that grows, moves, dims the page or cuts off its suggestions, and reports `TITLE CLICK` when a result title doesn't open |
| `npm run audit:diff -- <id>` | Runs the page checks with and without net19 and reports only what net19 introduced, including `contentlost` |
| `npm run audit:inventory -- <id>` | Lists every visible section, heading, control, tab, field and badge against `evidence/<id>.json`; must end with 0 unverified, 0 post-2019 still shown and 0 missing required 2019 features |
| `npm run audit:fit -- <id>` | Checks that the full theme still fits the live page (the weekly redesign check runs this for every site) |
| `npm run audit:nav -- <id>` | Follows header, menu, launcher and footer links; reports unstyled destinations |
| `npm run audit:rhythm -- <id>` | Pixel-based spacing and readability check (faint text, mismatched color patches, items padded unevenly); writes a crop gallery to review |
`scripts/audit/page-checks.js` runs inside the page and reports `covered`, `offcenter`, `textoffcenter`, `overlap`, `lowcontrast` (contrast measured as actually shown), `dim`, `collide`, `cropped`, `effects`, `clipline`, `rowwrap`, `rowalign`, `spill`, `iconovertext` and `gap`; [Contributing](CONTRIBUTING.md) says what each one means. Also use it on signed-in pages.

For the inventory, `URLS` maps page names to URLs. For example, use `timeline` for Twitter's signed-in home feed. A signed-out browser cannot verify that feed.

## Diagnostics

| Command | What it does |
| --- | --- |
| `npm run audit:churn -- <id>` | Times a small change in the middle of the page (a child added, an attribute, an inline style, a class) with and without net19 and lists sites where net19 adds more than 2 ms of style recalculation per change |
| `npm run audit:has -- <id>` | Loads each page with net19, and once settled and again after scrolling one screen, checks that every selector whose `:has()` the build compiled into a marker matches exactly the elements the original selector does; lists any difference with its selector |
| `npm run audit:words` | Pairs each theme's labels across languages for `theme.words` |

## Site reports

`npm run audit:gate -- <id>` compares signed-out pages at 1200 × 720 with and without net19. It checks both color schemes, scrolls through each page and tries controls in light mode by default. Use `MENU_SCHEMES=light,dark` for both. Review findings in `test-results/gate/`. The command exits with 1 for findings or incomplete automated checks and 2 for a site run error. The 2019 reference check always needs a human comparison.

`npm run audit:gate -- --status` summarizes results for the current manifest version. A pass requires completed comparisons. Control checks need at least one working baseline and a matching interaction with net19. Failed or skipped clicks cannot pass. Findings from a completed scheme survive an error in the other scheme.

A fit check answers a narrower question. It measures whether the full layout can stay active on one page. It cannot establish historical accuracy, signed-in coverage or whether a menu works.

## Known limits

- Sites that serve bot checks to automated browsers (Instagram, eBay, Etsy, Indeed, Booking.com, Expedia, Canva, Quora, Yelp and others) have to be checked by hand in a real Chrome.
- Expected false flags: consent banners, ad iframes, carousels, A/B home pages, line-clamped text and sites' own two-line labels.
