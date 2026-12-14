# Changelog

## Unreleased

### Added

- Added live CPU utilization sampled locally with `sysinfo` and optional NVIDIA GPU utilization through NVML; exposed both readings in the Dashboard telemetry and Hardware page, while keeping BOINC peak FLOPS clearly separate from measured load.
- Added Rust-owned contribution history with import/export commands, hourly and change-triggered snapshots, and capped history retention.
- Added desktop notifications for hidden-window task completions and achievement milestones, plus optional start-at-login support.
- Added generated TypeScript bindings for Rust data models, Vitest coverage, ESLint with React hooks rules, and a GitHub Actions CI workflow.
- Expanded the BOINC RPC parser with typed CPU/GPU classification, CPU counts, task timing and memory fields, scheduler flags, report acknowledgements, and client suspend status.
- Added parsing and deduplication for recently reported results.
- Added a Rust background poller that continues while the window is hidden and saves contribution history to the application data directory.
- Added persistent local contribution history, Statistics and My Impact pages, and project science descriptions.
- Added single-instance behavior, close-to-tray preference, and window visibility events.
- Added animated task progress, loading indicators, a computing-wave graphic, and a more compact Dashboard layout.

### Changed

- Split the frontend into pages, components, hooks, context, and library modules; committed settings only on blur or connection test and validated RPC ports to `1–65535`.
- Improved task grouping and ordering, project-specific display metadata, application-aware project summaries, and history chart scaling for larger datasets.
- Configured Windows-only NSIS/MSI bundles, dark startup background, publisher metadata, and excluded the unverified MCM image from packaged assets.
- Corrected task status handling for queued, preempted, ready-to-report, and acknowledged results.
- Made CPU/GPU task counts exclusive and default blank BOINC resource descriptions to CPU.
- Added paginated task display and clearer runtime estimates for tasks that are not running.
- Tightened the production content security policy and added a dark startup background.
- Updated Windows installer build and project documentation.

### Build

- Verified `pnpm build`, `pnpm lint`, `pnpm test`, Rust tests, and Clippy.
- Built the Windows release executable and generated NSIS and MSI installers. Installers are unsigned.

## 0.1.0 — Initial MVP

- Added a Tauri 2 desktop shell with a React and TypeScript dashboard.
- Added a read-only, local BOINC GUI RPC connector with project and task views.
- Added connection settings, task sorting and filtering, and offline states.
- Added Rust XML parser and loopback validation unit tests.
- Added Hardware and Community placeholder pages.
