# Shopping List PWA (v7)

## What's New in v7
- **No Automatic Updates (Cache-First Service Worker)**: `sw.js` now serves cached app files first and waits for your approval instead of calling `skipWaiting()` automatically on install.
- **Top Update Banner with Update Now / Dismiss**: On startup (and via the header `🔄` button or Settings), the app checks live `index.html` on GitHub without overwriting your cache. If a newer version is available, the top banner lets you choose **Update Now** or **Dismiss**.
- **Integer Version `7`**: All version identifiers (`index.html` meta/data tags, top header `v7` badge, footer, Settings, `app.js`, and `sw.js`) are aligned to `7`.
