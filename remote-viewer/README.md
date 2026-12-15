# BOINC Remote Status viewer

This folder is a standalone static website for viewing the dashboard's `boinc-status.json` GitHub Gist. It does not need a server, build step, API key, or BOINC RPC access.

## Publish

- **Vercel:** Import the repository, set the root directory to `remote-viewer`, and deploy it as a static site. No build command is needed; use `.` as the output directory if prompted.
- **GitHub Pages:** Publish the contents of this folder as the Pages artifact (or copy them into the directory your Pages workflow publishes). No build command is needed.

## Open a status page

Paste a Gist URL or ID into the viewer. To share a direct link, add the ID as a query parameter:

```text
https://your-viewer.example/?gist=GIST_ID
```

The viewer polls GitHub's Gist API every five minutes. It works with a public Gist or a secret (unlisted) Gist containing `boinc-status.json`; it never asks for or stores a GitHub token. Secret Gists are not access-controlled, so anyone who gets the Gist ID or viewer link can read the snapshot.
