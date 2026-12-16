# Changelog

Release notes for users, in several languages, are in [release-notes](release-notes). This file is for developers.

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
