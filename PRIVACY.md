# net19 privacy policy

Effective December 29, 2026. Applies to net19 0.27.12.

net19 restyles 170 popular websites. The developer operates no server and collects no browsing history, account details, analytics or telemetry.

## Network requests

The extension bundles its styles and scripts. Some themes load older images or fonts from the site's own servers. These include logos from Google, Bing, Wikipedia, Twitter, Reddit, DuckDuckGo, Roblox, Mail.ru and QQ, and fonts from Reddit, Medium, DuckDuckGo and AOL.

Indiegogo and Patreon use Adobe Fonts (`use.typekit.net`). Kickstarter loads fonts from CloudFront (`d207bzo2lz83l1.cloudfront.net`). These requests expose your IP address and browser details to the font host. Redfin, Substack, FreeFunder and FundRazr use fonts bundled with net19.

To check contrast, net19 may read the average color of a same-site background image using a canvas. The result stays on your device.

Some themes use a site's own settings:

- Wikipedia, Wiktionary, Wikivoyage, Wikimedia Commons, Miraheze and Bulbapedia article links get a `useskin` parameter, which selects the site's own legacy skin.
- Signed in to Reddit, opening the feed menu asks reddit.com itself for the list of communities you subscribe to, the same list Reddit's own sidebar shows, so the menu can show them as it did in 2019.
- On a community page, net19 requests the member count and description from Reddit for the Community Details box. These details stay in the tab's session storage. The subscriptions list stays in memory on the open page.
- Reddit feeds open in Reddit's own views: Classic on the home, Popular and All feeds, and Card on communities. net19 sets Reddit's `compact` preference cookie, the same one Reddit's own View menu sets, plus an `n19view` cookie on reddit.com that records that it has done so. Choosing another view in that menu keeps your choice. Like any Reddit cookie, they stay in your browser and are sent only to Reddit.

## Access and storage

Net19 has access only to the 170 sites it themes (506 domains, listed in `src/themes.ts`). It does not run on any other site and cannot read them.

Chrome's local extension storage holds your switch settings and up to 200 layout recovery records. A record contains the host, a short first path segment or a wildcard, a window width category, and the recovery state. It can include a count of successful checks or the time a temporary pause began. For example, a record for `youtube.com/watch` omits the video ID in the query string. The extension clears recovery records on update. A temporary pause expires after three days and is removed when the background worker next refreshes the rules.

## Controls

Switch net19 off for the current site or everywhere in the popup. The active page reloads when the setting affects it. Reload other open tabs to apply the change. Uninstalling removes the extension's storage.

Report questions through [the repository](https://github.com/PigeonFlare/net19/issues). Avoid posting private addresses, credentials, or personal page contents in public issues.
