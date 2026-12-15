# BOINC Science Dashboard 0.1.7 for Windows x64

Use either the WiX setup EXE or the MSI. The setup EXE contains the same MSI. Both packages are unsigned. The dashboard includes the ambient music. The full source, lockfiles and static viewer are under source/. The source tree includes the Windows CI build for NSIS and MSI.

## Automated checks

- 35 frontend tests and 27 Rust tests passed.
- TypeScript, ESLint, Vite production build, Rust formatting and Clippy with warnings denied passed.
- Package verification compares the extracted application and nested MSI with the release binary and standalone MSI by SHA-256. Windows Installer ICE validation was skipped because the installer service was unavailable in the build environment.

## Manual checks for a Windows desktop with BOINC

These scenarios require a desktop session and were not run as part of the automated checks.

1. Open the dashboard before starting BOINC. Confirm the Health Center stays in the waiting state. Start BOINC and check project labels, host and client version against BOINC Manager. Check recent results if the client has any.
2. Disconnect and reconnect BOINC. Confirm project and recent results refresh immediately on the next successful poll. Check that a failed recent-results call leaves the live dashboard connected.
3. In Settings enter a Gist URL in the ID field. Enabling should fail with the inputs editable. Check Escape closes the preview without exiting fullscreen. Use a test Gist only if you intend to send telemetry. Turning off prevents late status updates but cannot recall an HTTP request already sent.
4. Use the keyboard to change filters on Dashboard and Experiments. Check focus stays on the selector. Exit wallboard using Escape.
5. Minimize and restore with ambient music playing. Confirm audio pauses and resumes. With close-to-tray enabled, check that closing hides the window while minimizing leaves it in the taskbar.
6. Turn off the monitor, wake it from another window and return. Verify the first click works.
