# For AI agents and new maintainers

JustChat (called JustTalk until 0.3) is a social voice app first. Inner names keep the old one: app id `app.justtalk.desktop`, the data folder, `justtalk://` links, the package and the repository. Changing them would lose people's data or links. Translation is its infrastructure, not its subject. Read `README.md`, `docs/ARCHITECTURE.md`, `docs/PROTOCOL.md` and `docs/STATUS.md` (current state and open questions, in Chinese) before changing anything.

## Principles

1. The local mode must always work without any server of ours. Optional services may be added beside it.
2. People who don't need a feature must not pay for it: no extra downloads, graphics memory or settings. The second voice model is the example to follow.
3. Nobody's voice is used or shared without their consent, and real recordings never leave the computer.
4. Measure before choosing. Keep failed experiments in `docs/research`.
5. Say what is not verified. Tests on one computer are not tests between networks.
6. Every computer does its own work. A desktop program that can recognise, translate and speak does so for its own person, even when somebody else in the call has a stronger graphics card, and keeps doing it when it is slow for a moment (captions carry what the voice cannot catch up with). Borrowing another computer is the fallback for those that cannot (the browser, missing models, no graphics card), or a choice the person makes. Continuity, stability and predictability come before using all the hardware in a call: don't add scheduling that moves work between computers while people talk (docs/research/14-shared-compute.md).

## How work goes: real use first

Real conversations between people who share no language, and who depend on JustChat to talk, show what no automated test shows: whether a translation is understood, whether talking feels natural, what is too slow. So the cycle is:

**develop → verify what matters → release soon → real people use it → improve from their feedback.**

1. **Verify by risk, not by habit.** Check that the core works (a call between two clients, recognition, translation, voice), that what was built actually runs, and whatever the change could plausibly break. Pick those tests yourself; name what you did not check.
2. **The full regression (`scripts/verify.mjs`) is not a gate.** Run it when a change touches compatibility between versions, identity, or data that cannot be recovered. Otherwise release, and let the owner's friends find the rest.
3. **Don't spend more than a problem is worth.** A rare edge case that is cheap to fix later does not hold up a release, and does not deserve hours of tokens or GPU. Problems that are severe or expensive to repair (lost data, broken identities, calls that fail for everybody, privacy) deserve deep verification.
4. **Research when it pays.** Measure before choosing (principle 4) when the choice is real; keep the measurement as small as the question.
5. **Feedback from real calls comes first.** When the owner reports what happened in a conversation, start from the transcript and logs they give, find the cause, fix it, and record it in `docs/research`.

## One product, two clients

The desktop program and the browser version are one product. They share identity, friends, groups, calls and almost all code; only what the device forces apart may differ.

1. **No change is finished while only one of them has it.** New functions, fixes, texts, pictures, documents, tests and the release cover both. Where a browser or a phone cannot do something, it shows the nearest useful thing, and the reason is written down in `docs/WEB.md`.
2. **Write it once.** Interface, calls, groups and identity live in `src/renderer`, `src/net` and `src/shared`. What differs goes behind `jt` (`src/web/bridge.ts`, `src/main/preload.ts`) or the engine interface, not into a second component.
3. **Both work with each other and with the last two minor versions.** `node scripts/verify.mjs` tests that; run it when a change touches compatibility (see "How work goes"), not by default.
4. **Both carry the same version** and are released together, in the order given in `docs/PROTOCOL.md`.
5. **Old versions may lose new functions, never old ones.** When one really cannot go on, it says so and leads to the update; friends, groups, channels, voice, chats, settings and models survive. Rules: `docs/PROTOCOL.md`.

## Look and wording

- People are speech bubbles (`ui/face.tsx`), places are rounded squares. Coral means talking to somebody. Everything else stays quiet.
- Colours are tokens at the top of `styles.css`, in light and dark.
- Interface texts: short, direct, natural. They state facts and actions: "Create room", "Checking for updates". No slogans or metaphors. Every language gets its own natural wording, not a literal translation.
- Look at the result: `node test/e2e/gallery.mjs` in light and dark, at 1280×820, 940×640 and 720×560, in Russian (long) and Thai (tall).

## Traps

- **Never delete a worktree or folder that contains a junction** to `node_modules` with `--force`: git and `rm` follow it and empty the original.
- `exe/` may hold somebody's own installation. Never touch it. Test installers with `node scripts/dist.mjs --lab`, which shares nothing with a normal JustChat.
- `.lab/` holds models, recordings and experiments. It is not in git and must not be deleted.
- Two tests with the same log folder end each other's model servers (`reapStale`).
- The recogniser reads its hints aloud on near-silence; `unprompted` guards against it.
- Q4 of the Qwen3-TTS talker never ends when cloning. Stay with Q8.
- More than about 500 KB under way on a data channel makes it collapse on links with 30 ms or more.
- Keep `GGML_VK_DISABLE_HOST_VISIBLE_VIDMEM=1`. Without it Windows sometimes moves the weights out of graphics memory beside games, and everything takes ten times as long.
- `llama-server.exe` and the DLLs next to it in `native/bin/llama` are our own build (`native/build-llama.ps1`, run it in PowerShell). The official files lack `draft_text`.
- A description of a voice may only leave the computer through `voiceOpen()` or `callVoice` in `app.ts`.
- The window runs in Electron and in browsers. Anything from Node or Electron in `src/renderer`, `src/net` or `src/shared` breaks the browser version; differences belong behind `jt.web` and in `src/web`. Texts that speak of "this computer" get a second version with the key `…@web`.
- While something is awaited, abilities in a call change. Look members up again afterwards instead of keeping a list.
- What people tell the app about themselves and each other does not go to a paid service: notes, introductions, own words, names of people who aren't there. Only descriptions of groups and channels do (`aboutOf` and `loreInput` in `app.ts`).
- Several descriptions at once translate worse than the nearest one alone (docs/research/11-context.md).
- Chromium asks Windows for permission before every captured picture, which limits it to 10 to 15 a second on some computers. `native/capture` (built with `native/build-capture.ps1`) asks once; Chromium is only the way out when that doesn't start.
- Flags for fake media in tests also fake the shared screen. Use `real: true` in `test/e2e/lib.mjs`, and never keep pictures that show other windows of the person at the computer.
- Nothing may call a paid provider outside `server/cloud/gateway.ts` and `server/lexicon/deepseek.ts`, and neither before its purse has agreed (the gateway's purse; the curator's day and month limits, set on `/admin`). The curator sends only public words and public pages, never anything people said or wrote. Never put keys into the repository, a test or a log; the curator's key lives in `~/justtalk-web/lexicon.env` on the server (mode 600), read only by `justtalk-lexicon.service`.
- `test/mock/vendors.ts` proves that our messages follow the documentation, not that a provider is good, fast or behaves as documented.
- Peers on 0.2.0 drop languages they don't know from `hears`, and then do nothing for that person.

## Changing a model

1. Compare with the numbers in `docs/research`, on real conversation and not only read sentences.
2. Check that the licence allows redistribution: friends pass model files on.
3. Update `src/shared/catalog.ts` (pinned size and SHA-256, at least two independent sources), then run `npm run pieces <folder>`.
4. Add replaced files to `RETIRED`, update `THIRD-PARTY-NOTICES.md`.

## Commits

No `Co-Authored-By` lines for AI tools. Every commit message ends with this line instead:

    JustChat is an independent project created and maintained by Hankawa, with AI-assisted development.

## Releasing

1. Set the version in `package.json`. Patch for anything compatible; minor when peers on the previous version lose a function.
2. Write `release-notes/<version>.md`, one `##` section per language, and update `CHANGELOG.md`.
3. `npm run check`, `node scripts/dist.mjs --lab`, and the tests that matter for this change ("How work goes"); `node scripts/verify.mjs` when compatibility is at stake.
4. `npm run dist`, then install over the previous version.
5. Commit, tag `v<version>`, push.
6. Put the same version of the browser version online: `node scripts/deploy.mjs ld`. If it needs the new desktop program, only after step 7.
7. Only when the owner says so: `node scripts/deploy.mjs ld --installer`. It puts the installer, its blockmap and `latest.yml` on https://justchat.party/download/, which is also where installed programs (0.4.0 and later) look for updates, so this step releases it to everybody. Programs before 0.4.0 looked on GitHub and need one manual installation.

A bad release: publish a higher version. Installed apps never go back to a lower one.
