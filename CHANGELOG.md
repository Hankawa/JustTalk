# Changelog

Release notes for users, in several languages, are in [release-notes](release-notes). This file is for developers.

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
