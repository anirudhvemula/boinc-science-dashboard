# Changelog

## Unreleased

### Added

- Expanded the BOINC RPC parser with typed CPU/GPU classification, CPU counts, task timing and memory fields, scheduler flags, report acknowledgements, and client suspend status.
- Added parsing and deduplication for recently reported results.
- Added a Rust background poller that continues while the window is hidden and saves contribution history to the application data directory.
- Added persistent local contribution history, Statistics and My Impact pages, and project science descriptions.
- Added single-instance behavior, close-to-tray preference, and window visibility events.
- Added animated task progress, loading indicators, a computing-wave graphic, and a more compact Dashboard layout.

### Changed

- Corrected task status handling for queued, preempted, ready-to-report, and acknowledged results.
- Made CPU/GPU task counts exclusive and default blank BOINC resource descriptions to CPU.
- Added paginated task display and clearer runtime estimates for tasks that are not running.
- Tightened the production content security policy and added a dark startup background.
- Updated Windows installer build and project documentation.

### Build

- Verified the frontend build with `pnpm build`.
- Built the Windows release executable, MSI installer, and NSIS installer with `pnpm tauri build`.

## 0.1.0 — Initial MVP

- Added a Tauri 2 desktop shell with a React and TypeScript dashboard.
- Added a read-only, local BOINC GUI RPC connector with project and task views.
- Added connection settings, task sorting and filtering, and offline states.
- Added Rust XML parser and loopback validation unit tests.
- Added Hardware and Community placeholder pages.
