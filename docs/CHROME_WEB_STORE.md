# Chrome Web Store

## Release

Run `npm run version:set -- x.y.z` with the new version. This updates the manifest, package metadata and privacy header without touching dependency versions.

```sh
npm ci
npm run check
npm audit
```

The check builds the extension, runs the tests and writes the ZIP and SHA-256 file to `artifacts/`. Packaging retains the two most recent versions. Review the [live checks](VALIDATION.md) for affected sites, including signed-in pages, before upload. A local ZIP can exist even when a later test fails.

After pushing, check the GitHub Actions run for the exact commit. Confirm that the upload step succeeded and verify the downloaded ZIP against its checksum before describing it as a GitHub build.

## Listing

The name and summary come from `manifest.json`; the store limits them to 75 and 132 characters. The listing is English-only on purpose. Every language a package declares in `_locales` gets its own description field in the dashboard, copied from the English one at the time, and those copies have to be kept clean by hand: 0.23.4 was rejected for keyword spam because nine of them still held an old description with a list of thirteen sites.

Keep site names out of lists. The store rejected 0.23.3 for keyword spam because the summary named seven sites and the description listed thirteen in a row. Name at most two or three sites in any one place, inside a normal sentence, and let the screenshots show the rest.

**Name:** net19: Old 2019 Layout for Google, YouTube, Reddit & More

**Summary:** Bring back the classic 2019 design of Google, YouTube and 170+ other popular websites. Light and dark mode, free and private.

**Description:**

net19 brings the 2019 look back to 170 sites. It hides newer features such as AI summaries and short-video shelves. Pages still show today's content.

• Follow your device's light or dark mode.
• Keep the site's own mobile layout on narrow screens.
• Turn off the theme for one site or switch off net19 everywhere.

If a redesign breaks the layout, net19 can restore the site's layout or temporarily pause styling for that section.

Themes run locally. Some load images or fonts, and Reddit menus can request community details and subscriptions from Reddit. The developer collects no browsing data. Source code and the privacy policy are on GitHub.

Recommend a website or report an issue: https://github.com/PigeonFlare/net19/issues

## Disclosures

| Field | Value |
| --- | --- |
| Homepage | https://github.com/PigeonFlare/net19 |
| Support | https://github.com/PigeonFlare/net19/issues |
| Privacy policy | https://github.com/PigeonFlare/net19/blob/main/PRIVACY.md |
| Single purpose | Restyle a fixed set of websites to look as they did in 2019 |
| Host permissions | Only the themed sites, to apply their themes |
| `scripting` | Register bundled theme files at document start |
| `declarativeNetRequestWithHostAccess` | The legacy-skin parameter on Wikipedia and other wikis |
| `storage` | Switch settings and local layout recovery records |
| Remote code | None |
| Data | No developer collection. Site, CDN and Reddit requests are described in the privacy policy. |

## Reviewer steps

1. Open youtube.com, google.com or github.com: the 2019 look applies on first load.
2. Open a Wikipedia article: the URL gains `useskin=vector`.
3. Open reddit.com: the home feed shows the 2019 Classic view (thumbnail left, title and actions to the right), and a community shows the Card view.
4. Turn the site or net19 off in the popup: the site is normal on its next load.

## Assets

- `icons/128.png`
- `docs/images/popup.png`
- `docs/images/promo-440.png` (440 × 280, optional)
