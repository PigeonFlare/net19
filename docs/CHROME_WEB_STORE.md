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

The store uses the name and summary from [Chrome’s message catalogs](../_locales). The popup and its errors use the same catalogs. English is the fallback. Each language also has a separate long description in the dashboard. Uploading a ZIP does not refresh those fields.

| Language | Description |
| --- | --- |
| English | [en](store/en.txt) |
| Spanish | [es](store/es.txt) |
| Portuguese (Brazil) | [pt_BR](store/pt_BR.txt) |
| Japanese | [ja](store/ja.txt) |
| German | [de](store/de.txt) |
| French | [fr](store/fr.txt) |
| Russian | [ru](store/ru.txt) |
| Korean | [ko](store/ko.txt) |
| Simplified Chinese | [zh_CN](store/zh_CN.txt) |

1. Edit the catalogs and descriptions together. Keep site names in natural sentences and avoid repeated names or lists. The store rejected 0.23.4 after nine localized fields retained an old list of thirteen sites.
2. Compare each translation with the current English text. After review, run `node scripts/store.mjs es` for Spanish, substituting the locale codes you reviewed. The build and packager check each reviewed pair. Changing the English copy requires a new review of every translation.
3. After uploading the ZIP, select every language in the dashboard. Compare the name, summary and full description with the files above. Replace stale or inherited descriptions. Save the draft, reload and read back all nine entries before submission. The local checks cannot see the dashboard.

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
