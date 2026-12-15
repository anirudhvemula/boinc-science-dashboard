# Changelog
 
## 0.1.7 - 2026-12-15

- Refresh BOINC metadata before publishing reconnect snapshots and retry recent results on the next live poll after an error.
- Validate Gist IDs and commit settings only on success. Ignore stale push responses and release the scheduler on cancellation.
- Compare history timestamps as instants, order achievements by completion time, and reset credit baselines when the host or counter changes.
- Keep filters mounted, preserve task alerts during outages, and show overdue badges and zero-duration estimates.
- Keep minimize separate from close-to-tray, protect browser preview and zoom state, and correct Escape and display wake handling.
- Fix CPU parsing, merged progress, project accents, error badges, hardware cadence text, and stale viewer requests.

## 0.1.6 - 2026-12-15

- Count successful results only. Failed and aborted tasks remain visible with Hide reported enabled. Remove incorrect older completions when BOINC still supplies evidence of failure.
- Add dismissible Health Center alerts, CPU-aware stall checks, queue-based deadline estimates and opt-in deadline notifications.
- Use local calendar days, project-specific credit changes over up to 30 days and a shared registry for science, visuals and progression.
- Scale CPU benchmarks and GPU estimates by device counts. Sample hardware every 30 seconds in the background and update charts on incoming snapshots.
- Use scoped HTTP and HTTPS links, show opener errors and save desktop Impact PNGs through a native dialog.
- Add simulated browser data, stronger lint and configuration checks, and regression tests.

## 0.1.5 — 2026-12-15

- Set music volume to 20%. Minimizing pauses the track. Restoring resumes from the same position only if music was playing.

## 0.1.4 — 2026-12-15

- Embedded Technology Ambient by VelarioMusic for offline looping playback. The speaker pauses and resumes the track.

## 0.1.3 — 2026-12-15

- Control Room scrolls at large text sizes and lists every running task matching the filters.
- Navigation fits shorter windows, with the redundant sidebar caption and footer removed. Automatic scale compensates for the current WebView zoom.
- Added scalable fullscreen, restore, Zen, monitor and speaker icons. Connection labels now distinguish live, connecting and disconnected states.
- Enabling ambient sound in Settings starts playback immediately. A midrange chord replaces the bass-only signal. The header speaker resumes playback after restart.

## 0.1.2 — 2026-12-15

- Added Health Center and Deadline Monitor. Alerts use three consecutive failed reads, one minute without expected NVIDIA telemetry, or 15 minutes of continuous suspension or unchanged reported progress. A disconnected client stops contributing stale history.
- Statistics now includes independent project scales, a completion timeline, project comparisons and estimated efficiency. The power input is optional and applies only to estimated active time.
- Enabled Control Room by default and remember the local choice. Removed the blackout overlay and redundant Settings shortcut.
- Enabled native fullscreen permissions. Replaced the synchronous Windows display power broadcast with a single window request and wake input handling.
- Corrected BOINC run mode labels, fractional chart scales, remote destination updates and milestone sound playback.

## Earlier changes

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
