import { ExternalLink } from "../components/Shared";
import { isTauri } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { useSettingsContext } from "../context/SettingsContext";
import { fontScaleOptions, numberFormatOptions } from "../lib/settings";

export function SettingsPage() {
  const {
    port, error, fontScale, motionMode, milestoneSound, desktopNotifications, closeToTray,
    closeBehaviorError, notificationError, autostart, autostartError, onPort, onCommitPort,
    onRefresh, onFontScale, onMotionMode, onMilestoneSound, onDesktopNotifications,
    onCloseToTray, onAutostart, numberFormat, ambientSound, remoteTelemetry, remotePending, remoteEndpoint,
    remoteToken, remoteError, remotePreview, remoteStatus, onNumberFormat, onAmbientSound,
    onRemoteTelemetry, onRemoteEndpoint, onRemoteToken, onRemotePreview, remoteDestination,
    remoteGistId, remoteGistPublic, remoteIntervalMinutes, onRemoteDestination,
    onRemoteGistId, onRemoteGistPublic, onRemoteIntervalMinutes,
  } = useSettingsContext();
  const [previewOpen, setPreviewOpen] = useState(false);
  useEffect(() => {
    if (!previewOpen) return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setPreviewOpen(false);
    };
    window.addEventListener("keydown", close, true);
    return () => window.removeEventListener("keydown", close, true);
  }, [previewOpen]);

  return <div className="page-wrap inner-page">
    <section className="page-intro"><div className="eyebrow"><span className="eyebrow-line" /> DISPLAY & CONNECTION</div><h1>Settings</h1></section>
    <section className="settings-panel">
      <div className="settings-panel-heading"><span className="settings-shield"><LockIcon /></span><div><h2>BOINC connection</h2><p>Local-only access · read-only RPC</p></div></div>
      <div className="settings-fields">
        <div className="field-label">CLIENT ADDRESS<span>BOINC GUI RPC accepts local connections only</span><div className="fixed-client-address">127.0.0.1 · this computer</div></div>
        <label className="field-label">GUI RPC PORT<span>Leave blank to detect from BOINC configuration</span><input value={port} onChange={(event) => onPort(event.target.value.replace(/\D/g, "").slice(0, 5))} onBlur={onCommitPort} placeholder="Auto detect (usually 31416)" inputMode="numeric" maxLength={5} /></label>
      </div>
      <div className="settings-foot"><p>Only localhost addresses are accepted. Read-only status operations do not send or store your BOINC GUI RPC password.</p><button className="primary-button" onClick={onRefresh}><RefreshIcon /> Test connection</button></div>
      {error && <div className="settings-error"><span>!</span>{error}</div>}
    </section>
    <section className="settings-panel display-settings">
      <div className="settings-panel-heading"><span className="settings-shield">Aa</span><div><h2>Display and motion</h2><p>Saved on this device · applies immediately</p></div></div>
      <div className="settings-fields display-fields">
        <label className="field-label">FONT SIZE<span>Saved on this device · higher sizes may require scrolling</span><select value={fontScale} onChange={(event) => onFontScale(event.target.value as typeof fontScale)}>{fontScaleOptions.map((option) => <option key={option.value} value={option.value}>{option.value === "auto" ? "Auto" : `Text ${option.label}`}</option>)}</select></label>
        <label className="field-label">MOTION<span>System follows your operating-system preference</span><select value={motionMode} onChange={(event) => onMotionMode(event.target.value as typeof motionMode)}><option value="system">System preference</option><option value="reduced">Reduced motion</option><option value="full">Full motion</option></select></label>
        <label className="field-label">NUMBER FORMAT<span>Credit counters and large totals</span><select value={numberFormat} onChange={(event) => onNumberFormat(event.target.value as typeof numberFormat)}>{numberFormatOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
      </div>
      <label className="sound-option"><input type="checkbox" checked={milestoneSound} onChange={(event) => onMilestoneSound(event.target.checked)} /><span><strong>Milestone sound</strong><small>Optional short tone when a locally tracked completion milestone is reached. Muted by default.</small></span><em>{milestoneSound ? "ON" : "MUTED"}</em></label>
      <label className="sound-option"><input type="checkbox" checked={ambientSound} onChange={(event) => onAmbientSound(event.target.checked)} /><span><strong>Ambient music</strong><small>Technology Ambient by VelarioMusic plays on a loop offline. Use the speaker to pause or resume. After reopening, press play to start.</small></span><em>{ambientSound ? "ENABLED" : "MUTED"}</em></label>
      {isTauri() && <label className="sound-option"><input type="checkbox" checked={desktopNotifications} onChange={(event) => void onDesktopNotifications(event.target.checked)} /><span><strong>Desktop notifications</strong><small>Notify while hidden when BOINC completes a task or a contribution milestone is reached.</small></span><em>{desktopNotifications ? "ON" : "OFF"}</em></label>}
      {isTauri() && <label className="sound-option"><input type="checkbox" checked={autostart} onChange={(event) => void onAutostart(event.target.checked)} /><span><strong>Start at login</strong><small>Launch the dashboard automatically when you sign in to Windows.</small></span><em>{autostart ? "ON" : "OFF"}</em></label>}
      {isTauri() && <label className="sound-option"><input type="checkbox" checked={closeToTray} onChange={(event) => onCloseToTray(event.target.checked)} /><span><strong>Close button hides to tray</strong><small>Keep BOINC monitoring in the background when the window closes.</small></span><em>{closeToTray ? "HIDE TO TRAY" : "EXIT APP"}</em></label>}
      {closeBehaviorError && <div className="settings-error"><span>!</span>{closeBehaviorError}</div>}
      {notificationError && <div className="settings-error"><span>!</span>{notificationError}</div>}
      {autostartError && <div className="settings-error"><span>!</span>{autostartError}</div>}
    </section>
    {isTauri() && <section className="settings-panel remote-settings">
      <div className="settings-panel-heading"><span className="settings-shield">↗</span><div><h2>Remote telemetry</h2><p>Optional push · read-only snapshot · disabled by default</p></div></div>
      <div className="settings-fields remote-fields">
        <label className="field-label">DESTINATION<span>Push from the Rust backend</span><select value={remoteDestination} onChange={(event) => onRemoteDestination(event.target.value)} disabled={remoteTelemetry || remotePending}><option value="github-gist">GitHub Gist · static dashboard</option><option value="https">Custom HTTPS endpoint</option></select></label>
        {remoteDestination === "https" ? <label className="field-label">HTTPS INGEST ENDPOINT<span>Turn remote telemetry off before changing the destination</span><input value={remoteEndpoint} onChange={(event) => onRemoteEndpoint(event.target.value)} placeholder="https://example.com/api/ingest" inputMode="url" disabled={remoteTelemetry || remotePending} /></label> : <label className="field-label">GITHUB GIST ID<span>Leave blank to create one on the first push</span><input value={remoteGistId} onChange={(event) => onRemoteGistId(event.target.value.trim())} placeholder="Existing Gist ID · optional" disabled={remoteTelemetry || remotePending} /></label>}
        <label className="field-label">{remoteDestination === "github-gist" ? "GITHUB TOKEN" : "BEARER TOKEN"}<span>{remoteDestination === "github-gist" ? "Classic gist scope or fine-grained Gists: write · kept in memory for this session" : "Kept in memory for this app session"}</span><input type="password" value={remoteToken} onChange={(event) => onRemoteToken(event.target.value)} placeholder={remoteDestination === "github-gist" ? "GitHub personal access token" : "Ingest bearer token"} autoComplete="off" disabled={remoteTelemetry || remotePending} /></label>
        <label className="field-label">UPDATE FREQUENCY<span>First push happens when you enable telemetry</span><select value={remoteIntervalMinutes} onChange={(event) => onRemoteIntervalMinutes(event.target.value)} disabled={remoteTelemetry || remotePending}><option value="5">Every 5 minutes</option><option value="10">Every 10 minutes</option></select></label>
      </div>
      {remoteDestination === "github-gist" && <label className="sound-option"><input type="checkbox" checked={remoteGistPublic} onChange={(event) => onRemoteGistPublic(event.target.checked)} disabled={remoteTelemetry || remotePending || Boolean(remoteGistId.trim())} /><span><strong>Make a new Gist public</strong><small>Public Gists expose your project names and credit totals in searches. Secret Gists are unlisted but readable by anyone with the URL or ID, including the static viewer. A public Gist cannot be made secret later.</small></span><em>{remoteGistPublic ? "PUBLIC" : "SECRET"}</em></label>}
      <label className="sound-option"><input type="checkbox" checked={remoteTelemetry} disabled={remotePending} onChange={(event) => onRemoteTelemetry(event.target.checked)} /><span><strong>{remoteDestination === "github-gist" ? "Push boinc-status.json to GitHub Gist" : "Send sanitized remote snapshot"}</strong><small>Only project names, task counts, mean progress, host credit and local CPU/GPU utilization are included. No host name, address, task IDs, file paths, or BOINC password.</small></span><em>{remoteTelemetry ? "ON" : "OFF"}</em></label>
      <div className="remote-actions"><button className="secondary-button" onClick={() => { onRemotePreview(); setPreviewOpen(true); }}>Preview outgoing JSON</button>{remoteDestination === "github-gist" && remoteGistId && <ExternalLink className="gist-link" href={`https://gist.github.com/${encodeURIComponent(remoteGistId)}`}>Open Gist</ExternalLink>}<span>{remoteStatus ?? "The token stays in memory and is cleared when the app closes."}</span></div>
      {remoteError && <div className="settings-error"><span>!</span>{remoteError}</div>}
    </section>}
    <div className="settings-information"><span className="info-icon">i</span><p><strong>Automatic port detection</strong><br />The app checks the standard BOINC <code>cc_config.xml</code> paths and then the usual port 31416. If your client uses a custom data directory or port, enter the port above.</p></div>
    {previewOpen && <div className="remote-preview-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setPreviewOpen(false); }}><section className="remote-preview-dialog" role="dialog" aria-modal="true" aria-labelledby="remote-preview-title"><div className="section-heading-row"><div><div className="eyebrow small"><span className="eyebrow-line" /> PRIVACY PREVIEW</div><h2 id="remote-preview-title">Outgoing snapshot</h2></div><button className="icon-button" onClick={() => setPreviewOpen(false)} aria-label="Close preview">×</button></div><p>This shows the outgoing JSON fields. The capture time is refreshed each time the snapshot is pushed, every 5 or 10 minutes. The token is sent in the authorization header and is not shown here.</p><pre>{remotePreview ?? "Connect to BOINC to build a preview."}</pre><button className="primary-button" onClick={() => setPreviewOpen(false)}>Done</button></section></div>}
  </div>;
}

function LockIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 1 1 8 0v3m-4 4v3" /></svg>;
}

function RefreshIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5" /><path d="M5.6 9A7 7 0 0 1 18 6.5L20 12M4 12l2 5.5A7 7 0 0 0 18.4 15" /></svg>;
}
