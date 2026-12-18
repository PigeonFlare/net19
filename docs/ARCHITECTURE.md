# Architecture

net19 is a set of handmade themes and a service worker that registers them. It does nothing on any site without a theme and keeps no cache. Its only network requests go to the site being themed: its own older fonts and logos, and on Reddit its own `about.json` for a community's sidebar details and, signed in, your subscribed communities for the feed menu.

## Layout

| Path | What it is |
| --- | --- |
| `manifest.json`, `popup.html`, `ui.css`, `icons/` | the extension's static files |
| `themes/<id>.css`, `themes/<id>.js` | one handmade theme per site |
| `dist/` | everything `npm run build` generates, committed so the folder loads as is and never hand-edited: the scripts built from `src/` and `dist/themes/<id>.css`, compiled from `themes/<id>.css` with layout rules gated and structural `:has()` turned into markers, with their conditions in `dist/themes/<id>.has.js` (see below) |
| `src/themes.ts` | the list of themed sites, their domains and URL rules |
| `src/background.ts`, `src/navigation.ts`, `src/settings.ts` | the service worker: registers themes, redirects to legacy frontends, stores the two switches |
| `src/popup.ts` | the popup's two switches |
| `src/content/runtime.js` | loads before every theme: `net19.watch`/`onBody`/`frame`/`rename`/`misfit` and the language helpers |
| `src/content/palette.js`, `src/content/recolor.js`, `src/content/guard.js`, `src/content/fit.js` | the engine that runs after every theme (light/dark, post-2019 features, readability, redesign fallback) |
| `evidence/<id>.json` | each theme's 2019 sources and every feature it shows or hides, checked by `tests/` and `npm run audit:inventory` |
| `scripts/` | build and package; `styles.mjs` compiles `themes/*.css` into `dist/themes/` |
| `fonts/` | open-licence 2019 web fonts, compiled into the themes that use them as `data:` URLs so they load from nowhere; not shipped as files |
| `scripts/audit/` | live-site checks in a real browser (`page-checks.js` runs inside pages; `fit.mjs` is the weekly redesign check; see [Validation](VALIDATION.md)) |
| `tests/` | unit tests and browser tests on local fixtures |

## Themes

A theme can `extends` another: Google's apps (Maps, Calendar, Photos, Play and the rest) each add their own `themes/<id>.css` on top of `googleapps.css` and share `googleapps.js`, which marks the app as `html[data-n19-g]`.

`src/themes.ts` lists the themes. Each is two bundled files:

- `themes/<id>.css`: rules written against `--n19-*` tokens, with light values on `html` and dark values on `html[data-net19-mode="dark"]`, plus the site's own design variables re-pointed at those tokens.
- `themes/<id>.js`: sets `globalThis.net19Theme`. It says:
  - how to read the site's own light/dark mode;
  - optionally, a map from the site's current palette colors to 2019 colors;
  - optionally, `only: 'dark'` for designs that were dark-only in 2019.

`runtime.js` loads before every theme and gives it `globalThis.net19`: `onBody(run)`, `watch(run)` (run once `<body>` exists, then again after DOM changes, batched into one `requestAnimationFrame`), `frame(run)`, and the language helpers below. Theme scripts start as soon as `<body>` exists, not at `DOMContentLoaded`, and batch their work into `requestAnimationFrame`, which runs before the next paint. A page that streams in is changed piece by piece before any of it is shown, so the current design never flashes first.

The shared engine runs after it (`dist/content.js`, built from `src/content/`) in the same isolated world. When `<body>` starts (stylesheets in `<head>` are parsed and nothing has painted yet), it:

1. marks `html[data-net19-mode]`;
2. re-points every root custom property that holds a mapped color;
3. repeats when the site changes mode.

Palette maps are rescanned only on mode changes or new stylesheets, and those rescans are batched. net19's own sheet is disabled while the site's values are read, so the engine never wakes itself.

### Languages

Themes match a site's labels in English. `src/content/runtime.js` makes that work on pages in other languages:

- `theme.words` maps a site's own labels in other languages (Spanish, French, Portuguese, Italian, Japanese, Chinese, Korean, Russian, Hindi, Arabic) to the English label a rule tests, so a post-2019 feature is hidden whatever language the page is in. The lists come from `npm run audit:words`, which loads each theme's page in English and in each language, pairs the labels of what net19 hides by where they sit, and writes `artifacts/audit/words.json` (`--write` merges new pairs into the themes; `--reuse` writes from the last report without loading pages again). Review the report before writing: a site that shuffles its layout by language can pair the wrong labels.
- `net19Say(label)` gives the few labels a theme adds itself (such as Reddit's "Posted by" or its feed menu) in the page's language, or `null` for a language it doesn't know.
- Outside English, themes leave the site's own wording alone (search placeholders, taglines) instead of writing the 2019 English text over it, and skip added blocks that are only prose.
- Right-to-left pages mirror the positioned rules with `:dir(rtl)`.

### Light and dark follow the device

The device's `prefers-color-scheme` decides the mode, and `html[data-net19-mode]` is set to it, so each theme draws its own 2019 light or dark design. When the site itself shows the other mode, `recolor.js` recolors the page instead of flipping it with a filter, so pictures, video, canvases and embeds are never touched and keep their exact colors:

- Every element's background, text, border, outline, gradient and SVG fill/stroke color, and those of its `::before`, `::after` and `::placeholder`, is moved to the other side in OKLab lightness while its hue and saturation stay; a color that doesn't fit in sRGB loses saturation, never lightness. Backgrounds go dark (or light), text and icons go light (or dark), borders follow the background, and a vivid brand color keeps its tone. Colors that already suit the target, such as a dark header on a dark device, a theme's own dark tokens, or white text on a photo, are left as they are, so recoloring twice changes nothing.
- The new colors live in one constructed stylesheet of rules keyed by `data-net19-rc`, shared by every element with the same colors and adopted into open and closed shadow roots. They carry two id selectors' worth of specificity and `!important`.
- Elements are read as they appear, before they paint. Hover, focus and presses re-read the elements involved from their own colors. After stylesheets load, a full pass reads the page in time slices of about 24 ms.
- Small one-color icons in images or CSS backgrounds (black on a light site, white on a dark one) are inverted with `data-net19-glyph`, so they stay visible. Colorful logos are left alone. A theme's `flat` selector names drawn surfaces that should be inverted too, such as the canvas Google Docs draws its page on.
- `color-scheme` is set to the target, so scrollbars and native form controls match.
- A theme can leave parts exactly as the site draws them, such as bands designed around a photo, with `keep` (a selector) or `data-net19-keep` on the element, and recolor panels inside those again with `reflip`.
- `theme.rejudge()` recolors the page again after a theme changes something the colors depend on.
- While a page is still loading, `data-net19-pending` keeps its body transparent over the recolored page background until the first recolor pass has caught up (at most 1.5 s), so the site's own colors never flash before net19's.

### Guard

`guard.js` runs after every theme and palette.js. It has three parts.

**Post-2019 features.** Controls labelled as AI or assistant features that did not exist in 2019 are hidden by their label: "Create images", "Brainstorm", "Ask AI", "AI Mode", Copilot, Gemini, Grok, Rufus and similar. Placeholders such as "Search or ask a question" go back to "Search". A theme can add its own labels with a `later` regex, or protect labels with `keepLabels`.

**Readability.** After loading, a change of mode, and every hover, click, key press, animation end or scroll, visible text is checked against the background it sits on:

- The check accounts for translucent layers and gradients (taken as the average of their colors), and for any `invert()` filter a theme applies.
- Text below 3:1 contrast is given whichever of a dark or light ink reads better. The floor is 2.2:1 for large text, and 2.5:1 for white or black lettering on a strong brand color.
- Text over photos or media, including those in sibling layers, is left alone, because its background is unknown.
- Ink is removed again once the text reads correctly without it.

**Content protection.** A theme's hiding marker that lands on a block with several linked headings or articles is taken back. A theme lists the post-2019 sections it hides on purpose, with their 2019 evidence, in `intended` (a selector), and those are left hidden.

Each look is built from real 2019 screenshots of what users saw, recorded in `evidence/<id>.json`, and rebuilt by hand as rules for the live pages rather than copied. Every feature a page shows has to be backed by a 2019 source there, and the main 2019 features are marked as required.

## When a site redesigns

Sites change their markup without notice, so every theme is built to fail soft.

**Three layers.** `npm run build` compiles each `themes/<id>.css` into `dist/themes/<id>.css` in three kinds of rule:

- Geometry declarations, the ones that break a page when they land on the wrong element, are gated behind `html:not([data-n19-safe])`: `display` (except `none`), `position`, sizes, margins, padding, flex and grid, overflow, transforms, `z-index`.
- Hiding declarations (`display: none`, `visibility: hidden`), the ones that lose content when they land on the wrong element, are gated behind `html:not([data-n19-bare])`.
- Everything else always applies: colors, fonts, borders, shadows, pictures and `--n19-*` tokens.

The gates add no specificity (`:where`), keep every declaration in source order, and flatten nesting with `:is()`, so a page renders exactly as the source CSS would. With `data-n19-safe` set, the site keeps its current layout in 2019 colors and fonts, in both light and dark, with post-2019 features still removed. With `data-n19-bare` set as well, nothing is hidden either: the whole current page, in 2019 colors and fonts.

**Conditions set by script.** A `:has()` makes every DOM change under its anchor restyle part of the page, which a player, chat or feed changes many times a second. So the build also compiles each structural `:has()` (one whose argument tests only elements, attributes and position, not `:hover`, `:focus`, `:checked` and other states) into a marker: `.card:has(.thumb)` becomes `.card[data-n19-h~="0k2c9vd"]`, with the same specificity, and the condition goes to `dist/themes/<id>.has.js`, registered before `dist/content.js`. `src/content/has.js` sets and clears the markers: once when `<html>` exists, then after each DOM change, in the same `requestAnimationFrame` as `net19.watch`, so a change is reflected before the next paint. It re-checks only the changed elements, their ancestors and the subtrees added, writes only where a marker differs, puts back markers a framework wipes, and waits eight times as long as its last pass took before the next, so it never takes more than about a ninth of a core. A `:has()` on a compound with no type, class, id or attribute, one that tests a state, and one whose argument looks outside the anchor's subtree (`:is(.a .b)` inside it) stay native. `npm run audit:has` checks on the live sites that every compiled selector matches exactly the elements the original one does.

**Checking the fit.** `fit.js` runs once a page has settled (2.5 s after load, and after each in-app navigation). Within one task, it measures the page with and without the gated layers, then restores it, so nothing is painted in between. Scroll positions are restored too. It counts visible links, buttons, fields, headings, and images and video at least 32 px wide, overall and on screen. The theme no longer fits when any of these hold:

- the full theme's geometry hides or collapses more than 40% of what the safe layer shows (a theme can change this with `fitFloor`, a number or a function of the page);
- it leaves less than a quarter as much on the first screen;
- it makes the page scroll sideways: more than a quarter of the window wider than the safe layer does, or 16 px below 1100 px wide;
- it piles things up: on the first screen, the full theme leaves clearly more of those items covered by something else than the safe layer does (at least 8 more, and more than a fifth of what is on screen);
- the theme says so itself: a theme script that reshapes a page by its structure calls `net19.misfit()` when it cannot find that structure (and `net19.misfit(false)` once it can), which puts the page on the safe layer at once.

The theme's hiding rules are judged the same way: when they leave fewer than a fifth of the items the page would show without them (`hideFloor` changes this for a theme whose 2019 page really was that much smaller), a redesign has put real content under a selector meant for a post-2019 feature, and the page steps back to the bare layer. That third measurement only runs when the page has enough hidden items for it to be possible.

Pages with fewer than 12 such items are left undecided.

The check takes about 10–100 ms, depending on the size of the page.

**Attributes that go missing.** Frameworks that rewrite `<html>` when they hydrate (Yahoo does) drop `data-net19-mode` and the layer attributes with it. The engine watches for that and puts them back, so a page never falls out of dark mode or back onto a layout that didn't fit.

**Small screens.** Themes are drawn for desktop widths. On a phone-sized screen (under 760 px) or a touch-only screen under 1000 px, `fit.js` starts on the safe layer at `document_start`, before anything paints, and skips the check, so a site's mobile layout keeps working with 2019 colors, fonts and dark mode and without post-2019 features. Width here is the smaller of the window and the screen, because a phone reports a 980 px window until the page's viewport tag is read. Resizing the window, rotating a device or zooming re-decides it. Verdicts made under 1100 px are stored apart from desktop ones, so a narrow split-screen window never sends a wide window to the safe layer. The attribute is put back if a site's framework rewrites `<html>`.

**Falling back.** A page that no longer fits switches to the safe layer at once, and one whose content is being hidden to the bare layer. Its section (host plus first path segment, such as `youtube.com/watch`) is remembered in `chrome.storage.local`, so later visits start there. The background worker turns the stored sections into one small `document_start` script (`safe.js`, or `safe-narrow.js` for narrow verdicts) that sets `data-n19-safe` before anything paints, so a page that doesn't fit never shows the full theme first; `data-n19-bare` follows as soon as the stored record is read. Every visit keeps checking, and two fitting visits in a row return the section to the full theme. Nothing is stored for sections that fit, and updating net19 clears the list.

**Weekly check.** `.github/workflows/weekly-fit.yml` runs `scripts/audit/fit.mjs` against every start URL in `scripts/audit/urls.json` each Monday. When a theme stops fitting, starts hiding the page or stops applying, it opens or updates a single "Weekly site check" issue, and closes it once everything fits again. Sites that block GitHub's servers are listed separately.

**Writing selectors that last.** Prefer hooks sites keep across redesigns: ids, `role` and `aria-*`, `data-testid`, custom element names, `name` and `href` patterns, and visible labels (as `guard.js` does). Generated class names (such as Google's `.RNNXgb` or CSS-module hashes) change with every build; reach for them last, especially in rules that hide things.

## A site's own older frontend

- **Wikipedia** and other MediaWiki sites (Wiktionary, Wikivoyage, Wikimedia Commons, Miraheze, Bulbapedia) still serve their older frontends: a declarativeNetRequest rule adds a `useskin` parameter to article URLs that have no query, selecting the legacy skin (Vector, or MonoBook on Bulbapedia).
- **Reddit** stays on www.reddit.com, signed in or out, with the `shreddit` theme: the 2019 redesign's header, Classic feed view, fonts and night mode on the current app. Feeds default to Reddit's own views through its `compact` cookie, set per path: Classic on the home, Popular and All feeds, Card on communities, as in 2019. An `n19view` cookie records that net19 has set them, and a view picked in Reddit's menu is kept. Signed in, the feed menu lists your communities. Anyone who opens old.reddit.com directly gets the `reddit` theme there (a dark palette in dark mode, as old Reddit had none).

## Worker

On install, update, startup and settings changes, the worker:

- registers each active theme as a top-frame `document_start` content script: the theme's built CSS, its JS, then `dist/content.js`. It re-registers only when the set changes, because an unregister/register cycle leaves a moment in which a loading page would miss its theme.
- replaces its dynamic navigation rules.
- removes anything an earlier version registered or stored: the archive content script, profile cache, session rules and warm-up state.

Embedded frames are themed only when a theme sets `frames` (Google's app launcher, an ogs.google.com frame); account menus, players and ads are otherwise left to their own origin.

Settings are `{ enabled, disabledHosts }`. Only the popup can change them. Switching a site off pauses every host of that site (www, old., m., and its other domains).

## Permissions

| Permission | Purpose |
| --- | --- |
| Host access to the themed domains (506 domains for 170 themes) | Register the themes and navigation rules on those sites only |
| `scripting` | Register the document-start theme scripts |
| `declarativeNetRequestWithHostAccess` | The legacy-skin parameter on Wikipedia and other wikis |
| `storage` | The two switches, and the site sections currently on a theme's safe layer |

The extension-page CSP allows no connections.

## Browsers and devices

net19 needs Chrome 120 or newer, or any browser built on the same Chromium with Manifest V3 extensions: Edge, Brave, Opera, Vivaldi and Arc on Windows, macOS, Linux and ChromeOS, and Android browsers that install Chrome Web Store extensions, such as Edge, Lemur and Yandex. Chrome itself on Android and every iOS browser cannot run extensions. Where a browser opens the popup as a tab or a sheet, the popup fills the width and finds the site from the tab that opened it.

## Limits

- Themes restyle the current markup; they do not move sites back to their 2019 layout where the structure changed. Old Reddit and the wikis' legacy skins are the exceptions, because those sites still serve that structure.
- Logged-in pages that could not be inspected are best-effort.
- After a redesign, a theme can fall back to its safe layer (colors, fonts and dark mode on the site's current layout), or to the bare layer (the same with nothing hidden), until it is updated.
