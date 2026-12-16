# Contributing

Bug reports, translations, measurements on other computers and code are all welcome. 中文也可以。

## Reporting a problem

Use the issue form. Settings › About and updates › Open logs shows the log folder; read the files before attaching them. Never post friend codes of others, invite links, recordings of people who did not agree, or `justtalk.json` (it holds your chats).

Security problems: see [SECURITY](SECURITY.md).

## Setting up

Windows, [Node.js](https://nodejs.org) 24 or newer.

```powershell
npm install
node node_modules/electron/install.js   # only needed where npm blocks install scripts
npm run native                          # pinned model runtimes, checked by SHA-256
npm start
```

| | |
|---|---|
| `npm run check` | types, unit tests, formatting. Runs on every pull request |
| `npm run dist` | installer in `release/` |
| `npm run relay` | a local contact server |
| `node test/e2e/gallery.mjs out en dark 940 640` | pictures of every screen with invented people |
| `node test/e2e/people.mjs` | profiles, pictures, groups, presence |
| `node test/e2e/social.mjs` | friends, calls, help for a computer without models, TURN |
| `node test/e2e/run.mjs` | four people, four languages |
| `node test/e2e/lore.mjs` | names, background, corrections |
| `node test/e2e/mixed.mjs` | computers with different models, models passed between friends |
| `node test/e2e/install.mjs` | installing, upgrading, updating, next to your normal JustTalk |

The end-to-end tests need the models in `.lab/appmodels` and public recordings (FLEURS) in `.lab/data`; see `test/engine/harness.ts`. They cannot run in CI.

## Translations

One file per language in `src/renderer/locales`. Copy `en.json`, translate, and add the language in `src/renderer/i18n.ts`, `WORDS` in `src/main/main.ts` and `TITLES` in `src/shared/update.ts`. Missing texts fall back to English.

Write what a native speaker would expect from a good app in that language, short and direct. Errors name the problem and what to do. No slogans, no jokes, no exclamation marks.

## Code

- Prettier decides about formatting: `npm run format`.
- Comments explain why, not what.
- Choices about models, thresholds and protocols rest on measurements. Add the numbers to `docs/research`, including what did not work.
- Messages between clients may only be extended. Earlier versions must be able to ignore what they don't know; test against the previous release.
- Anything that arrives from the network is hostile until checked.

By contributing you agree that your work is published under the [MIT licence](LICENSE).
