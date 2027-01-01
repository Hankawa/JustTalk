# For AI agents and new maintainers

JustChat (called JustTalk until 0.3) is a social voice app first. Inner names keep the old one: app id `app.justtalk.desktop`, the data folder, `justtalk://` links, the package and the repository. Changing them would lose people's data or links. Translation is its infrastructure, not its subject. Read `README.md`, `docs/ARCHITECTURE.md`, `docs/PROTOCOL.md` and `docs/STATUS.md` (current state and open questions, in Chinese) before changing anything.

## Principles

1. The local mode must always work without any server of ours. Optional services may be added beside it.
2. People who don't need a feature must not pay for it: no extra downloads, graphics memory or settings. The second voice model is the example to follow.
3. Nobody's voice is used or shared without their consent, and real recordings never leave the computer.
4. Measure before choosing. Keep failed experiments in `docs/research`, or in `.lab/internal` for reserved research (see "Openness").
5. Say what is not verified. Tests on one computer are not tests between networks.
6. Every computer does its own work. A desktop program that can recognise, translate and speak does so for its own person, even when somebody else in the call has a stronger graphics card, and keeps doing it when it is slow for a moment (captions carry what the voice cannot catch up with). Borrowing another computer is the fallback for those that cannot (the browser, missing models, no graphics card), or a choice the person makes. Continuity, stability and predictability come before using all the hardware in a call: don't add scheduling that moves work between computers while people talk (docs/research/14-shared-compute.md).

## How work goes: real use first

Real conversations between people who share no language, and who depend on JustChat to talk, show what no automated test shows: whether a translation is understood, whether talking feels natural, what is too slow. So the cycle is:

**develop → verify what matters → review the result → release soon → real people use it → improve from their feedback.**

1. **Verify by risk, not by habit.** Check that the core works (a call between two clients, recognition, translation, voice), that what was built actually runs, and whatever the change could plausibly break. Pick those tests yourself; name what you did not check.
2. **The full regression (`scripts/verify.mjs`) is not a gate.** Run it when a change touches compatibility between versions, identity, or data that cannot be recovered. Otherwise release, and let the owner's friends find the rest.
3. **Don't spend more than a problem is worth.** A rare edge case that is cheap to fix later does not hold up a release, and does not deserve hours of tokens or GPU. Problems that are severe or expensive to repair (lost data, broken identities, calls that fail for everybody, privacy) deserve deep verification.
4. **Research when it pays.** Measure before choosing (principle 4) when the choice is real; keep the measurement as small as the question.
5. **Feedback from real calls comes first.** When the owner reports what happened in a conversation, start from the transcript and logs they give, find the cause, fix it, and record it in `docs/research` with numbers and invented or paraphrased examples, never what people actually said (see "Openness").

For listening studies, keep the whole-sentence baseline and screen variants in batches. Evaluate what was actually played, including earlier mistakes. Treat voluntary listening feedback as qualitative. Only ask for a few contrasting examples when the answer could change a decision. Never require a complete rating sheet.

### Before handing work over

Once the requirements pass, take a fresh look at what you actually built before presenting or releasing it.

- **As a user**, follow the task from the point where the need arises. What would be confusing, distracting or hard to undo without knowing the design?
- **As a product maintainer**, compare nearby workflows. Look for inconsistent behaviour, duplicated choices and costs imposed on people who never use the feature.
- **As an independent reviewer**, question the assumption most likely to hide a defect. What evidence would contradict the claim you are about to make? Check whether the evidence covers real use.

Scale the review to the change and its risks. For a small edit, a reread in context may suffice. For a workflow, try a realistic interruption or failure. For a high-impact decision, seek a second reviewer when a fresh perspective could change the outcome. Reuse existing evidence and give any reviewer a specific open question.

Fix issues within scope and authority before handoff. Recheck the affected behaviour and anything the fix could break. Stop when the remaining uncertainty is unlikely to change the decision. State material limitations and unresolved decisions clearly.

## Openness

JustChat is meant to help people who share no language talk naturally, and others are welcome to build on it and do better. Long research work and original ideas should also earn credit and, some day, a return. So: the product is open source; research assets are kept until the owner decides, to keep every way of opening them possible (open source, papers, reports, open weights, later release, collaboration, licensing), not to close them; what people say is never published. Protection serves research and the product; when it slows them down, make it simpler. Strategy: `.lab/internal/STRATEGY.md` (internal). Public summary: "What is open" in README, `TRADEMARKS.md`, `CITATION.cff`.

1. **Open, as before:** the desktop program, the browser version, the protocol, the server, release notes, and `docs/research` about how the product behaves (latency, networks, memory, problems found in real calls and their fixes). Apache-2.0, nothing to ask.
2. **Reserved until the owner decides:** our own trained weights and adapters, training code, data generation and datasets, evaluation methods (judges, prompts, evaluation sets), new algorithms that have not shipped (simultaneous translation, for instance), and drafts of technical reports. They live in `.lab/internal`, a separate git repository whose remote is the private `Hankawa/JustChat-Research`: notes in `notes/`, code worked on in `.lab/<topic>/` and kept in `code/`, weights and data in `.lab/<topic>/` with their source, licence and SHA-256 in `ASSETS.md`. Every file there starts with the line `JUSTCHAT-INTERNAL`. Its README says how to use it. When unsure whether something is reserved, treat it as reserved and ask. Recognition, translation, voice, pragmatics, the evaluation of expression and the training pipeline are core assets that may serve other applications of the owner too: organise them by ability, not by JustChat feature, and decide their terms per asset, not from the app's licence.
3. **Shipping reserved work publishes it.** Code in the program is Apache-2.0 the moment it is pushed. Before a reserved method goes into the product, ask the owner: weights can ship under their own terms while the method stays reserved.
4. **Publishing a reserved asset** is the owner's decision. Record it in `.lab/internal/RELEASES.md` (what, what not, licence, attribution, third-party terms, user data), then commit it with `JT_GUARD_ALLOW=<path>`.
5. **Keep the research record as you go,** without registering every small experiment: a line in `.lab/internal/JOURNAL.md` when a question, an original idea or a result appears (who proposed it: Hankawa or the session); at the end of a round a note in `notes/` (question, method, numbers, what is not verified, what it may suit: publication, release, collaboration, the product), a row in `ASSETS.md`, and `node tools/backup.mjs`, which copies the code, uploads new weights and data to the private release and pushes. For a result worth proving the date of, `node tools/stamp.mjs` (OpenTimestamps, only a hash leaves). Several sessions can do this at once: each writes its own note and stages only its own files.
6. **People's data is not an asset.** Real calls, feedback, diagnostics and research recordings are used only as far as each person allowed (diagnostics, or research and training), and none of these permissions includes publishing. Public documents and tests get statistics and invented examples, marked as invented, never names, group names, the date and time of a private call, personal topics or what someone said, the owner included. Such data never goes into `.lab/internal`, its release or any other repository. Weights trained on it are checked for sentences they repeat before they ship.
7. **Ask the owner first** before changing `LICENSE` or `NOTICE`, making anything private, rewriting published history, publishing a reserved asset, choosing licence terms for our own models, applying for patents, trademarks or registrations, or promising that future research will be open or closed.
8. **The guard** (`scripts/guard.mjs`, run by `.githooks` on commit and push, and by `npm run check`) refuses files marked `JUSTCHAT-INTERNAL`, anything under `.lab/`, new weights and datasets (`.gguf`, `.safetensors`, `.jsonl` …) and things that look like keys. It is a net, not the rule: never get around it with `--no-verify`. `npm install` turns the hooks on; otherwise `node scripts/guard.mjs install`.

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
- Before adding UI, compare the closest existing interaction in its actual page. Reuse its components, alignment, spacing, labels and state colours. In settings use the pane's stack, rows, Switch, Seg and Range, field + pair for a selector with a related action, and thin rules between groups. A new feature alone does not need a tinted card. Keep colour tied to its existing meaning.
- Review screenshots with adjacent controls visible, including the expanded and active states. Check the other entry points for the same feature. Prefer a small optional extension to a shared control over copying its markup and styling.
- Look at the result: `node test/e2e/gallery.mjs` in light and dark, at 1280×820, 940×640 and 720×560, in Russian (long) and Thai (tall).

## Traps

- Isolated browsers can still open real desktop programs. For mail links, custom protocols, and external apps, stub the handoff or stop at the button and test the underlying action directly. Do not invoke system handlers in unattended tests.
- **Never delete a worktree or folder that contains a junction** to `node_modules` with `--force`: git and `rm` follow it and empty the original.
- `exe/` may hold somebody's own installation. Never touch it. Test installers with `node scripts/dist.mjs --lab`, which shares nothing with a normal JustChat.
- `.lab/` holds models, recordings and experiments. It is not in git and must not be deleted.
- Two tests with the same log folder end each other's model servers (`reapStale`).
- The recogniser reads its hints aloud on near-silence; `unprompted` guards against it.
- Q4 of the Qwen3-TTS talker never ends when cloning. Stay with Q8.
- More than about 500 KB under way on a data channel makes it collapse on links with 30 ms or more.
- Long GPU jobs (training, evaluation, measurements) leave about 6 GB of graphics memory free while the owner's JustChat or a game runs, or wait until the owner is away. Otherwise Windows moves JustChat's weights into main memory: on 2026-12-19 a 13.8 GB training run left the recogniser 26 MB on the card and 2.2 GB in RAM, and measurements taken meanwhile were worthless.
- Keep `GGML_VK_DISABLE_HOST_VISIBLE_VIDMEM=1`. Without it Windows sometimes moves the weights out of graphics memory beside games, and everything takes ten times as long.
- **Never execute anything from `native/bin/llama`, even with `--help`.** It is a partial build. Use the assembled `resources/native/llama` or a complete isolated runtime. Before spawning, verify adjacent ggml, CPU and runtime DLLs. For background probes suppress OS error dialogs in the child process as well as hiding the console. On a missing dependency stop and log it, without retrying.
- `llama-server.exe` and the DLLs next to it in `native/bin/llama` are our own build (`native/build-llama.ps1`, run it in PowerShell). The official files lack `draft_text`.
- A description of a voice may only leave the computer through `voiceOpen()` or `callVoice` in `app.ts`.
- The window runs in Electron and in browsers. Anything from Node or Electron in `src/renderer`, `src/net` or `src/shared` breaks the browser version; differences belong behind `jt.web` and in `src/web`. Texts that speak of "this computer" get a second version with the key `…@web`.
- While something is awaited, abilities in a call change. Look members up again afterwards instead of keeping a list.
- What people tell the app about themselves and each other does not go to a paid service: notes, introductions, own words, names of people who aren't there. Only descriptions of groups and channels do (`aboutOf` and `loreInput` in `app.ts`).
- Several descriptions at once translate worse than the nearest one alone (docs/research/11-context.md).
- Chromium asks Windows for permission before every captured picture, which limits it to 10 to 15 a second on some computers. `native/capture` (built with `native/build-capture.ps1`) asks once; Chromium is only the way out when that doesn't start.
- Flags for fake media in tests also fake the shared screen. Use `real: true` in `test/e2e/lib.mjs`, and never keep pictures that show other windows of the person at the computer.
- Nothing may call a paid provider outside `server/cloud/gateway.ts`, `server/lexicon/deepseek.ts` and `server/cloud/picture.ts`, and none before its own fund has agreed (the gateway's purse; the curator's day and month limits; the picture fund's day, month and per-person limits, all set on `/admin`). The curator sends only public words and public pages, never anything people said or wrote. The picture service ("什么意思？") sends a picture, a message and the last messages (letters instead of names) only when the person asked for it, sends only public pictures to Google Lens (SerpApi), or one that looked private when the person says it is public and agrees to the search (0.6.27: a screenshot of a stream can look exactly like a private photo; it then counts as public only when matching pages are found, otherwise nothing about it is kept), reads only the public pages Lens returned (through `server/cloud/pages.ts`, which refuses private addresses also after redirects), researches references without the message, and keeps only explanations of public pictures and public knowledge, never a message or the conversation. A picture is named only from visual evidence (Lens matches the picture check confirms); never let research or a model's guess name or rename it (research 32 §9). Its keys are `PICTURE_KEY` and `SERPAPI_KEY` in `~/justtalk-web/env`, not the curator's; Lens searches are the community's monthly free ones (`LENS_MONTH`, `LENS_PERSON_DAY`, also on `/admin`) and are not bought without the owner. Never put keys into the repository, a test or a log; the curator's key lives in `~/justtalk-web/lexicon.env` on the server (mode 600), read only by `justtalk-lexicon.service`.
- The one exception: low latency (experimental, `renderer/live-translate.ts`) calls Google Gemini Live Translate from the person's own program with their own key, which stays on their device (system encryption, or a non-extractable key in the browser) and never reaches our servers or a card. It translates only people who agreed in that call (`live` in `docs/PROTOCOL.md`), and they can stop it at any time. Never use it with a key of ours, never proxy it, and never send the sound of somebody who has not agreed.
- `test/mock/vendors.ts` proves that our messages follow the documentation, not that a provider is good, fast or behaves as documented.
- Peers on 0.2.0 drop languages they don't know from `hears`, and then do nothing for that person.
- **Counts for the operator are counts, and tests are not people** (research 31). Every new statistic goes through `Usage` (`count`, `stat`, `fact` in `server/usage.ts`) and, on the client, `sendHome` or `signal.tell` in `app.ts`, which carry `uncounted` for programs under test; the tests' own servers set `countTests`. Never send names, words, files, contacts or who with, and never store anything that links an identity to a call or a group. Programs that use no server of ours send nothing, also not later.

## Changing a model

1. Compare with the numbers in `docs/research`, on real conversation and not only read sentences.
2. Check that the licence allows redistribution: friends pass model files on.
3. Update `src/shared/catalog.ts` (pinned size and SHA-256, at least two independent sources), then run `npm run pieces <folder>`.
4. Add replaced files to `RETIRED`, update `THIRD-PARTY-NOTICES.md`.

## Commits

Several sessions often work in the same folder. Stage only the files you changed, by name; never `git add -A`, `git add .` or `git commit -a`, and never commit a file another session left untracked. A push publishes every commit on the branch, so look at `git log origin/main..` before pushing.

A build takes whatever lies in the folder, including another session's unfinished work. Long or risky work that touches files others may be changing goes into a worktree of its own. Releases are built and published only from a clean tree at the release tag: `node scripts/release-tree.mjs` makes or updates `../JustTalk-release` at the newest tag, with links to `node_modules` and the native programs, and `npm run dist` and `node scripts/deploy.mjs` refuse to build anything else (`--lab` and tests are not releases).

No `Co-Authored-By` lines for AI tools. Every commit message ends with this line instead:

    JustChat is an independent project created and maintained by Hankawa, with AI-assisted development.

## Releasing

1. Set the version in `package.json`. Patch for anything compatible; minor when peers on the previous version lose a function.
2. Write `release-notes/<version>.md`, one `##` section per language, and update `CHANGELOG.md`.
3. `npm run check`, `node scripts/dist.mjs --lab`, and the tests that matter for this change ("How work goes"); `node scripts/verify.mjs` when compatibility is at stake. Tests run from the source tree and cannot see what the installer leaves out: `dist.mjs` therefore refuses to build when npm reports a broken production tree, and after every build `scripts/check-package.mjs` checks that all production dependencies are inside `app.asar` and starts the packaged program with a data folder of its own (`--smoke=1`). Never publish an installer that did not pass it.
4. Commit, tag `v<version>`, push.
5. `node scripts/release-tree.mjs`; everything after this runs in `../JustTalk-release`. `npm run dist`, then install over the previous version and start it. When the owner's own installation must not be disturbed, do it with the lab installer (`--lab`) over a lab installation of the previous version (0.7.3 and 0.7.4 skipped this and shipped a program that could not start).
6. Put the same version of the browser version online: `node scripts/deploy.mjs ld`. If it needs the new desktop program, only after step 7.
7. Only when the owner says so: `node scripts/deploy.mjs ld --installer`. It puts the installer, its blockmap and `latest.yml` on https://justchat.party/download/, which is also where installed programs (0.4.0 and later) look for updates, so this step releases it to everybody. Programs before 0.4.0 looked on GitHub and need one manual installation. It ends by creating or completing the GitHub release from the same files (`scripts/github-release.mjs`; `--dry-run` only checks): it never creates a second one or overwrites a file, and when it fails, the installer it already published stays published and it prints what is left.

A bad release: publish a higher version. Installed apps never go back to a lower one. A release that cannot start cannot update itself either: put the last good version back into `latest.yml` and `latest-direct.yml` at once (nobody goes back, but nobody else updates into it), publish the fix, and tell people on the bad version to run the new installer by hand (their data in the data folder stays).
