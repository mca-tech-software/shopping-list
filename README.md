# Shopping List PWA (v2)

Uses integer version numbering (`2`, `3`, `4`, ...) across `index.html`, `app.js`, `sw.js`, and the release archive.

## Included Files (Flat Structure)
- `index.html` — Main app interface, embedded version tags (`2`), and update banner
- `styles.css` — Responsive light & dark themes with dual-threshold status color coding
- `app.js` — Inventory, Dinner Builder, Calendar deduction & refund, Store Shopping Lists, JSON Backup/Restore, and GitHub version checker
- `manifest.json` — PWA metadata for iOS iPad/iPhone and Android Home Screen installation
- `sw.js` — Network-first Service Worker (`shopping-list-pwa-v2`) with cache-busting update check support
- `icon-192.png`, `icon-512.png`, `apple-touch-icon.png` — App icons
