# Changelog

Release notes for users, in several languages, are in [release-notes](release-notes). This file is for developers.

## 0.7.8 – 2026-12-31

Minor feature, compatible both ways: one optional card field (`simul`, PROTOCOL.md), ignored by older versions; no new message or audio format. Research: `docs/research/47-simultaneous.md`.

- Low latency on this computer (experimental, desktop with a graphics card, off by default; Settings → Language, below Gemini's "Low latency"): simultaneous interpretation of the speakers this computer voices for me, a port of the low-latency lab's scheme v2.1 that the owner tried with a real microphone. `src/core/simul.ts` (pure): the speaker's captions (`part`), what two agree on is translated as a prefix with the prefix adapter (`Translator.prefix`, `/completion` with `lora`), a piece is committed when two passes agree (the first after 8 source characters / 4 words), function words wait for the next piece, the voice starts after about 6 syllables and is fed as text arrives, at one speed per sentence (1.0, up to 1.1 only when a sentence starts more than 3.5 s behind its speaker), pauses capped at 0.3 s, a voice that does not end by itself is stopped at a silence once its text was read (2 s instead of 0.6 s when far less was said than written: the owner's Japanese half sentence), the end of a sentence is translated as a continuation of what was said, and a sentence not yet voiced at its end is spoken from the ordinary whole-sentence translation (also the caption). One sentence at a time per speaker, in order, without one speaker's unfinished sentence holding up another's; each sentence of an utterance continues the translation of the sentence before it (only that one: carrying the whole utterance made a 98-second monologue fall 17 s behind), so a clause is never voiced twice (`repeats`); corrections, drops and people leaving cancel it, and a sentence whose final never comes is dropped after 4 s (`simulOrphan`) or ended after 8 s without new text. When continuing fails, it retries twice and then speaks the rest of the ordinary translation; a voice that fails mid-sentence is not replayed as a whole; withdrawn consent applies to the next sentence at once (`now`); a translator that cannot start with the adapter starts without it, so translation keeps working. The interpreter (`simulLang`, `run`) leaves my voice for such lines to it; the others in the call get the ordinary voice at once; it falls back to the ordinary voice when nothing could be voiced simultaneously. Openings (`translationMode: 'stream'`) are off for me while it runs
- Paced text in the voice server (`native/core/patch-paced.mjs`, applied after `native/patch-qwentts.mjs` by `scripts/fetch-native.mjs`; `native/bin/tts-server.exe` rebuilt): `"paced": <id>` on `/v1/audio/speech` opens an utterance whose text keeps arriving through `POST /v1/audio/paced/<id>` (`text`, `final`, `allow` = frames it may generate, `stop`); the prompt follows the paced adapters' layout (no language id, the speaker embedding alone in its row), `codec_eos` waits for the end of the text, audio leaves every two frames. Whole-text requests are unchanged
- The engine (`setSimul`, `prefix`, `pacedSpeak`, `pacedFeed`, `setQuickParts`) runs a second voice server with the paced voice for my language (`simul-voice-zhen` for Chinese/English, `simul-voice-ml` for Japanese) and restarts the translator with `--lora <simul-mt> --lora-init-without-apply` (weight 0 for every ordinary request); off stops the one and restarts the other without the adapter. The mixer plays such clips at one fixed rate (`play(..., live, rate)`), not following the backlog. A speaker with a graphics card whose call has a listener with `simul: 1` captions every 0.3 s (computers without one keep their pace)
- Models (`stage: 'simul'`, downloaded only from the option, listed under Settings → Models once present so they can be deleted): JustChat's own weights, from `justchat.party/download/` and assets of the `simul-models-1` release of this repository
- Both modes: a voice learned or received meanwhile takes over only at a new utterance after a pause (1.5 s with nothing of that person playing), never between two lines of one sentence (`Interpreter.held`; a chosen generic voice, withdrawn consent and a failed learned voice still apply at once). The owner heard the stand-in change to their own voice in the middle of talking
- Transcribing voice messages on the desktop gave nothing: the audio was transferred to the engine instead of copied, the engine's message port cannot carry a transferred buffer and received an empty message, so the transcription gave up after 15 s (since 0.6.5; found by the new readback in `test/e2e/simul.mjs`). The engine now ignores a message it cannot read instead of raising an unhandled rejection
- Tests: `test/unit/simul.test.ts` (stand-in translator and voice server: voice before the end of the sentence, ordinary translation for an unvoiced sentence, silence stop, cancel, order), an interpreter test for the voice hold, `test/e2e/simul.mjs` (real models, two or three computers, `SCN=toggle|lang|three|long|game`; what was played is recognised again and compared with the captions: words heard per captioned word, repeated three-word runs)
- Licensing: JustChat's core technology is dual-licensed by Hankawa, GPL-3.0-or-later (`src/core/LICENSE`) or a commercial licence: `src/core/`, `native/core/` and the three model files (with a GPL section 7 permission that each model file is its own corresponding source, so passing it on between friends needs nothing else). Everything else stays Apache-2.0; the desktop program as distributed contains the core, so it is conveyed under the GPL as a whole. NOTICE, README, THIRD-PARTY-NOTICES, `native/bin/README.md` and the installer's `licenses/justchat-core.txt` say so

## 0.7.7 – 2026-12-30

Hotfix, compatible both ways: only a style rule changes. Research: `docs/research/46-game-overlay.md` §5.

- In calls and group voice channels a long conversation grew below the window, taking the newest messages, the composer and the call buttons with it (both clients; owner's report on 0.7.6). Since 0.7.6 the transcript (`.msgs.talk`) sits in `.work > .convo`, whose height comes from their content (so the composer is never squeezed under the bar). `.msgs` has `flex: 1`, a basis of 0%, and while those wrappers measured their content the percentage counted the whole transcript. Only the watching rule had a basis of 0, which is why shared screens behaved. Now `.work .convo > .talk` always has basis 0 and no minimum, as the transcript behaved in 0.7.5; while watching it keeps its four or two lines. Text channels were never affected
- Test: `test/e2e/callscroll.mjs` (new; `--web` runs it headless in the browser version): messages typed through the real composer in a group voice channel, a room, a text channel and, in the browser version, while watching a screen, while showing one and after it stops; at 1280×820, 940×640 and 720×560 it checks that the transcript scrolls with the wheel, opens at the newest message, and that the composer is inside the window, not covered, and above the bar

## 0.7.6 – 2026-12-30

Minor features, compatible both ways: nothing in the protocol changes; every new setting is local and optional. Research: `docs/research/46-game-overlay.md`.

- Game overlay (desktop only, off by default, Settings → Game overlay): pinned widgets are small windows of their own (`src/main/hud.ts`): transparent, topmost, never focusable, click-through, sized to their content and hidden when empty: the people in the call (speaking ring, muted mark; everyone or only who speaks; names always / while speaking / never; three avatar sizes; opacity) and the written chat (translation first, original below; new messages for 20 s or always; opacity, resizable). Captions stay in the 0.6.33 caption window. A hotkey (default Shift+`, recordable; only modifier combinations or F keys) opens the interactive layer, the only focusable overlay window, over the chosen display (primary by default): drag widgets by their title bar (positions as shares of the work area's free room, like the caption window), opacity and show/hide per widget, scrollable chat with a composer, mute, translated voice, captions, open JustChat, leave, back to the game; Esc or the hotkey closes it. "Arrange overlay" opens it during a call, or with invented content outside calls. Windows exist only in calls with the overlay on, the hotkey is registered only then, content protection follows the caption window's setting. Never injected into any program; no full-screen click-through window while pinned (Discord's new overlay had invisible widgets eating clicks)
- The overlay windows are one sandboxed bundle (`src/hud/`, `src/preload/hud.ts`, CSP: own scripts and styles, data: images); the main window sends frames (`hud:frame`) and carries out the layer's requests (`hud:act`). Faces are drawn by the main window's Face component in a hidden element (`HudFaces`) and passed as markup, so the browser bundle carries no second renderer (react-dom/server would add 245 KB)
- Caption look (both clients, Settings → Captions, a new page that also holds the desktop caption settings): font (common fonts, or this computer's via Local Font Access; `local-fonts` is now allowed), size 80–200 %, bold, a multi-script preview, reset. Applies to spoken lines in calls, subtitles over shared screens (also in pop-out windows) and the caption window (its size stays its own). The chosen font always goes in front of the default stack (`shared/captions.ts`), so scripts it lacks still render; only a font that is not installed is reported (Windows font fallback makes per-script detection unreliable)
- Shared screens (both clients): the pictures and the conversation sit in `Work` (`screens.tsx`), stacked or side by side (by itself from 1100 px, or chosen), with a draggable / keyboard divider (25–80 %, double click resets), a transcript that keeps about four lines and a composer that is never pushed under the call buttons (it used to be), folding into one line (the picture is not drawn and nothing large is asked for), and picture-in-picture where the browser has it (the sender is told the PiP window's size). The conversation is always the same element, so a draft survives somebody starting to share. Stored in `settings.share`
- After the owner's test build (12-30): the overlay is on by default (a stored "off" stays off) and its widgets show only while a full-screen program of another process is in front (`hud.when`: `game`, or `always`), on that program's monitor; JustChat or the desktop in front hides them. `capture.exe watch` (new mode of our helper, `native/capture`) reports the foreground window, whether it covers its monitor and `SHQueryUserNotificationState`; it runs only during calls with the overlay on. The hotkey is registered only while it can do something (a game in front, the layer open, or `always`), so ~ stays free for typing elsewhere. Closing the layer gives the keyboard back to the window that was in front when it opened (`focus <hwnd>` in the helper: AttachThreadInput + SetForegroundWindow); before, the game needed one more click. Widget windows are made when first shown, the layer once a game is in front. An old capture.exe without `watch` means the previous behaviour (always shown)
- Caption fonts did not apply in the main window: the stack ended in `inherit`, a CSS-wide keyword that is invalid inside a font list, so the browser dropped the whole value (the preview and the transcript looked like the default whatever was chosen). The interface stack is now the variable `--ui-font` and the caption font falls back to it; `captionFamily` refuses CSS-wide keywords
- The sharer's own preview has picture-in-picture, the layout switch and folding like the others' pictures (its size request follows the PiP window); while watching, my language picker under my face stays in settings, and once the divider is dragged past its start the transcript may shrink to two lines, so the divider can actually enlarge the picture in short windows
- - `cc.size` reads "Desktop caption size" in every language (two size sliders now share the Captions page)
- Tests: `test/e2e/hud.mjs` (new, 32 checks: the pinned widgets, the layer, a stand-in full-screen game: widgets appear, the hotkey is held, Esc gives the game the keyboard back, JustChat in front hides them; late messages after the main window is gone), `test/e2e/sharelayout.mjs` (new, 19 checks, also the sharer's own preview), `test/e2e/captionfont.mjs` (new: the computed font and drawn width of the preview and of spoken lines), `test/unit/hud.test.ts` (settings normalising, lists, font names that cannot break the CSS, size clamping, hotkeys); `overlay.mjs` opens the Captions page; `screen.mjs` sets a large size before checking that a small place gets a small picture; `gallery.mjs` knows the two new settings tabs
- Verified: `npm run check`; the e2e tests above, `overlay.mjs`, `screen.mjs` (desktop and browsers sharing and watching), `settings-upgrade.mjs`; screenshots of the new pages, widgets and layouts. Not verified: real games (frame time, anti-cheat, exclusive full screen, VRChat), focus returning to a real game after the layer closes, mixed-DPI displays

## 0.7.5 – 2026-12-24

Patch. Fixes 0.7.3 and 0.7.4, whose installed program could not start ("Cannot find module 'fs-extra'" from `electron-updater` in `app.asar`). Research: `docs/research/45-release-packaging.md`.

- Cause: `app.asar` held `electron-updater` but none of its dependencies (fs-extra, js-yaml, builder-util-runtime and 12 more). electron-builder packs the production tree npm reports. The release tree's `node_modules` is a link to the main tree's; once a folder in it was newer than npm's hidden lockfile (a test cache created at 09:55 that day), npm walked the real files through the link and reported those dependencies missing. 0.7.2 (built at 06:10) was complete; 0.7.3 and 0.7.4 were not
- Why nothing noticed: unit tests, end-to-end tests and the lab build all run from the source tree, where node_modules is whole; the lab installer was built but never installed and started, and step 5 of "Releasing" (install over the previous version) was skipped to leave the owner's own installation alone
- `scripts/dist.mjs` refuses to build when `npm ls --omit=dev --all` reports problems, and after every build (real and lab) runs `scripts/check-package.mjs`: every production dependency resolves inside `app.asar` at a version its dependent accepts (read from the installed package.json files, not from npm), and the packaged program starts with a data folder of its own (`--smoke=1`, new: writes `smoke.json` once the window has loaded and quits). On the shipped 0.7.4 both parts fail; on 0.7.5 both pass
- The update channel was put back to 0.7.2 within the hour, so nobody else updated into 0.7.3/0.7.4 (installed apps never go back). People on 0.7.3/0.7.4 install 0.7.5 by hand; their data folder is not touched
- `AGENTS.md`: releasing names the package check and the lab install-and-start when the owner's installation must not be disturbed; what to do when a release cannot start
- Verified: the package check on 0.7.4 (fails, lists every missing package; the packaged program shows the error and never loads) and on 0.7.5 (passes, starts); lab 0.7.4 installed and not starting, then lab 0.7.5 installed over it by hand: starts with the existing data folder, its identity record unchanged

## 0.7.4 – 2026-12-24

Patch. Compatible both ways: only the listener's own session changes. Research: `docs/research/44-gemini-live.md` (second review).

- Low latency: the translated voice is one of Google's preset voices picked to match the speaker (`LIVE_VOICES`: per target language a man's lower and higher voice and a woman's lower and higher voice, from Google's labelled list) instead of Gemini imitating the speaker. In the owner's listening a matched preset was clearly clearer and more natural than imitation, which also drifted within a session; asking Gemini to copy a voice from a sample (`replicatedVoiceConfig`) gave the wrong gender for 2 of 4 speakers
- The choice: their pitch heard here (`Pitch`, YIN at 12 kHz, voiced frames; the 25th percentile, because sentences start higher), including what they said earlier in the call (`Mixer.recent`, up to 30 s from the ring), so the first session normally need not wait; otherwise the setup waits for 0.8 s of their voice, at most 1 s. Chosen once per person and call; a later session corrects a first guess of the wrong gender. Gender from pitch comes out right about 9 times in 10 (91–94 %) on public recordings of known gender; more voice hardly helps. Nothing about the voice leaves this computer
- The 24 → 16 kHz conversion of what is sent to Google is a 64-tap windowed-sinc filter (`Down16`; 46 dB SNR against a reference resampler on speech, 28 dB before; the old one-pole filter let 9–11 kHz fold into 5–7 kHz at −7 to −9 dB)
- Settings text: "in a voice picked to match theirs" instead of "in their voice", in all eight languages
- Verified: unit tests (resampler response and aliasing, pitch of synthetic voices within 5 %, the voice table, waiting and correction); the class against the real service for four public speakers (English and Chinese, men and women): each got a preset of their gender, first voice as before when their earlier speech was available; every preset in the table accepted and speaking in its language (69 voices). Not verified: real people over a real network, languages other than Chinese and English by ear

## 0.7.3 – 2026-12-24

Patch. Compatible both ways: older clients ignore `live` and never answer it, so their voice is never sent. Research: `docs/research/43-latency-and-stalls.md`, `docs/research/44-gemini-live.md`.

- Low latency (experimental, `renderer/live-translate.ts`): Google Gemini Live Translate (`gemini-4-live-translate`, Live API over WebSocket) with the listener's own key translates people who agreed in the call, as they speak (first audible voice about 1.5 s after the speaker starts on invented turns, against 6.9 s for whole sentences). One session per speaker, opened by speech in their sound (browser speakers send no `talk`) with 0.6 s kept from before, closed after 90 s of silence; its voice plays at once (`Mixer.play(..., live)`, no gathering), the original is ducked as usual; this computer's own voice for that speaker stops (`Interpreter.cloud`) and helpers' clips for them are ignored; captions stay local
- Consent: `live {ask:1}` from the listener, answered `{ok:1|0}` by the speaker in person (a strip in the call, kept for the call); while it lasts the speaker sees who receives it and can stop it. Older clients never answer
- The key: desktop in system-encrypted storage (`SECRET` in `main/store.ts`), browser sealed with a non-extractable AES-GCM key in IndexedDB (`SEALED` in `web/db.ts`); never in cards, sign-in links or settings; never through our servers. A refused key, an exhausted quota or an unavailable region turn the setting off with one message
- `AGENTS.md`: the paid-provider rule names this as its one exception (the person's own key, from their own program)
- Research 43: where whole-sentence delay goes (speech end → first voice about 0.2 s on the desktop, 0.7–1.0 s at a browser; the 6–8 s first-voice figure of research 42 is the first sentence's own length) and why captions arrived tens of seconds late in a real call (bursty loss stalls the whole SCTP association while it shows connected; with identical loss, fewer messages, an unordered channel, duplicates or a spare connection do not reliably help; nothing changed in the transport)
- Verified: unit tests 306; desktop with real models + browser speaking Japanese, with the real service: Gemini's voice played and ended, 0 clips of this computer's own voice for that speaker, captions as before; two browsers: key sealed in IndexedDB and kept across a reload, ask/allow/stop. Not verified: real people over a real network, the free tier's limits over a long call

## 0.7.2 – 2026-12-24

Patch. Compatible both ways; cards and sign-in links no longer carry `voice` and `learned` (older clients reading a new card simply find no voice). Research: `docs/research/42-sentence-0.7.2.md`.

- Whole-sentence translation as reliable as 0.6.31: a clip's listeners are decided when it starts (0.6.39 re-checked eligibility on every audio chunk, cut the voice mid-sentence and never sent its end); only a correction, the speaker leaving or the listener leaving or rejoining stops it, and everyone who got part of it in the same session gets its end
- Segmenter: a rejected language guess no longer drops the settled text (0.6.39 lost stretches of long Japanese and of speech with borrowed words)
- Live-caption previews never run while a final translation is queued or being made; drafts to a listener at most every 0.8 s per line
- Relayed voice in order: a new clip waits for the previous clip's end on the same listener; the receiver drains one speaker's clips in first-packet order and closes a clip after 3 s without packets; ends for clips that are not current are ignored; results of closed recognition streams are dropped; pieces are delivered in recognition order (adopted from the previous agent's unfinished work after review)
- Mixer: the original stays down across short underruns of an unfinished clip
- Second voice model: its reference recording is capped at 8 s. The first model now and then reads the 5 s sample for 15 s or more, and VoxCPM2 then refused every request for that person ("sample capacity exceeded"), so their Indonesian or Vietnamese voice stayed silent; an intermittent fault since 0.4, caught by the regression
- Voice privacy: identity cards, sign-in links and kept accounts never carry the voice or learned data; "Delete my voice" erases the synced copy, turns learning off and records `voiceGone`, so neither an old card nor an old synced copy brings it back; synced boxes carry `at`
- Browser interface language follows the browser unless the person picked one (`uiChosen`)
- Diagnostics: bytes waiting on each data channel (`queued`)
- Verified: same-material comparison with v0.6.31 and v0.7.1 on real models (20 runs: Japanese, fast English, mixed Chinese–English, first join and rejoin, control messages delayed up to 2.5 s): no difference beyond run-to-run noise; unit tests 301; `scripts/verify.mjs` against 0.7.1 and 0.6.40 (OLD updated from 0.4.0/0.3.1): 21 of 25 groups pass, the other 4 (screen, lore, voice, people) fail identically with 0.7.1 and are not caused by this release. Not verified: a real call over a real network

## 0.7.1 – 2026-12-24

- Desktop caption capture protection stays on by default. You can disable it if it interferes with screen recording.
- Default to sentence playback on install and upgrade. Keep live captions and optional streaming speech. Follow actual playout for mixing and desktop captions and avoid replay on punctuation changes.
- Search settings in every interface language. Restore missing small chat images and keep message explanations available despite a startup network error.

## 0.7.0 – 2026-12-23

- Streaming translation is on by default. Local computers can speak stable parts before the final caption, including for browser listeners and in groups. Share synthesis per language while respecting each listener’s mode. The optional `streamVoice` card field leaves older receivers on final audio.
- Choose sentence mode in language settings to keep 0.6.40 voice timing. Both modes retain revisable captions. Cloud-only and Vietnamese directions keep final audio. Early speech can pause or repeat when the translation changes.

## 0.6.40 – 2026-12-23

- Show revisable translations in calls and the desktop overlay before recognition finishes. The assigned computer coalesces partial updates and can send disposable captions to web listeners. No additional paid requests, settings or models. Only final translations drive speech and activity indicators.

## 0.6.39 – 2026-12-23

- Refresh in-call languages on profile sync, drop rejected language hints and stale translations, and show recent translation activity rather than planned assignments.
- Resolve known group rotations in invitations and sync. Show existing histories together locally without migrating them. Preserve channel selection and count the local participant.
- Simplify shared earbud setup and let desktop users choose and remember whether closing hides the window or quits.

## 0.6.38 – 2026-12-23

- Recover from empty Vulkan enumeration on Windows by retrying and checking a unique registered NVIDIA driver. Only use devices confirmed by the inference runtime. Preserve explicit driver overrides.
- Rescan missing GPUs on manual retest, show the selected device and distinguish current speech delays from a saved CPU-only fallback decision.

## 0.6.37 – 2026-12-23

- Restore one-press browser joining. Ask for online speech processing inside a call only when needed and undecided. Keep the preference in settings.

## 0.6.36 – 2026-12-23

- Browser calls offer automatic community speech processing on joining. Consent is local to each participant and separate from translating message history.
- Calls without a capable computer can get captions even with a shared language. A computer taking over stops microphone uploads and clears buffered audio.

## 0.6.35 – 2026-12-22

- Desktop face-to-face mode routes local translation to opposite earbuds after a stereo check and consent. Generic voices only.
- Browser community cloud now accepts local captions, releases covered routes promptly and asks eligible computers for messages first. Mixed versions retain the previous assignment rule.
- New checks in test/e2e/pair.mjs, pair-unit.mjs and cloud-fallback.mjs.

## 0.6.34 – 2026-12-22

Patch. Optional encrypted voice sync. No changes to calls or peer messages.

- Privacy settings offer account-wide voice sync, pause and server erasure on supported servers. Sharing with people on a call remains separate.
- Automatic recovery excludes voice data. After an updated client rewrites a recovery box, older clients can still read it but must update before refreshing it.

## 0.6.33 – 2026-12-22

Patch. No protocol, identity, model or storage changes.

- Windows desktop captions now sit beside screen sharing. Language settings reuse the audio sliders and preview controls. Adjusting the preview keeps its window open.
- Calls with research recording enabled group it with transcript controls, keeping the separate consent step. Everyone else keeps one-click transcripts. Narrow call bars keep Leave visible and status messages clear of controls.

## 0.6.32 – 2026-12-22

Patch. Windows desktop captions use existing call lines, with no wire changes. Optional local preferences under `settings.overlay`. The browser keeps its in-call captions.

- Toggle with Ctrl + Shift + F9 during a call. A transparent, click-through window shows up to two recent utterances from others, with original, translation or both. In language settings you can preview it, choose a monitor, and adjust position, colour, size, background and speaker names.

## 0.6.31 – 2026-12-21

Patch. No change to the protocol or stored data; `moves` is a new optional field in the engine's state.

- The engine follows the graphics card while it runs (`docs/research/37-games.md`): Windows' own memory counters every 2 s through one `typeperf` process (the whole card, and how much of each model server sits on it or was moved to main memory). A server moved out for 6 s, or a card full (under 0.9 GB free for 80 % of the last 30 s) moves translation to the processor first; voice and recognition only when really slow on the card. A stage returns once there is room for it plus 1.2 GB for 46 s. One move at a time, 20 s to look, at least 2 minutes before a stage moves again, twice as long after a quick return. A move starts the new server beside the old one and switches when it answers, so no request is lost. On the processor the small recogniser is used when installed. Before, placement was decided only at start, also when the engine woke from sleep beside a game
- Playback of a translated voice that arrives slower than it plays gathers enough to play through (`shared/playout.ts`) instead of coming in bits with gaps
- Measured: with stand-in games filling a 16 GB card, Windows moved the game's memory out, not ours, and the game fell from 90 to about 45 fps; with this, translation moved to the processor 28 s later in 1.1 s with no failed request, the game went back to 85–90 fps, and translation returned 46 s after the games quit. Real-model call check (`diagcall.mjs`) 18/18

## 0.6.30 – 2026-12-21

Patch.

- The region is named as the variant of the language (`variantName` in `shared/regions.ts`, from `Intl` in the interface language): "English (UK)" in the mark's title, "Which English?" in Settings with the variants as options and "Not specified" to clear it; the setting's description says friends and group members see it
- The region choices on the start page show once (`regionsShown`), never again after a reload without joining

## 0.6.29 – 2026-12-21

Patch. Profile cards (`freq`, `fok`, `pres`, `ghi`) now carry `from`, as `info` in calls has since 0.4.3; earlier versions ignore it. `hears` is unchanged.

- A language mark on pictures (`ui/flag.tsx`, 44 hand-drawn SVG flags, because Windows Chromium shows flag emoji as letters): the person's first language and the region of their way of speaking (`from`), in call seats, member lists, the person menu, friend cards, the DM header, the profile and the start page. All Chinese (zh, yue) shows CN; a language with one main country shows it; en/es/pt/fr/ar/de… without a region show a code badge ("EN")
- First join fills `from` only when reliable (a non-default region in the device's language tag, or the default one with a time zone that agrees); otherwise one optional row of region choices on the start page, ordered by time zone and tags; joining stays one press. "Change" includes the region; `hearFirst` re-guesses it when a new language does not fit the old region
- Old versions checked by the call-languages session: friends, names, languages, messages both ways and groups with 0.6.8, 0.5.0 and 0.4.0 (13/13 each)

## 0.6.28 – 2026-12-21

Patch. `mt` in `info` and the call message `mtr` are new; earlier versions ignore `mt` and never send `mtr`.

- See how my own words were translated (off by default; Settings › Languages, or the globe on my own caption lines): my card carries `mt: 1` while it is on. Whichever computer translates my sentence for a listener (the listener itself or a helper) sends `mtr` {u, q, n, lang, text} only to a speaker who asked; my own translations for others are kept here. One small line per language under each of my lines; corrections clear them and stale `mtr` (other `n`) are dropped. A language with no `mtr` within 6 s is translated here once for display, when this computer has a translator and not with a paid service
- Watching a screen in a short window: notices shrink to about one line and scroll, so the picture gets the room and the call bar stays inside the window

## 0.6.27 – 2026-12-21

Patch. `web` on picture requests is new; earlier programs send none and sign as before.

- "什么意思？" for messages: the explainer no longer decides from its own certainty whether to look something up. A meme newer than its knowledge looks like a plain word to it, so a short message in a joking exchange, repeated digits or syllables, and any phrase whose concrete origin it cannot name are researched (up to two, in parallel, each without the message); research looks for internet culture first with today's date, and accepts an ordinary word that is also a meme. The source goes to the reader (`seen.origin`); when nothing confirms a reference the explanation says so and gives the literal meaning only as such. Found by the visual-culture research session on five real cases from 2026-12-21 (1 of 5 right before, 5 of 5 after); about $0.004 more for a message that is a reference
- Pictures that look private: a screenshot of a public stream is pixel for pixel like a private photo, so no prompt can tell them apart. The person can now say it is public and agree to a search ("A public picture? Look it up", naming Google Lens and SerpApi): signed `web: true`; it counts as public, and is explained and kept, only when the matching pages and the picture check agree; otherwise `seen.web = "none"` and nothing is kept. The look may answer "unsure" (`seen.maybe`). No invented wordplay on a private picture's words; about real people only their public role and public name

## 0.6.26 – 2026-12-21

Patch. No change to the protocol or stored data.

- The language shown beside somebody in a call (`speakingLang`, `docs/research/36-shown-language.md`): a declared language shows at once; an undeclared one needs a clear sentence (≥10 units) or a second final piece in a row, never a caption or a laugh. Short Latin text in an undeclared language takes the person's main language (`Tongues.of`): "O K O K" was labelled Portuguese because `latinLang` read "o" as an article. When somebody changes their languages mid-call the label resets and a stream recognised for them reopens with the new ones. On 15 real calls replayed: 151 label changes to an undeclared language → 54, those from isolated pieces 76 → 7, 95 % of real runs of another language still shown
- Screen sharing: full-screen buttons with their own `expand`/`shrink` icons; the sharer can preview what they share as a tile in the watch grid, from the captured stream itself (no second encode, nothing sent; with native capture `Screens.peek` asks for preview-sized pictures at half the frame rate, only while nobody watches)
- Chat: pasted or dropped pictures and files wait above the text box (up to 10, each removable) and go on Enter or Send, before the text; the 📎 button still sends at once

## 0.6.25 – 2026-12-21

Patch. Compatible both ways: `r` on offers and `again` is new and ignored by earlier versions, which keep asking for relay addresses from the start as before.

- Direct first, a relay only when needed (`src/net/ice.ts`): voice, picture and file connections start with STUN only. A call connection that is not up `RELAY_AFTER_MS` (2.5 s) after both descriptions are set, or whose ICE failed, adds the TURN servers (`setConfiguration`), restarts ICE and asks the other side to add theirs (`r: 1`); a connection that was up tries once directly before adding one. A pair that needed a relay starts with one for an hour (`markRelay`). Before, every connection held relay allocations for its whole life: sixteen idle clients filled the relay on 2026-12-21 and the two people who needed it got none. Screen pictures add a relay from the second attempt (`r` on `ssdp` offers); files only for somebody the voices needed it for
- Screen sharing on direct lines: up to 16 Mbit/s per viewer for motion (7 before, which blurred games) and 6 for detail (3.5), 40 in all (16); detail at 30 frames (15). Through a relay 2.5 / 1.5 Mbit/s and at most 30 frames, so a shared relay is not taken by pictures. Pictures keep low network priority; the connection still goes below these on narrower lines
- Diagnostics: `link` when a call connection comes up (after how long, relayed or not) and when relay addresses are added; `share` and `watch` every 10 s per picture line (kbit/s, frames, size, codec, hardware, the browser's quality limitation, losses, relayed, time there and back, the cap)
- The relay list is asked for again after a few minutes when it was empty, not an hour later; `turn-setup.sh` no longer glues the secret onto the line before and has no server-wide `bps-capacity` (it let only six sessions in)

## 0.6.24 – 2026-12-20

Patch. A new group message (`gbye`) that earlier versions ignore: they keep somebody who left as an absent member, as before.

- "Keep my account" (browser; `src/net/keep.ts`, `server/keep.ts`, `src/web/passkey.ts`, `docs/research/35-first-join.md`): off until the person turns it on (Settings › Account, or a reminder once they have a friend or group; never before joining, never in a call). The identity card without chats is sealed with a random data key and uploaded in 56 KB pieces to `/api/keep/<random id>`; the server keeps ciphertext, size, time and the hash of a write token, logs only the event kind, counts `keep.made/write/read/gone` through `Usage`, 2 MB per copy, 4 GB in all (`KEEP_GB`; new copies refused when full, none deleted), gone after 400 days without a write; `KEEP=off` turns it off. Writes at most every 5 minutes and only on a change, monthly anyway. The key is held by a passkey (WebAuthn PRF, HKDF-SHA-256 then AES-256-GCM; offered only where `getClientCapabilities` reports PRF on https or localhost; Electron's file:// window fails WebAuthn, so not on the desktop) or by a `mailto:` link to oneself with id and key after `#`. Turning it off deletes the server copy. `backup.sh` hard-links `data/keep`
- A newcomer identity without friends that signs in with a kept account hangs up, sends `gbye` to the groups it joined and the restored identity joins them; leaving a group sends `gbye` too
- /admin shows how many accounts are kept

## 0.6.23 – 2026-12-20

Patch. 0.6.22 was never published; this release carries it. No change to identity, stored data or the protocol.

- One press from an invitation into the voice channel (`docs/research/35-first-join.md`): the start page of the browser is one Join button; the name is filled in as a friendly animal in the person's language, fixed by their public key (`shared/newcomer.ts` `defaultName`), and the language is the first one the device lists that JustChat knows (`guessLang`: `navigator.languages`, on the desktop `app.getPreferredSystemLanguages()`); both show as one line with "Change", the identity card and sign-in sit behind "Used JustChat before?". The one press stays on purpose: browsers need it before they play sound, and somebody who allowed the microphone earlier would otherwise be live the moment they open an old link
- A desktop program opened by `justchat://join` on its first start shows the same page instead of the five-step set-up
- In a call, a quiet strip lets somebody with a given name change it in place; after three of their own sentences in another language it offers to switch (`spokenOther`); switching replaces the first language and moves a given name into the new one (`App.hearFirst`)
- The browser asks to keep its storage (`navigator.storage.persist()`), silently outside Firefox; in Firefox only when an identity card is saved

## 0.6.22 – 2026-12-20

Patch. Compatible both ways: an earlier peer still speaks reactions, and gets this one's reactions as captions.

- The original voice of somebody who will be translated follows the conversation (`Mixer.bedFor`): `bed` (0.12) while their translation plays, 6.5 × `bed` while I talk (my own voice activity; mostly laughs, "mm", "oh" come then), 3.3 × `bed` otherwise (they have started, the translation has not come). The setting still scales all three; 0 still silences it. Laughs are replayed from the ring only when a translation covered them (`Mixer.masked`)
- With one other person, their original sits at −0.6 and their translation in the middle (separate panners `opan`/`tpan`); with more people both share the person's seat as before; the spatial setting off centres both
- With one other person, reactions are judged by what they do (`shared/reactions.ts`): listening and agreeing ("mm", "yeah", 네, うん) and short exclamations ("oh", 哇, 헐) are captioned only and not synthesised (`Line.quiet`, `tr` with `audio: 0`); a "yes" right after the other person's question, anything that asks, negations and anything with content are spoken. Lines joined by "didn't get that" are spoken again
- Diagnostics: an event `play` for the first sound of every translated clip (time from its first samples to scheduling, what had arrived, how far ahead it was scheduled, base and output latency), to find the ~150 ms of the speaker-stop → first-voice gap nobody has explained yet; an event `quiet` for reactions left in the original

## 0.6.21 – 2026-12-20

Patch.

- The note before asking "什么意思？" says less: no title (the pill beside it already names it), one line on who does what ("Google Lens finds it · DeepSeek explains"; for a message, "DeepSeek explains · nothing kept · no picture search"), and the bar labelled only "Community searches n/m", also under explanations

## 0.6.20 – 2026-12-20

Patch.

- The way into "什么意思？" invites exploring instead of looking like help: a small sparkle (`ask` icon) beside the bubble, quiet until looked at; on hover or focus it opens into a soft pill with its name, in a colour of its own (`--explore`, indigo, in light and dark; coral stays for talking to somebody); on touch screens the sparkle alone, 32 px
- The community's picture searches as a slim bar beside the number (`LensBar`), the same in the note before asking and under explanations: green, yellow below 40 %, red below 15 %; calm, no animation
- The follow-the-system dark theme lacked the dark `--thanks`; added with the new tokens

## 0.6.19 – 2026-12-20

Patch.

- The "?" sits in the bubble's own row (`.bubrow`), at its lower edge, mirrored for one's own messages, so it is never in the status line; an icon of its own (`ask`), quiet until hovered, 32 px on touch screens
- Explanations fold to one line (their title or the start of what they say) and open again whole; kept on this computer only (`ex.folded`, `app.setExplained`)
- What the sender may mean is its own question: when a new picture's explanation leaves `here` out although there is a conversation, it is asked apart (`here()`); the prompts tell it apart from how a picture is used in general, and allow "" when the conversation gives no clue. The cause found: a long "how it is used" note stood in for it in one answer

## 0.6.18 – 2026-12-20

Patch: programs before 0.6.18 get the notes folded into the background they show.

- Pictures are understood at their most specific level (research `.lab/internal/notes/2026-12-20-specific-level.md`, public summary research 32 §10): the pages behind Lens's matches are read through shared metadata standards (`server/cloud/pages.ts`: OpenGraph, meta, JSON-LD, oEmbed and the public provider registry `server/cloud/oembed.json`; public https only, private addresses refused also after redirects, 300 KB, 7 s, no cookies of anybody); the picture check places the picture at every level the pages name (work, subject, form, series, creator, moment); research aims at the most specific level and never renames it; knowledge is kept per specific level (found again only by its own names) with the subject's one line apart; identities found before are looked for again (`SEENBY_V` 2), kept explanations made again (`KEPT_V` 4)
- The explanation of a named picture starts with what it specifically is, then headed notes as the picture needs them (`seen.notes`), then what the sender may mean; every note must help get this picture, other facts about its topic stay out; no detail the research does not state
- `test/unit/usage.test.ts`: the call-merging test is skipped within four hours after midnight UTC, when its calls would fall on yesterday

## 0.6.17 – 2026-12-20

Patch, server only in effect.

- No length targets and no truncation of explanations (Hankawa: what was too long was irrelevant background and repetition, not length): depth follows the content, from a sentence or two for something plain to a full explanation for a layered meme; the rules are about relevance (what is in front of the reader, no biography or encyclopedia, nothing twice, never drop what is needed to understand it). Fields are no longer cut (only a guard far above any real answer); the explanation of a message may use up to 2000 tokens, what the sender may mean up to 600. Measured: a plain message about 250 characters, the 呆猫 sticker and 鸡你太美 fully explained (about 1,650 and 1,370)

## 0.6.16 – 2026-12-20

Patch, server only in effect.

- The community's Lens searches left count SerpApi's last reading plus our searches since it; before, a search made after a reading went uncounted until the next one. `/api/lens` reads SerpApi's counter (free) when it is due, at most every ten minutes

## 0.6.15 – 2026-12-20

Patch: earlier programs keep the menu item.

- "什么意思？" is a quiet "?" beside every message that can be explained (others' messages with words, every picture), always visible, 28 px on touch screens; it opens a short note on what it does and where things go (pictures: Google Lens and the community's searches left, from the new `GET /api/lens`; messages: DeepSeek, no picture search), with one button to explain. The menu item and the one-time dialog are gone; on narrow screens the note sits at the bottom
- Shorter explanations: depth by what the content needs, no biography or encyclopedia, nothing said twice; about 70 words for a picture (at most two of origin, joke and use unless the joke needs more), about 50 for a message; fields are trimmed at a sentence end. Measured: about half the length of 0.6.13 with the same essentials

## 0.6.14 – 2026-12-20

Patch: programs before 0.6.14 do not fetch announcements and keep their update hint.

- Announcements (`server/news.ts`, `/api/news`, `src/renderer/ui/news.tsx`): written, changed and withdrawn on `/admin`; `note` a card on the home page, `alert` a strip at the top, `feature` introduced once after the program starts (with `ver`, on desktops only from that version; older desktops show its title in the update hint); never during a call, onboarding or another dialog; read or closed ones stay away (`newsSeen`, `id:edited`); a missing language is translated by the reader's own program; desktops fetch only when they use our server
- The update hint says what the new version brings when a feature announcement tells it, and acts in one click: update, then install and restart; the download shows in the strip
- `/admin` shows "什么意思？": DeepSeek spending, the community's Lens searches left, pictures named, knowledge kept, and all five limits (the old `picLimit` action could never be called: action names are lower case, now `piclimit`)

## 0.6.13 – 2026-12-20

Patch: earlier programs keep explaining pictures and get the reason as a sentence when nothing is named; explaining messages needs 0.6.13.

- "什么意思？" for every message: text, the words of voice messages, pictures, stickers and animations (`app.explain`, research 32 §9)
- Pictures are named only from visual evidence: Google Lens through SerpApi (`SERPAPI_KEY`), then the picture check (the vision model compares the picture with the matches' thumbnails and names it from the titles of at least two that show the same thing). Research explains that identity and cannot rename it. Without evidence the answer says it cannot tell and translates the picture's words; nothing is kept as knowledge
- The community's Lens searches: `LENS_MONTH` (250) and `LENS_PERSON_DAY` (5), also on `/admin`, synced with SerpApi's account counter; every picture answer carries `lens {left, of}` and the card shows it
- Messages: one call explains the meaning, the language and culture behind it, the tone, what the translation lost and what the sender may mean; this computer's lexicon hits go along; an unsure public reference is researched by itself, without the message; nothing of the message is kept
- Written for a reader outside the source culture (original words, romanisation, literal meanings, how puns sound alike, one line on unknown people and events); three layers: what it is, why it spread, what the sender may mean
- "Wrong? Explain again" (`redo`): drops a picture's kept explanation and identity
- Explanations kept before 0.6.13 are not reused (`KEPT_V` 3); the consent notice is new (`meaningTold`)

## 0.6.12 – 2026-12-20

Patch: the picture service changes on our server; clients show one more line, earlier clients ignore it.

- Explanations kept before research existed (0.6.7–0.6.10) carry no mark and are made again (research 32 §8)
- Research treats the look's candidates as leads, searches for what the picture shows, and reports `found` and `certain`; only certain findings backed by two sites become knowledge, likely ones serve the one picture and are explained as probable
- Nothing found: the explanation says so (`pic.unfound`), and the picture is researched again after a day instead of half a year
- Each research is logged as found, likely or not found, with the number of pages and sites; never content

## 0.6.11 – 2026-12-20

Patch: the picture service on our server changes; clients show two more fields, earlier clients ignore them.

- Pictures are understood through culture (research 32 §7): `look` (the vision model: words, clues, what each clue is famous for in Chinese, Japanese, Korean, English and Spanish internet culture, candidates, the queries that culture would use), `knowledge` (a name or alias already known, else the nearest entries by clues confirmed by the model, else a research with DeepSeek's web search and page reading that keeps only pages the tools returned), `explain` (words only, in the reader's language)
- Public cultural knowledge (`lore`) is kept for three years when at least two sites back it and is shared by every picture of the same meme; looks and explanations per picture for half a year; nothing of private pictures; never the conversation
- The look is paid only when the explanation is affordable too; a research that is not is left out
- The explanation starts with the name it is known by and ends with the sites the research read (`pic.sources`)

## 0.6.10 – 2026-12-19

Patch: the speech server and how releases are made.

- `tts-server`: once its weights are on the device, the pages of both model files leave the working set (`gf_release`, `native/patch-qwentts.mjs`); the views stay for the embedding rows read during generation and the encoders loaded on first use. About 1.1 GB less resident memory at the same speed; voice cloning checked (research 24, afterword)
- Versions and decimals spoken in Chinese (零点五点一, 七点五) reach the translator as digits (`src/shared/spoken.ts`, in `EngineClient.translate`); captions unchanged, times stay times
- Releases are built only from a clean tree at the release tag: `scripts/release-tree.mjs` makes `../JustTalk-release`; `npm run dist` and `scripts/deploy.mjs` refuse a tree with changes or without the tag (AGENTS: Commits, Releasing)

## 0.6.9 – 2026-12-19

Patch: the engine only.

- On a graphics card, recognition and translation read their weights once (`--load-mode none`) instead of mapping the model file for the whole run: about 1.1-1.3 GB less resident memory each, sooner started, the same speed (research 24, afterword). Without a graphics card nothing changes
- `test/engine/budget.ts` reports resident memory as well as committed

## 0.6.8 – 2026-12-19

Patch: pictures explained work for real.

- A picture goes to `/api/picture` in pieces of 48 KB under one signature (our proxy takes 64 KB a request); a picture counts once against the address's limit (20 a minute), pieces have their own
- The vision model answers without "thinking" (it spent every token thinking on plain pictures, slower and dearer); up to 40 lines of text for chat screenshots; the picture is untrusted data; extras stay empty when there is nothing to add
- Reasons for unusable answers are logged, never their content
- Measured on justchat.party: research 32 §5

## 0.6.7 – 2026-12-19

Patch: a new request to our server; earlier versions never make it.

### Pictures explained
- Server: `server/cloud/picture.ts`, a fund of its own (`PIC_USD_DAY` 0.5, `PIC_USD_MONTH` 5, `PIC_USD_PERSON_DAY` 0.05, changeable on `/admin` with `picLimit`), refused before a call by its largest possible cost; `POST /api/picture`, 12 a minute per address, signed requests used once, the picture and the conversation bound to the signature. Explanations of public pictures are kept by fingerprint and language for 180 days after their last use; a known picture with a conversation costs one short text call; nothing of the conversation is kept. Off without `PICTURE_KEY`
- Clients: "Explain picture" in a picture's menu, a one-time notice of what goes where, the explanation under the picture (words, what it shows, the joke, background, usual use, and what it may mean here); an explanation kept in another language is translated on this computer
- AGENTS: the third place allowed to pay a provider

## 0.6.6 – 2026-12-19

Patch: earlier desktop programs ignore move codes; earlier versions receive moving pictures as files, as before.

### From the browser to the desktop program
- `MoveHint` (home, and in a call after its first minute, browsers on Windows): one click leaves the account and the current call in the mailboxes under a 16-character code (`moveToApp`, `fromCode`, letters for 180 minutes, every `ho` piece carries `g`) and opens `get.html#latest~<code>`, which saves `JustChat-Setup-<version>-<code>.exe`; then "Open in the desktop app" (`justchat://move/<code>`)
- A desktop program nobody has used yet looks once at the names in the downloads folder (three hours at most) and takes the code as a link (`movedHere` in main.ts); after the confirmation it joins the call (`resume`), and the browser leaves it as any older device does
- A card carries the languages even when they were only guessed (`hears` stored when onboarding ends and before a card is made)
- A desktop program without its engine offers the recommended pack on top of the page (`Offer`), never in a call

### Pictures that move
- `shared/anim.ts` tells GIF, animated WebP and APNG from still pictures; moving ones go as files in groups too, unchanged; stickers keep moving up to 3 MB (still ones up to 600 KB, bigger ones are drawn again); stickers in groups come by themselves up to that size
- A browser that cannot write WebP (Safari) sends a picture as a file instead of refusing

## 0.6.5 – 2026-12-19

Patch: everything new is ignored by earlier versions, which keep working as before; they show answers, polls and voice messages as plain messages and files, and do not see reactions, corrections, withdrawals or pins.

### Messages (`src/net/acts.ts`, PROTOCOL.md)
- Extras of a message (`x`): the message it answers (`r`), words said in a call it answers (`qt`), mentions (`at`), sticker (`s`), voice message (`v`), poll (`q`), passed on (`fw`). In groups signed apart (kind 25061, `xs`) so that 0.6.4 still checks the message; between friends a field of `dm`
- Acts: reaction, correction, withdrawal, pin, vote. Signed in groups (kind 25062, `ga`; `ghi.ad` digest, `gsync.ga`), mailed between friends (`dmx`, `minex` to own devices). The newest act per person and kind counts; only the author corrects; the author or a group manager withdraws and pins
- Stickers are files; the list syncs to own devices (`stk`), pictures through the sealed drop
- The engine transcribes a voice message (`transcribe`); a desktop that receives one without words transcribes it itself

### Interface
- Message menu: quick reactions, reply, copy, show original, translate again, edit, forward, pin, add to stickers, save, select, withdraw or remove. A double click answers, the arrow up corrects the last message, Ctrl+F searches the original and the translation
- New-messages divider, jump to the latest, drafts per conversation (also in the list), pinned bar, @ list in groups, emoji and sticker panel, voice recording in the composer, pictures and videos shown in the line, picture viewer with zoom and arrows, polls (group menu), pictures, files and links beside a conversation, pinned and muted conversations
- The desktop's content policy allows `blob:` pictures

### Updates
- The speed shown while downloading an update is that of the last few seconds; differential updates count only what they download and show received/total. Speeds under 1 MB/s are shown in KB/s instead of 0 MB/s (updates and models)

## 0.6.4 – 2026-12-19

Patch: only between programs and our server; nothing changes between people. Older servers ignore what is new, older programs keep reporting as before.

### Server
- Usage counts fixed (research 31): `count()` dropped the number, so every minute figure was a count of reports; a restart split the day's people; programs under test and pages on one's own computer were counted. Baseline `meta.rules2`; earlier days are marked on `/admin`
- One call from all its reports (`server/activity.ts`): reports of the same room tag whose times overlap are merged; call time, participant time, people, languages, translation directions, first-sound latency, failed and skipped lines, huh, corrections, features, lost links, where translation ran (local, GPU, another computer and why, community cloud, nobody), minutes served to others
- Identities (`who`): web/desktop/both, first kind, a bit per day of the first 60 (coming back after 1, 7–13, 30–44 days), first/last day sent something and in a call (listening included), came by a link, version; the developer's identity (`FEEDBACK_PK`) is left out
- Groups by a keyed tag: first and last day, members, whether the developer is in it, made; friendships; ratings, latency and failures by version; community-cloud refusals by reason, once per person and day; model downloads
- `/admin` reorganised: at a glance, growth and coming back, community, calls, experience, where translation runs, days, each with what it covers; the token field takes only the token

### Clients
- The relay address of our servers carries `v`, `via=link` for a new identity from a link, `uncounted` under test; `["JT", {call:1}]` once per call, `{dl}` after fetching models
- Call reports with the room tag and times (`sendHome`), group reports once a day per group, friendship on accept; unsent reports wait 30 days (`statq`)
- "Use public servers" says what it sends, in all languages; READMEs too

## 0.6.3 – 2026-12-19

Patch: card flag `st` added, `rx` also goes to people who keep diagnostics (`dg`); earlier versions ignore both.

### Changed
- One stream of events for research recordings and diagnostics (`trail()` in app.ts): diagnostics now write research format 2 (`<call>.events.jsonl`): every line update, `asr` pieces with times, every translation made here (`tr`), `voice`/`voice-end`, `track`/`track-end` with the exact start of each recorder, `person` with `dk`/`st`/`nr`, `consent`, `plan`, `chat`, `talk`, `join`, `leave`, and `rx` from listeners (who now send it to everybody with `dg` as well, unless they refused)
- Voices synthesised here are kept per speaker and language as Ogg Opus 24 kbit/s (WebCodecs `AudioEncoder`, `src/shared/ogg.ts`), with each sentence's offset (`voice-file.sec`); refusing removes the voices made of that person's words too
- Feedback: the words go at once; the diagnostics follow in the background as ZIPs of at most 95 MB (first: about, logs, all text; others: sound), each on the drop. A report about a call holds all of it; from Settings, text of all recent calls and sound of whole calls, newest first, up to 200 MB. Drop: 100 MB per file (was 25), 1 GB per address and day
- Diagnostics cap 1 GB on the desktop, 100 MB in a browser
- Research and training use: setting `study` (off by default, "Also help improve" in the one-time notice, Settings › Privacy) sends `st`; the feedback form has a separate tick for the report, following that setting

### Added
- `test/e2e/diagcall.mjs`: a real call with models, checks the report's events, the Ogg file (ffprobe) and the tracks

## 0.6.2 – 2026-12-19

Patch: card flag `dk` added; earlier versions never send it, so their voices are not kept, and they ignore it.

### Changed
- Diagnostics keep the whole call, as a research recording does (`Diag.track`): my microphone as sent, every other person's voice as it arrived, and what was played here, Opus 16 kbit/s (was 24), 3 days (was 2). A person's voice only with `dk` (setting `letDiag`, on by default); what was played only while everybody present sends `dk`; `nr` stops a person's track and removes what was kept of them in that call, voice and lines (`Diag.refuse`)
- Told once instead of a strip in every call (`DiagTold`, setting `diagTold`): "Don't keep mine" or OK. Refusing later: Settings › Privacy, or "Don't record me" where a research recording shows it
- Feedback form: "Attach diagnostics", ticked by default; unticked sends only the words. After a call it attaches that call; from Settings, recent calls

### Server
- `FEEDBACK_PK` set on justchat.party: feedback is on

## 0.6.1 – 2026-12-19

Patch: everything is added. Peers on 0.6.0 and earlier see a direct message with a file as its name ("📎 name") and leave a group message with a file out (the file is part of its signature); the sender is told who (`knows(ver, 'files')`). Checked with a real 0.5.0 program (`test/e2e/oldfiles.mjs`).

### Added
- Files in direct messages and groups (`src/net/files.ts`, `src/renderer/filebox.ts`): `FileRef {h, n, s, m, u?, k?}` in `dm.f` and as tag `f` of a group message's signature; `fq` `fh` `fc` `fu` `fd`; a connection of its own like model sharing, 64 KB blocks, at most six in flight (two in a call). Up to 100 MB; small ones fetched at once (8 MB in DMs, 1 MB in groups). Kept under their hash in `files/` (`jt.blobs`), 3 GB at most (600 MB in a browser)
- The server's drop (`server/drop.ts`, `/api/drop`): sealed files (AES-256-GCM, key only in the message) for people who are offline or unreachable, 25 MB each, 14 days, 5 GB together, uploaded in 56 KB pieces because nginx takes no larger bodies. `DROP`, `DROP_GB` in the server's env; `config.json` says `drop: true`
- Diagnostics that keep themselves (`src/renderer/diag.ts`): per call the lines with translation and times (7 days) and one's own microphone, Opus 24 kbit/s (2 days), at most 300 MB (48 MB in a browser); never other people's voices; the browser now keeps its own log (`logs/call.log` in IndexedDB, 512 KB). Card flag `dg`: the others are told in the call and can answer with `nr`. Setting `diag` in Privacy, off deletes everything
- Feedback (`ui/feedback.tsx`): one text box; Send bundles everything kept into a ZIP (`src/shared/zip.ts`) and sends it as a DM with `fb` to the developer, whose key the server names (`FEEDBACK_PK` → `config.json` `feedback`) and every client checks against the hash in `research.ts`. The developer's program takes such a DM from a stranger and makes them a friend. Works while he is offline (mailbox + drop)
- After a call with somebody: "How was this call?" (`ui/rate.tsx`), three answers, skippable, gone after three minutes; `POST /api/rate` counts `rate.N` per day, shown on `/admin`. After rating, feedback about that call only
- `jt.blobs` (put, read, list, move, drop, saveAs) on both clients; IndexedDB version 3 with a `blobs` store
- Tests: `test/unit/files.test.ts`, `test/e2e/feedback.mjs`, `test/e2e/oldfiles.mjs`; the gallery shows files, the form and the rating strip

### Changed
- The composer's picture button is a paper clip: pictures still go as pictures where they can, anything else as a file
- `call.log` notes when a call begins and ends

## 0.6.0 – 2026-12-19

Minor: peers on 0.5.x drop the new language codes and do nothing for somebody whose only language is new (docs/PROTOCOL.md, "Languages").

### Added
- Languages: nl, tr, hi, ms; experimental (`beta`): ar, pl, sv, yue. All are spoken by the second voice model (`world`). Measured in docs/research/27-more-languages.md and 28-voice-drift.md; `test/engine/morelangs.ts`, `test/engine/languages.ts` (now with the second voice model), `test/e2e/newlang.mjs` (a browser in a new language and a desktop in Chinese, both directions, text and voice)
- Language choice for many languages (`ui/langs.tsx`): a few likely languages as chips (chosen, mine, this device's, common) plus "More languages", a searchable list (own name, name in the interface language via `Intl.DisplayNames`, English name, code), experimental ones in their own section. Multiple choices (untranslated, learning) are removable chips and "Add language". In a call, the language under my own seat is a menu (my languages, then any other). The voice preview offers my likely languages instead of all
- First start: the device's language when we have it, else the interface language
- Right-to-left text: `dir="auto"` on messages, captions and the composer

### Changed
- Second voice model: `guidance_scale` 3 instead of 2. Badly wrong sentences 11/200 → 5/200 over th, id, nl, tr, hi; same time and likeness (research 28). No read-back check: it would add about 0.4 s to every sentence
- Malay/Indonesian and Cantonese/Mandarin are `NEAR` pairs: what the person speaks decides (`Tongues.near` in `settled`, `of`, `script`; `latinLang` `declared`; the cloud's `/hear`). The recogniser's "Malay" is no longer always Indonesian, and "Cantonese" is no longer always Chinese
- `strange()` keeps Arabic and Devanagari text when the speaker uses those languages; for others it is still noise
- `latinLang` knows nl, tr, ms, pl, sv; `scriptLang` knows Arabic and Devanagari; sentence ends include `؟ ।`, clauses `، ؛`
- The browser engine claims to speak only the first voice model's languages when the community cloud is our own engine (no Linux build of the second one yet), so a desktop in the call takes the others
- Gateway: language codes up to three letters (`yue`)

### Fixed
- A dialog opened inside another one (the language list inside the settings) closed both: React passes `close` up the component tree. `Dialog` now reacts only to its own
- `test/e2e/webgallery.mjs`: its stand-in cloud lacked `pool()`

## 0.5.3 – 2026-12-19

### Fixed
- A guest in a group's call (by link, not a member) dropped a group message with a picture and no text: it cannot check the group's signature. The picture of such a `chat` is now taken when the sender is its author (`m.m.who`), shown in the call, and asked of the author without a group proof (`pic?`); authors have handed their own pictures to anybody in a call with them since 0.4.7, so the sender needs no update. The picture view retries with the author when there is no group (`fetchPicture`)

## 0.5.2 – 2026-12-19

### Fixed
- Somebody who came by the invitation link of a call (`inviteLink`, a plain room link) is a guest: not in the group, or not the friend the call belongs to, so what they type arrives as a plain `chat`. Desktops in a group's voice or a friend's call received it but showed only the group's or the friend's messages. Such lines are now marked `aside` and shown in the call's timeline, and kept nowhere else (the guest cannot sign a group message). Earlier versions still don't show them

### Added
- "… is typing" in group channels, direct messages and calls: `typ` (call, between friends) and `gtyp` (group, with the channel), `on: 1` at most every 3 s while the composer's text changes, `on: 0` when emptied or left; forgotten 6.5 s after the last one or when the message arrives. Never the text. One quiet line in the gap above the composer, so nothing moves; two names, then a count. Old versions ignore it
- `test/e2e/typing.mjs`: a guest in a group's call, and typing with a friend, in a channel and in a call (no models needed)

## 0.5.1 – 2026-12-19

### Changed
- The community pool is shown to everybody under the community cloud in the engine settings (web and desktop), whether or not they use it: `GET /api/pool` gives `{on, left}` and nothing about anybody. Its bar is quiet (`--dim`), never coral
- Community cloud settings: one switch and one line; the privacy text is folded under "How your speech is handled" (`details.more`). The per-person day bar is gone; only a reason shows when something stops
- Support JustChat (About): one sentence and a Ko-fi link; the thank-you code and the transaction number are folded under "Already supported?". Supporters see a thank-you and the switch for the heart
- "Online translation" is "Community cloud" everywhere; the call strip says "Translated by the community cloud" instead of "Uses your online budget"

## 0.5.0 – 2026-12-19

### Added
- Community cloud: our own engine (the same `src/engine`) on rented graphics cards (`cloud/`: Modal, Linux + CUDA, native servers built from the pinned sources and patches, wrappers that rename Vulkan devices to CUDA so the engine is unchanged), used by the gateway as a provider (`server/cloud/own.ts`). Measured on an L4: cold start 11-18 s, four rooms at once without delay, 3.1 s median from the end of a sentence to the translated voice in browsers, $0.74/h while a card runs (docs/research/25-community-cloud.md)
- Community pool (`server/cloud/purse.ts`, `pool.ts`): the month's money is the provider's free credit plus what the operator adds on `/admin`, read against Modal's own bill every 5 minutes; what is left is spread over the days left; the per-person day limit stays. Open to everybody (`CLOUD_POOL_OPEN=1` or `/admin`) or codes only. Browsers show what is left for everybody
- Desktop: Settings → Translation engine → "Use the community cloud instead", below this computer's engine and off by default. The browser's cloud engine (`src/web/engine.ts`) stands in for the computer's own (`EngineClient.useCloud`), whose models are not started; one press brings them back. Never switched by itself (AGENTS.md 6)
- Ko-fi supporters (`server/supporters.ts`): webhook `/api/kofi`, a thank-you code per identity written in the Ko-fi message or the transaction number claimed later (signed, kind 25057), a small heart beside the name (`/api/badges`) that the person may hide. Kept: when, how much, currency, a hash of the transaction number; never names, e-mail or messages. Changes no budget and no priority
- `test/e2e/cloud-own.mjs` (two browsers through the gateway to the real cloud), `test/e2e/cloud-desk.mjs` (the desktop program on the community cloud), `cloud/bench.mjs` (rooms per card)

### Changed
- A card is warmed when a call needs the service (`{t:'warm'}`), not whenever a page connects
- The voice consent and the privacy note say what our own engine keeps: a description of the voice, never the recording, and nothing of what is said

## 0.4.14 – 2026-12-19

### Changed
- Where each part runs is decided at each fresh start from the graphics memory that is really free (`engine.ts` `place()`): recognition, then the voice, then translation go on the graphics card while they fit with 0.7 GB to spare; the rest runs on the processor. Never changed while servers run. Free memory comes from nvidia-smi on NVIDIA cards, because Vulkan's figure leaves out what games hold through Direct3D (15.2 GB "free" beside a game holding 11 GB); other cards keep Vulkan's figure, not verified (docs/research/24-small-and-light.md)
- About 0.5 GB less graphics memory: the speech encoder reserves working memory for 10 s of sound instead of 30 s (554 → 185 MB; `JT_AUDIO_WARMUP_FRAMES` in our llama.cpp build, `native/patch-llama.mjs`; the buffer grows when a longer pass comes), and the translator's context is 2048 instead of 4096 tokens (256 → 128 MB). Same transcripts, same speed

### Added
- Settings → Translation engine → Runs on: "Graphics card, translation on the processor" (`device: 'lean'`), 1.5 GB more for a game; the engine page lists the parts on the processor (`cpuStages` in the engine status)
- `test/engine/budget.ts`: graphics memory, memory and speed of each stage
- `test/engine/mtstyle.ts`: runs a private set of real sentences through a translation model and prompt the way the app does, for comparing them

### Fixed
- A learned voice gives way to a generic one only after two sentences in a row came out more than 7 semitones away from the person (or at once when nothing voiced came out). One sentence's pitch varies by up to 7 semitones with the same voice, and a single one switched a browser user's voice at the end of a real-model call test (docs/research/21-default-voice.md)

### Not in this version
- The optional 7B translator (docs/research/23-how-it-sounds.md) stays a research reference: the aim is better translation without larger models. Its interface texts remain in the locale files, unused

### Checked
- Beside a stand-in game holding 11 GB (3.2 GB free) the engine took 1.95 GB and rated itself smooth (translation 275 ms, voice real-time factor 0.57); before, it put about 5 GB on the card
- `capacity.mjs` with a 90 fps stand-in game: translation on the processor keeps up with two people (slowest tenth 298 / 525 ms); translation and voice on the processor only with one
- `test/e2e/huh.mjs` with real models 7/7 after these changes

## 0.4.13 – 2026-12-18

### Added
- Downloads and updates from Cloudflare R2 (`models.justchat.party`), docs/research/22-china-downloads.md:
  - the download page's button opens `get.html` on R2, which fetches the installer in six parts at once (4 MB each, retried when they break off), checks it against latest.yml's SHA-512 and saves it; anything that fails leads to plain links;
  - installed programs (0.4.13) look on R2 first and fall back to `https://justchat.party/download/direct/` when R2 does not answer or a download breaks off;
  - programs from 0.4.0 on are led to R2 by justchat.party's latest.yml, which names the installer there; R2 answers several ranges at once, so updates stay differential;
  - `deploy.mjs --installer` puts everything on R2 by itself (`scripts/r2.mjs`, S3 signature, keys only in the git-ignored `JustChat-R2.env.r2.local`): earlier blockmaps that are missing, the installer, its blockmap and the page, checked by size and ETag, then the feed; keeps three installers and eight blockmaps within the free storage
- `test/e2e/feeds.mjs`: the packaged program with the first place broken while checking and while downloading

### Changed
- The updater ignores its error event while checking or downloading; the promise decides, and may still go on at the next place

0.4.12 was tagged but not published; its changes come with this version.

## 0.4.12 – 2026-12-18

### Added
- Six generic voices (`src/shared/voices.ts`): speaker descriptions taken from voices the voice model made up itself, steady within about 2 semitones over five languages, from low to high; they belong to nobody (`test/engine/presets.ts`). Settings › My voice › Generic voice: automatic, or one of the six, each with a short sample in the interface language (`resources/voices`), on both clients
- Who sounds like what, without a voice profile (`interpreter.ts` `steady`): a generic voice somebody chose (`gv` in `info`); with "don't use my voice", the one they chose or the middle one, nothing of their voice; otherwise the profile or the voice learned in the call as before, and until then the generic voice nearest to how high they speak (`f0` in a piece, only sent when their voice may be used), chosen once per call. A learned voice that comes out more than 7 semitones away from the person, or not voiced at all, gives way to a generic one for the rest of the call (the engine measures what it made: `f0`/`mute` from `speak`)
- `https://justchat.party/speed.html`: measures from where a person is how fast justchat.party, ModelScope, CNB and Cloudflare deliver (8 MB, three times each); nothing is sent back. It has its own content security policy that reaches only those places (docs/research/22-china-downloads.md)

### Fixed
- Everybody without a voice description sounded the same: the engine never passed the seed to the voice model, so all got one in-between, rather male voice (docs/research/21-default-voice.md)



### Fixed
- `/download/` answers several byte ranges in one `multipart/byteranges` response. Installed programs (0.4.0 and later) asked for only the changed parts of a new installer (1.2 MB for 0.4.11, 2.9 MB for 0.4.10), got the whole file back and fell back to downloading all 148 MB, which is very slow from mainland China. Checked against electron-updater's own `DataSplitter` (docs/research/21-default-voice.md §2)

## 0.4.11 – 2026-12-18

### Added
- Sign in on another device with one click (`src/net/handoff.ts`): Settings › Account makes a link that leads another device to this account, valid for 30 minutes. The account travels as an identity card with a password made for this once, in pieces of 12 000 bytes mailed to a key made for this once; the link carries both, after `#` or in a `justchat://` link, so no server sees them. The other device asks before anything changes, as with a card file. In a browser on Windows the link opens the desktop program directly; the desktop program opens it in the browser; anywhere it can be copied. Browsers clear it from the address bar once read. A browser's "Download" hint turns into "Open in the desktop app" after the download (`test/e2e/handoff.mjs`)
- An account page: picture, name, an account ID (the first 12 hex digits of the key, the same on every device), how many devices are signed in, and in browsers whether an identity card was saved. The identity card is still there, as the backup that needs no network. "Account" is also in the menu of one's own picture

### Changed
- "Identity" is called "Account" in the interface, and its explanation says where the account lives instead of "JustChat has no accounts"
- The start page and the desktop program's first screen say how to bring an account from another device

### Fixed
- A card whose owner never chose a colour showed a face without colour when it was opened

### Checked
- `test/e2e/handoff.mjs` 9/9 (desktop → fresh browser, that browser → fresh desktop by app link, same key and group, the first device sees both); `scripts/verify.mjs --only=identity,people,move,web,invite` 10/10, with 0.4.0 and 0.3.1 and in Firefox. Links between real networks and with relays that keep no mail are not tested

## 0.4.10 – 2026-12-18

### Changed
- The recogniser's hints are written in the speaker's own language (`HearOpts.langs`, filled by `settled` from what that person mostly speaks), not in the first language of the call. Replaying 753 stretches of a real call: with Chinese hints an English speaker's "Yeah/Hmm/Ah" came out as 哎/嗯/啊 and "DCS" as "these"; in his own language most of that is gone (docs/research/20-three-in-a-channel.md, `test/engine/hints.ts`)
- A read-back hint list is caught when the model adds words of its own: three names or more and at most half of the line besides (`recited`). In a real call the three names in the call, "VRChat" and the model's own "virtual reality chat" went out as speech twice
- Translation: an answer that carries a speaker label the source does not have, a stretch of a line of the context (`leaked`), or a stretch of a recent unrelated answer is made again without the conversation. Checked on the 407 translations of that call: one hit, no false one
- The group page copies a link into the group (`/t`) instead of one that only names the room
- Knowledge: a `tech` shard (language models, chatbots, programming languages, operating systems, browsers, game engines, apps, social networks, software and technology companies, from Wikidata) is loaded when a conversation is about AI, programming or computers. Its `hot` titles (well-known language models and chatbots, recent ones first, at most 10) go into the recogniser's hints in their English spelling while it is loaded. Replayed with five such names: twelve "Cloud" became Claude, about five other words got worse
- Research recordings (format 2): every event has `now`; `asr` (confidence, unsure words, recognition time, `lagMs` from the end of the speech to the text), `tr`, `voice`, `voice-end` and the voice sent to others (`out-<lang>.s16`, 24 kHz) for everything this computer makes for others; `rx` from everybody who did not ask not to be recorded: each line as it reached them, with its translation and when text and voice arrived. The notices say so; "Don't record my voice" became "Don't record me"

### Fixed
- Somebody who came by a group's old link into its default voice channel was in the call as in a plain room: no picture button, pictures from others never arrived. The others' card names the group (`gn`), and the call offers "Join group"; after that pictures go both ways (`test/e2e/oldlink.mjs`)
- My own picture in a group is handed to anybody who proves membership, also before the group's member list has arrived

### Measured
- From the end of a browser speaker's speech to his translated voice on the desktop that did the work: median 0.58 s, slowest tenth 1.24 s (212 lines of a real call). Most of it is deciding that the sentence is over; not changed

## 0.4.9 – 2026-12-18

### Changed
- Group members and friends who are not in the call are no longer suggested to the recogniser (`LoreInput.people[].away`); the translator still gets their names. In a real call one of them came out of a short Korean "아…" from a browser user (docs/research/19-web-friend.md). Lent computers only ever had the people in the call

### Checked
- `test/e2e/huh.mjs`: a browser presses "didn't get that" three times and corrects its own words twice; everything said afterwards is still recognised and translated, no line stays half done (6/6). Joining a line with its neighbours makes them disappear from the screen, which may be what looked broken

## 0.4.8 – 2026-12-18

### Added
- Call transcripts, kept only if somebody chooses to: "Keep transcript" in the call, or Settings → Privacy for every call (off by default). Everybody in the call sees who keeps one (`rec` in `info`; earlier versions are not told, and the one who keeps it is shown their names). Lines as shown on screen with their translation, and typed messages, from what is still on screen when it is switched on. Desktop: one file per call in `records/`; browser: IndexedDB (database version 2). Never uploaded, not in the identity card. Readable after leaving and after a restart, from the home page, Settings and a strip after the call; copy, save as text, delete one or all (docs/research/18-steady-calls.md §3)
- "When to translate" (Settings → Languages, desktop): sooner (waits at pauses that may not be an end ×0.8) / auto (as before) / whole sentences (×1.6, +150 ms after a finished sentence, clauses sent ahead only when twice as long). On synthetic halves of sentences with a pause between them, whole sentences keeps 8, 7, 6 and 3 of 10 together at pauses of 0.5 to 1.4 s, where auto keeps 6, 3, 3 and 1, at about 160 ms more per sentence. Learning each speaker's pauses during a call was tried and dropped: it turned a speaker's switch into an undeclared language into an English translation in the four-person test (§4)
- Research recordings, offered to one identity only (a hash of its key in `renderer/research.ts`), desktop, off unless switched on in Settings and started in a call after a reminder to ask everyone first. Every voice on its own Opus track (as the recogniser hears it), the own microphone, everything played, and `events.jsonl` with every caption change, speaking, chat, people and plan, all on one clock, in `research/<date-time>/`. Everybody sees it (`ra`) and can keep their voice out (`nr`). Never uploaded (§5)
- Screen sharing writes every connection attempt to `logs/call.log` (desktop): when, how long, which kinds of addresses and round trip, and on failure what both sides gathered; the voice connection to each person beside it

### Changed
- Every computer does its own work (AGENTS.md principle 6). Falling behind no longer takes away `caps.speak` or the second voice's languages, and no longer marks a computer `busy`: captions carry what the voice cannot catch up with, the work stays. Only the owner's "other computers first" sets `busy` (docs/research/14-shared-compute.md)
- Helpers (0.4.8, `caps.stay`, used once everybody has it): a helper keeps its work when a stronger computer joins later (`caps.since`); among helpers the one that keeps the speech on one side of the border of mainland China comes first (`caps.zone`, from the time zone). Replaces the 0.4.0 hash spread, which moved speakers whenever a helper came or went
- Screen sharing: a connection that is not up within 6 s is made again (then 1.5 s longer each time), for as long as the viewer waits; a lost one after 5 s. Attempts are numbered (`n` in `ssdp`/`sice`), so a late answer of an earlier one cannot spoil the next. The picture is shown only once the connection is up, with "Connecting…" and "Trying again…" while it waits; no black picture first. An unanswered connection no longer blocks all later requests (the likely reason a second share never showed)

## 0.4.7 – 2026-12-18

### Added
- Pictures in groups and their channels, text and voice alike, on both clients: chosen, pasted or dropped, redrawn as WebP up to 1600 px and 200 KB. The message carries the picture's hash in its signature (`p`); the picture travels by the existing picture exchange, from its author or anybody in the group who has it. Earlier versions leave such messages out (docs/research/17-shared-real.md §3)
- "Translated by X's computer" says why this computer does not do it itself (models missing or starting, engine failed, no voice model for the language, graphics card busy or not used) and leads to the setting. Desktop: `logs/call.log` records who translates for whom and what each computer can do whenever it changes, never what was said

### Changed
- Knowledge: every spelling of a title is judged by itself, not only its main name. Short names must look like names in the sentence (a capital not only at its start, or in 《》), names from another language than the speaker's count only as everyday words do, films and series only in sentences about them, Japanese and Korean names only as whole words. "Hang on" was Sega's Hang-On (超級摩托車), "and" a film, "voy" Star Trek: Voyager; on 4,638 read sentences with the speaker's language plus Chinese and English loaded, titles matched 1,184 times before and once now, game names of a real call stay 15 of 24 (docs/research/16-lexicon.md §11)
- Screen sharing: the list of windows shows at once, its pictures follow (3.8 s → 0.5 s); viewers connect as soon as somebody shows something, without pictures or sound, so watching starts without a new connection (`swant.pre`, ignored by earlier versions)

## 0.4.6 – 2026-12-18

### Changed
- A title that is also an everyday word (`amb`) counts in a sentence about games when it is written like a name (capitalised, or in 《》 when it is two characters), and for 15 minutes after it was used. Films and series, short names and Thai names stay as before. From a real call about games: 10 of 24 names right without knowledge, 12 with 0.4.5, 15 now; no ordinary sentence of 4,638 read ones or of 43 game-chat traps picks up a title (docs/research/16-lexicon.md §10)
- Numbers match however they are written (命运二, Destiny Two, GTA VI), and the translator is shown the name as the knowledge writes it
- The collector keeps games with 8 Wikipedia languages instead of 12, and takes the mainland Chinese name (`zh-cn`) first

## 0.4.5 – 2026-12-18

### Changed
- Knowledge no longer bends everyday speech: a word that is also an everyday word (decided from the dictionary's own senses, and inflected forms: "cruda" is also raw) is explained only in phrases that show its slang sense ("ando bien crudo"), written by the curator (`Slang.c`). "La carne está cruda" stays raw meat (docs/research/16-lexicon.md §6)
- A computer lent to a friend's call gets the same knowledge as the people in it (`LendIo.known`, `provideKnown`)
- New expressions are looked for in Italian too, and come with equivalents in all thirteen languages

## 0.4.4 – 2026-12-18

### Added
- A second layer for the language knowledge (`server/lexicon/curate.ts`, `deepseek.ts`): DeepSeek with web search finds expressions in fashion now per language, place and topic (`fresh-<lang>[-<region>]`), each checked on two or more sites by the search service, and explains Wiktionary's slang in short Chinese (`Slang.z`), with equivalents in other languages (`Slang.e`). Only public words go out. A ledger prices every call; day and month limits, editable on `/admin`, stop it
- Words that are also everyday words (`amb`) are used only where the place names them
- `/admin` shows what the curator spent and sets its limits

## 0.4.3 – 2026-12-17

### Changed
- A pause that sounds unfinished is waited out longer before the piece is translated (`unsure`, `judgeMs`, longer `hangMs` and `brokenMs` in `segmenter.ts`), and the word list of unfinished endings knows Spanish, French, Italian, Portuguese and German articles and prepositions. Halves of one sentence translated apart lost their meaning in a real call (docs/research/15-real-talk.md)
- "Didn't get that" translates the line again together with what the same person said right before and after it, speaks it again and makes one line of them (`Interpreter.again`); a listener without models asks its helper with `redo`, which earlier versions already answer
- A newcomer who follows a voice channel link sees the call at once
- One voice per person through a call (`steady`, `listenVoice` in `interpreter.ts`): without a profile, a stand-in learned from what they said; lines without their own description no longer fall to the model's unconditioned voice, and descriptions far from the person (game sound, laughs) are ignored. A repeated line keeps its description
- Whom I recognise is checked again when somebody leaves and when my own abilities change (hold back, busy, stages); the new helper hears the sentence still being spoken from its start (`speechTail`); a browser speaker whom nobody answers reminds the call with its card, which every version since 0.3.0 answers
- "Replay" plays the sound of that line, not of the whole utterance (`markPiece`, `Line.parts`)
- The end-of-sentence word list ignores the full stop the recogniser writes wherever sound stops

### Added
- "Where you speak it" in Settings › Language (`me.from`, `from` in `info`, `whereFrom` in `lore.ts`): for Spanish, English, Portuguese, French, German and Italian, the translator is told where the speaker's slang comes from. Not given to the paid service
- Public language knowledge (`server/lexicon`, `src/shared/lexicon.ts`, `src/renderer/knowledge.ts`): the server collects names of games, films, series and anime in our languages from Wikidata and the Steam store, and regional and internet slang from Wiktionary, once a day (`justtalk-lexicon.timer`), and serves it under `/k/`. Calls pick the files the conversation needs (topic words, languages, `from`), fetched ahead of time and kept in IndexedDB; the engine uses them only where a sentence touches them: official names as fixed terms, slang as notes, named titles as recognition hints
- Explanations typed in a chat ("chela = beer", "pinche means damn", "摆烂的意思是…") become words of the place (`explained`, `learnFrom`); "didn't get that" tells the speaker how
- A word of the place given in the listener's script is used as its fixed translation ("星布谷地 = Starsand Valley")
- `test/engine/realtalk.ts` (a real call, replayed as text) and `test/engine/pauses.ts` (split sentences with pauses, synthetic speech)

## 0.4.2 – 2026-12-17

### Added
- Invitations into one channel (`roomInvite`/`appInvite` with `/v`, `/t`, `/v.<id>`; `acceptInvite`, `channelLink` in `app.ts`): a newcomer types a name and is a member of the group, in that channel; every channel menu copies its link. Older links work as before
- Calls say whose computer translates for me (`call.via`); with none, the strip says that talking and writing work as usual
- Operator page (`server/usage.ts`, `/admin`): people per day, week and month, returning, web or desktop; places, letters, pushes, visits, downloads, update checks; server health. Identities are kept as keyed hashes only; `USAGE=off` switches it off
- Licence texts beside the prebuilt programs (`native/bin/licenses`)

### Changed
- README: try it in the browser or download, how it works, Ko-fi and Star History

## 0.4.1 – 2026-12-17

### Added
- Mailboxes: kind 1059 in our own relays keeps a sealed copy of `dm` and `dmok` for 21 days (`relay/mailbox.mjs`, `Signal.mail`); a message for somebody offline arrives when they come back. A new state `stored` says so
- One identity on several devices at once (`otherDevice`, `syncOut`/`syncIn`, `mine` in `app.ts`): messages, friends, groups, profile and removals follow by mail to oneself; a call moves to the device that joined last; friends see the best ability of a person's devices (`dv` in `pres`); a device seen for the first time is announced; Settings › Identity lists the devices
- Recovery code (`newRecovery`, `recoverySk` in `crypto.ts`, `recover` in `app.ts`): its public half travels as `rk`; a move signed with it (kind 25054, `rv`) is accepted by friends without asking and retires the old key (`revoked`)
- Web push (`server/push.ts`, `src/web/sw.ts`): RFC 8291 and VAPID with Node's own crypto; letters tagged `push` are forwarded sealed and opened by the service worker
- Daily server backups (`server/backup.sh`, user timer), with a copy on a second disk
- The web version suggests the desktop program on Windows computers (`AppHint`, also in the "nobody can translate" strip)

### Changed
- Devices of one identity no longer stop each other (`dev` with `v: 2`); 0.4.0 devices still step aside for a newer one

## 0.4.0 – 2026-12-17

### Changed
- The product is called JustChat. Inner names stay: app id `app.justtalk.desktop`, the data folder (`main.ts` maps the new name back), `justtalk://` (`justchat://` is registered beside it), the package name and the repository
- Invitations are web addresses of justchat.party (`WEB_HOME`, `roomInvite` in `src/net/crypto.ts`); the browser offers to open the desktop program (`appInvite`)
- Several helpers share the work by speaker (rendezvous hash of speaker and helper in `assignee`, `src/net/plan.ts`), so each speaker is recognised once and the next one lands elsewhere. Only when every member announces `caps.spread`; with a 0.3.x peer present everybody keeps the old rule
- The own signalling relay `wss://justchat.party/relay` comes first in `DEFAULT_RELAYS`
- The desktop program asks justchat.party for short-lived TURN access (`homeIce` in `app.ts`), unless a relay of one's own is set
- Our own speech detector (`src/shared/vad.ts`) replaces sherpa-onnx-node in the desktop program; same decisions on 136 minutes of recordings (`bench/vadswap.ts`)

### Added
- "Other computers first" (`holdBack` setting, `caps.busy`): a provider is only used for others when nobody else can; its own seat shows how many people it translates for (`call.serving`)
- Connection check in the network settings (`src/net/netcheck.ts`): UDP, NAT mapping, IPv6, relay, signalling; a report without addresses
- Licence texts in the installer (`licenses/`) and on the page (`/licenses.txt`), built by `scripts/licenses.mjs`
- `server/root-setup.sh` (nginx site and certificate) and `server/turn-setup.sh` (coturn) for the miniPC, run once by its owner
- `test/e2e/capacity.mjs`: one computer with models, up to seven browsers without
- Downloads and the update feed on https://justchat.party/download/ (`server/downloads.ts`, `deploy.mjs --installer`); the update feed was GitHub before, which a private repository does not serve
- The own code is under the Apache License 2.0, © 2026 Hankawa (`LICENSE`, `NOTICE`); it was MIT

## 0.3.1 – 2026-12-17

### Changed
- Every voice channel behaves the same: a click joins it. The voice room every group has is a channel like the others (`VOICE`, `roomOf`, `chatOf` in `src/net/place.ts`) and has its own written conversation (messages with `c: 'voice'`)
- A voice channel shows what is said and what is typed in one timeline (`Timeline` in `src/renderer/ui/call.tsx`); what is said lives only as long as the call
- Groups, channels, people, messages and shared screens have menus at themselves: right click, long press, or the visible more button (`src/renderer/ui/menu.tsx`)
- The side panel of a group lists its members; everything else is in the group's menu and settings dialog (`src/renderer/ui/group.tsx`, `src/renderer/ui/people.tsx`)
- The call card at the top of the list became a bar at its bottom with the microphone, the translated voice, sharing and leaving
- Group calls are shown as their voice channel
- Support for 0.2.x ended early (`OLDEST` is 0.3.0), as decided by the owner

### Added
- Only for me: muting somebody, separate volumes for their own and their translated voice, blocking (`tune`, `blocked` in the settings)
- For those who manage a group: holding somebody back (`hush` record), asking somebody to leave a voice room (signed `kick`, `gkick`)
- A group from before 0.3.0 can be founded anew by one of its members; the others follow
- Presence in voice rooms says who has the microphone off and whether people are talking (`gin` with `m`, `a`)
- `test/e2e/groupui.mjs`: groups, channels, people, voice and text, also on a phone, only through the interface

### Fixed
- Removing members was only offered to provable founders behind a small pencil, so groups from before 0.3.0 could not remove anybody
- A new voice channel no longer switches the microphone on when it is created

## 0.3.0 – 2026-12-17

### Added
- Text channels and voice channels in groups; a founder who can be proven, administrators, removing somebody by moving the group to a new key (`src/net/place.ts`, `src/renderer/ui/channels.tsx`)
- Voice channels are always there. Alone or muted, nothing is recognised, translated or sent
- Showing windows and screens, with the sound of one program or of the computer without the call; several people at once, only encoded for those who watch and at their size (`src/net/screens.ts`, `src/main/screens.ts`). Pictures come from `native/capture`, 60 a second where Chromium manages 10 to 15
- Own volume for translated voices and for what is shown; the latter gets quieter while a translation is spoken
- Descriptions of channels and groups, and for short messages the two before, are used for translation; own words for recognition (`docs/research/11-context.md`)
- `min` in profiles and `vendor.oldest` in latest.yml: versions that can no longer work together say so and lead to the update (`src/shared/compat.ts`, `docs/PROTOCOL.md`)
- `scripts/verify.mjs` runs all combinations of clients and versions
- Browser version (`src/web`, `server`, `docs/WEB.md`): the same window without models, for computers, phones and tablets
- A computer can translate a call its owner is not part of (`src/renderer/lend.ts`); friends ask, the owner decides
- People without a recogniser get their own words back (`heard`), can correct them and have their voice learned
- Messages are translated by their author's computer when the receiver cannot (`trq`, `tra`)
- Optional hosted translation behind a gateway with invitation codes and spending limits (`server/cloud`); off without keys
- Invitations as web addresses, read by both versions
- Silero speech detection without a native library (`src/shared/vad.ts`); the desktop program still uses sherpa-onnx

### Changed
- A message is translated with the background of its own conversation, not of the call that happens to be going on
- A corrected word is remembered as one of the speaker's own instead of one of the group's
- Private notes, introductions and names of absent friends are no longer part of what a paid service would receive
- The identity card format is read and written by one implementation for both versions (`src/shared/card.ts`); files are unchanged

### Fixed
- A stream that had just been opened for somebody could be closed again because of an outdated list of abilities, so their translation was missing
- Rows in the settings were squeezed into each other when texts were long
- A friend entry with an impossible key kept presence messages from reaching the friends after it

### Compatibility
- Calls, messages, groups and identity cards work with 0.2.0 and later, also between those versions and browsers. Own captions, lending, message translation, channels and shared screens need 0.3.0. Earlier versions see the main conversation and the main voice room of a group.

## 0.2.2 – 2026-12-17

### Added
- Identity cards: an encrypted picture that restores identity, friends, groups, voice and chats; name cards for adding a friend
- One identity is active on one computer at a time; a leaked identity can be replaced, and friends confirm the new one
- Voices improve while their owner talks (`src/shared/voicebank.ts`)
- `bench/game.cjs`, `bench/load.ts` and `test/engine/flow.ts` measure the whole chain beside a stand-in game

### Changed
- Weights stay in plain graphics memory, where Windows does not move them out when a game needs space
- llama-server is built from source with `draft_text`, which verifies an earlier result instead of generating it again
- The translation model decides whether a sentence can end at a pause
- Silence is also noticed by loudness; the voice detector alone reports it 0.2 to 1 s late

### Fixed
- Descriptions of single sentences were sent to others for people who had neither recorded a voice nor agreed to share it
- Dialogs opened from the settings lost their margins

### Compatibility
- Calls, messages and friends work with 0.2.0 and 0.2.1. Older versions show a changed identity as an ordinary friend request.

## 0.2.1 – 2026-12-17

### Added
- Profiles: pictures, introduction, languages being learned, presence, do not disturb, private names for friends
- Group chat with signed messages that members pass on to those who were away; group pictures and names
- Russian, Indonesian, Thai and Vietnamese, with VoxCPM2 as an optional second voice model
- Interface in Russian, Indonesian, Thai and Vietnamese
- Updates from GitHub releases, notification area, desktop notifications; models are unloaded while waiting in the background
- Model files from friends when public sites are slow

### Changed
- New interface and icon
- Models are downloaded in verified pieces from Hugging Face and ModelScope at once; hf-mirror.com was removed because it only redirected
- Computers state the languages they can write and speak, instead of assuming that everybody has the same models
- Dubbing is switched off and on by the speed of real sentences instead of a single test

### Fixed
- A sentence stayed in "translating" when the computer working on it left
- The original voice stayed quiet although no translation was spoken

### Compatibility
- Calls, messages and friends work with 0.2.0 in the languages it knows. Data is upgraded in place and a copy is kept in `backups/`.

## 0.2.0 – 2026-12-16
- Qwen3-ASR for real conversation, names and background, corrections

## 0.1.0 – 2026-12-16
- First version
