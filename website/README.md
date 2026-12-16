# The Lost Son website

[Play the 2018 game](https://son-game.nheer.io/#demo) or [read the story](https://son-game.nheer.io/#story). Click Start or focus the game and press Space. Move with the arrow keys. Space skips the intro or drops an item. On a phone, use the buttons below the game. Sound starts off. Fullscreen fits the player to the screen when the browser lacks native fullscreen support.

## Preserve the original game

On 16 December 2026 we saved the original Netlify page and both JavaScript bundles from `son-game.nheer.io`. Their compressed copies live in [release](release/). All 48 assets matched [the original checkout](https://github.com/niklas-heer/the-lost-son/tree/a7d4832950b23d1adc2f07f9c1d006c17efaa0d0/assets). The [manifest](release/sha256.json) lists SHA-256 hashes for all 51 uncompressed files.

The build runs offline. It verifies those hashes, copies the game assets and extracts both JavaScript bundles to their original paths for older pages. The new page hosts the 640 by 640 game in a same-origin frame at `/play`. It loads the original game bundle and a separate copy of the vendor bundle. In that copy only the Google Fonts stylesheet URL changes. The font loader reads [Pangolin](public/pangolin-LICENSE.txt) from this site so the game can boot without a third-party request.

The frame scales the original canvas and forwards button presses as arrow keys and Space. The old source, rooms, gameplay and audio are unchanged. The site needs neither the root project's build tools nor a running Netlify site.

## Local checks

Use Node.js 24 or later. Run these commands from the repository root. The test tools install inside `website/`.

```sh
npm install --prefix website --no-save --package-lock=false playwright@1.63.0 axe-core@4.10.3
website/node_modules/.bin/playwright install chromium webkit
node website/build.mjs
node --test website/unit.test.mjs
node website/browser.test.cjs
COUNTER_SERVICE=sample-counters node website/deploy.mjs --dry-run
```

Chromium and WebKit run the game. The tests start a game and walk through a portal. They also check touch movement, sound, fullscreen, layout and accessibility. The privacy tests intercept requests before they leave the browser. The canvas game itself relies on sight.

## Publish and roll back

Publish the private receiver with the `TheLostSonMetrics` entrypoint first. Set `COUNTER_SERVICE` to its Worker name. The deploy script writes a private binding in the ignored `website/.wrangler/production.json` and publishes the `the-lost-son` Worker.

```sh
node website/deploy.mjs
node website/browser.test.cjs --live
```

The Worker uses a route on `son-game.nheer.io/*`. For the initial switch, deploy and test the assets first. Then enable the Cloudflare proxy on the existing `son-game.nheer.io` CNAME. Preserve its Netlify target. Leave the separate `son.game.nheer.io` record alone. Run the live browser check after the proxy serves the Worker. It blocks count requests.

To roll back, restore the last working Worker version. For the initial move, first check that Netlify still serves the original game with a valid certificate for the hostname. Then return only the `son-game.nheer.io` CNAME to DNS-only mode. Keep the Worker available while existing DNS answers expire.

## Daily totals

The site counts visible page views (`view`), actual game starts (`play`) and fullscreen entries (`fullscreen`). It also counts clicks on Story, Credits, Global Game Jam and GitHub (`story`, `credits`, `jam`, `github`). Each action can count once per page load. The browser sends an empty same-origin POST. The receiver gets only the action name. Counts omit cookies, referrers, input and room numbers. Do Not Track, Global Privacy Control and browser automation skip counting.
