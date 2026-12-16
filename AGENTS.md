# For AI agents and new maintainers

JustTalk is a social voice app first. Translation is its infrastructure, not its subject. Read `README.md`, `docs/ARCHITECTURE.md` and `docs/STATUS.md` (current state and open questions, in Chinese) before changing anything.

## Principles

1. The local mode must always work without any server of ours. Optional services may be added beside it.
2. People who don't need a feature must not pay for it: no extra downloads, graphics memory or settings. The second voice model is the example to follow.
3. Nobody's voice is used or shared without their consent, and real recordings never leave the computer.
4. Measure before choosing. Keep failed experiments in `docs/research`.
5. Say what is not verified. Tests on one computer are not tests between networks.

## Look and wording

- People are speech bubbles (`ui/face.tsx`), places are rounded squares. Coral means talking to somebody. Everything else stays quiet.
- Colours are tokens at the top of `styles.css`, in light and dark.
- Interface texts: short, direct, natural. They state facts and actions: "Create room", "Checking for updates". No slogans or metaphors. Every language gets its own natural wording, not a literal translation.
- Look at the result: `node test/e2e/gallery.mjs` in light and dark, at 1280×820, 940×640 and 720×560, in Russian (long) and Thai (tall).

## Traps

- **Never delete a worktree or folder that contains a junction** to `node_modules` with `--force`: git and `rm` follow it and empty the original.
- `exe/` may hold somebody's own installation. Never touch it. Test installers with `node scripts/dist.mjs --lab`, which shares nothing with a normal JustTalk.
- `.lab/` holds models, recordings and experiments. It is not in git and must not be deleted.
- Two tests with the same log folder end each other's model servers (`reapStale`).
- The recogniser reads its hints aloud on near-silence; `unprompted` guards against it.
- Q4 of the Qwen3-TTS talker never ends when cloning. Stay with Q8.
- More than about 500 KB under way on a data channel makes it collapse on links with 30 ms or more.
- Keep `GGML_VK_DISABLE_HOST_VISIBLE_VIDMEM=1`. Without it Windows sometimes moves the weights out of graphics memory beside games, and everything takes ten times as long.
- `llama-server.exe` and the DLLs next to it in `native/bin/llama` are our own build (`native/build-llama.ps1`, run it in PowerShell). The official files lack `draft_text`.
- A description of a voice may only leave the computer through `voiceOpen()` or `callVoice` in `app.ts`.
- Peers on 0.2.0 drop languages they don't know from `hears`, and then do nothing for that person.

## Changing a model

1. Compare with the numbers in `docs/research`, on real conversation and not only read sentences.
2. Check that the licence allows redistribution: friends pass model files on.
3. Update `src/shared/catalog.ts` (pinned size and SHA-256, at least two independent sources), then run `npm run pieces <folder>`.
4. Add replaced files to `RETIRED`, update `THIRD-PARTY-NOTICES.md`.

## Releasing

1. Set the version in `package.json`. Patch for anything compatible; minor when peers on the previous version lose a function.
2. Write `release-notes/<version>.md`, one `##` section per language, and update `CHANGELOG.md`.
3. `npm run check`, all end-to-end tests, and `test/e2e/people.mjs --old=<previous JustTalk.exe>`.
4. `npm run dist`, then install over the previous version.
5. Commit, tag `v<version>`, push, and create a **draft** with the installer, its blockmap and `latest.yml`:
   `gh release create v<version> --draft --title "JustTalk <version>" --notes-file release-notes/<version>.md release/JustTalk-Setup-<version>.exe release/JustTalk-Setup-<version>.exe.blockmap release/latest.yml`
6. The owner publishes the draft. Installed versions find it through `latest.yml`; a release without that file is invisible to them.

A bad release: publish a higher version. Installed apps never go back to a lower one.
