# BOINC Science Dashboard 0.1.8

Close the dashboard and run the x64 setup executable or the MSI. Use only one installer. BOINC Manager and the BOINC client can keep running.

## Layout changes

- Experiments uses a shorter banner, tighter card spacing and wrapping filter controls.
- Statistics places project charts side by side when space permits. The chart axes resize with the panel. Wide windows display all three insight panels in one row.
- Both views retain automatic scrolling for long lists, larger text and smaller windows.

## Verification

Tested the two React pages in headless Edge with synthetic data, including empty views and one, two and four projects. At 1440 × 960 and 1920 × 1080, the sample views with up to two projects and one task per project fit without scrollbars. Longer views scrolled vertically. Actual fit varies with the amount of data, window size and text scaling.
