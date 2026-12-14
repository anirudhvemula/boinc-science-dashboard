# BOINC Science Dashboard

A Windows desktop companion for an existing [BOINC](https://boinc.berkeley.edu/) installation. It gives volunteers a clear view of local tasks, projects, progress, and contribution history. The application uses [Tauri 2](https://v2.tauri.app/) with React, TypeScript, and a Rust backend.

The dashboard is read-only with respect to BOINC. It sends status requests to the local BOINC GUI RPC service and does not start, stop, suspend, or change BOINC work.

## Features

- Dashboard summary of attached projects, running tasks, queued tasks, and BOINC client status.
- Experiment view with task status, progress, CPU/GPU classification, time estimates, deadlines, and scheduling information when BOINC provides it.
- Per-project status summaries and science descriptions for supported projects.
- Statistics and My Impact pages for locally saved credit snapshots and observed task completions.
- Tray support, single-instance launch behavior, and background polling while the dashboard window is hidden.
- Local contribution history saved in the application data directory as `history.json`.
- Text-size and motion preferences, plus an option to close the window to the system tray.

The Hardware and Community pages are informational placeholders; system-wide utilization, FLOPS, and community rankings are not currently provided.

## Requirements

The initial supported and packaged target is Windows 10/11.

- Node.js 22 or later
- pnpm 11
- Rust stable with the `x86_64-pc-windows-msvc` target
- Microsoft C++ Build Tools with **Desktop development with C++**
- Microsoft Edge WebView2 Runtime
- A running BOINC Core Client; BOINC Manager does not need to be open

See the [Tauri Windows prerequisites](https://v2.tauri.app/start/prerequisites/) for the native build tools.

## Run in development

From the repository root:

```powershell
pnpm install
pnpm tauri dev
```

To run only the web interface in a browser:

```powershell
pnpm dev
```

The browser preview does not connect to BOINC; BOINC RPC access is provided by the Tauri Rust backend.

## Build

Build and type-check the frontend:

```powershell
pnpm build
```

Build the Windows desktop app and installers:

```powershell
pnpm tauri build
```

The release build creates a standalone executable and Windows installers under:

```text
src-tauri/target/release/boinc-science-dashboard.exe
src-tauri/target/release/bundle/msi/
src-tauri/target/release/bundle/nsis/
```

Build the Rust parser tests with:

```powershell
pnpm test:backend
```

## BOINC connection and privacy

The app accepts only loopback addresses (`localhost`, `127.0.0.1`, or `::1`). With the port left on Auto, it checks standard BOINC `cc_config.xml` locations and then tries port `31416`. Enter a custom GUI RPC port in **Settings** if your client uses one.

The Rust backend reads project status, live results, recent reported results, and client status using BOINC GUI RPC. It classifies resources and parses status fields from the XML reply. Recent reported results are retained by BOINC for about an hour; the app polls this feed while it is running, including when its window is hidden.

BOINC GUI RPC data stays on the computer. The app connects only to the local client, does not read or store `gui_rpc_auth.cfg` credentials, and does not send task or contribution data to a remote service.

## Local history

The Rust background poller records project credit snapshots and task completion observations in `history.json` under Tauri's application data directory. Writes use a temporary file before replacing the saved history. The history remains on this device unless a user exports it.

History starts when the app first observes the client. It cannot reconstruct results or credit changes that happened before tracking began. If the app is fully quit long enough for BOINC's recent-results feed to expire, some completions may not be observed.

Credit values come from BOINC project status. Host credit is associated with this computer; account credit can include the volunteer's other hosts for that project. Locally observed completion events are separate from project credit and do not measure scientific discoveries.

## Project structure

- `src/` — React and TypeScript interface, task and project views, and local history handling.
- `src-tauri/src/rpc.rs` — loopback connection, BOINC GUI RPC framing, and XML parsing.
- `src-tauri/src/lib.rs` — Tauri commands, tray behavior, polling, and persistent history.
- `src-tauri/capabilities/` — permissions granted to the application window.
- `src-tauri/icons/` — desktop application icons.
- `public/` — static frontend assets.

Do not commit generated build output such as `node_modules/`, `dist/`, or `src-tauri/target/`. Keep BOINC data files and credentials out of the repository.
