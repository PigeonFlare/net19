# net19

A Chrome extension that shows popular websites as they looked in **2019**.

[Github download](https://github.com/PigeonFlare/net19/archive/refs/heads/main.zip) · [Chrome download](https://chromewebstore.google.com/detail/net19/aomcmjccojigoiehgcomlpbiabllpeif) · [Privacy](PRIVACY.md) · [Architecture](docs/ARCHITECTURE.md) · [Validation](docs/VALIDATION.md)

## Install
1. Clone the folder with `git clone https://github.com/PigeonFlare/net19.git`, or click **Code** then **Download ZIP** on GitHub and extract it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the `net19` folder.

## Update
1. Run `git pull` in the `net19` folder if you cloned the extension, or replace the folder's contents if you downloaded the ZIP file.
2. Click **Reload** on the net19 card in `chrome://extensions`. Check the version on the card.

## Features

- The popup follows Chrome’s language. It supports English, Spanish, Brazilian Portuguese, Japanese, German, French, Russian, Korean and Simplified Chinese. Other languages fall back to English.

- net19 includes [170 site themes](src/themes.ts), including regional domains. Sites outside that list keep their usual appearance.
- Your device sets light or dark mode. Photos and videos keep their original colors. On narrow screens, sites keep their mobile layouts.
- Themes hide newer features such as AI summaries and short-video shelves. Wikipedia opens in its legacy skin. Reddit uses its own Classic and Card views.
- The popup lets you turn net19 off for the current site or everywhere. The current tab reloads after a change.
- If a redesign breaks a layout, net19 can drop the layout rules, restore hidden content or temporarily leave the affected section unstyled. [How recovery works](docs/ARCHITECTURE.md)
- Themes run locally. Some load site assets or request data from Reddit. [Privacy policy](PRIVACY.md)

See [validation](docs/VALIDATION.md) for test coverage and [site status](docs/STATUS.md) for the limits of the latest live checks.

## Complementary projects to try out

[Old Twitter Layout](https://github.com/dimdenGD/OldTwitter) by dimden

[YouTube Redux](https://github.com/omnidevZero/YouTubeRedux) by omnidevZero

## Problems

- **Something looks broken?** [Report a broken site](https://github.com/PigeonFlare/net19/issues/new?template=broken-site.yml)
- **Want a site themed?** [Request a site](https://github.com/PigeonFlare/net19/issues/new?template=site-request.yml). Add a thumbs up to [existing requests](https://github.com/PigeonFlare/net19/issues?q=is%3Aissue+is%3Aopen+label%3A%22site+request%22+sort%3Areactions-%2B1-desc) to boost them instead of opening duplicates. Remember that major websites might lack a tailored theme if they had a similar design in 2019, so screenshots from 2019 are much appreciated.

## Limits

Extension functionality could be lacking in the case of:
- Niche websites, features, and bugs
- Major design updates
- Newly popular websites

Since this extension is open-source and well-organized, it should be trivial to mitigate these problems if they become too serious.

## Development

```sh
npm ci           # install needed tools once
npm run check    # build and run all tests
```

Site designs live in `themes/`, and the main background functionality lives in `src/`. `npm run build` writes everything generated into `dist/`. Don't edit `dist/` by hand; it's committed so the folder loads in Chrome without building. See [Architecture](docs/ARCHITECTURE.md) for how the parts fit together and [Contributing](docs/CONTRIBUTING.md) for how themes are made and checked.
