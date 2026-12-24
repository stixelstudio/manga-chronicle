# Manga Chronicle ONE 7.1 (staging)

A private, cloud-first manga reader. New code, new layout, new backend. Version 6 stays live until the owner approves the change.

| Part | Where it runs |
|---|---|
| `web/` static app, no framework | GitHub Pages |
| `backend/` Google Apps Script web app | The owner's own Google account |
| `shared/rules.js` percentages, ranks, badges, merge rules | Both |
| `sim/` simulated Apps Script and Drive, made-up library | Demo page and tests |

**Why Apps Script:** static pages cannot hold a password or a Google token. Apps Script runs as the owner, costs nothing, needs no key file, and can read folders shared with the owner. Limits of a free account: 20,000 outgoing requests a day, 6 minutes a run. Covers are capped at 2,500 a day because of this.

## Build and test
```
node build.mjs                       # dist/web and dist/backend/Code.gs
node --test tests/backend.test.mjs
node tests/e2e.cjs                   # needs Playwright
node tests/net.cjs                   # production page over HTTP with delay
node tests/serve.mjs 8080            # http://127.0.0.1:8080/demo.html  (host password: demo1234)
```

## Private values
Copy `backend/config.example.js` to `backend/config.private.js` and add the Drive folder ids. Git ignores it. Nothing secret goes in `web/config.js`: it holds only the backend address.

## Security
- Reader code and host password are checked on the server; only hashes are stored. The password is stretched (PBKDF2) on the device and never sent.
- Sessions can be revoked. Media passes are signed, expire in 6 hours and work only for the device that asked.
- Drive scopes: `drive.readonly` for reading, `drive.file` for files this app made. It cannot change or delete a source PDF.
- Repeated wrong codes pause new sign-ins for everyone for 10 to 60 minutes. Devices already signed in are not affected. `resetHostPassword` in the script editor recovers a lost password.

## API
One `POST` address, JSON body `{a: action, t: session, ...}`, answer `{ok, d}` or `{ok: false, e: {c, m}}`.
Open: `status newSalt setup login unlock`. Reader: `boot me covers open media events flag seen prefs oldLocal logout`. Host: `overview issues link revoke scan add sync fixCovers step edit cover backup backups restore migrate`. The `ROUTES` table in `backend/main.js` is the full list with roles.

## Data (JSON files in the folder "Manga Chronicle ONE v7", private)
`library.json` catalogue with source ids, `public.json` the same without ids, `covers.json`, `progress-owner.json`, `backup-*.json` with a checksum. Version 6 files are read, never changed.

## Cutover and rollback
Copy `dist/web` over the site root in one commit. `sw.js` removes the version 6 worker and its saved files. To go back, restore the files from commit `0ce125d` (branch `rollback-v6.1.0`); its data in Drive is untouched. Chapters saved offline by version 6 do not come back.
