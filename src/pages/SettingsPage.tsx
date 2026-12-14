import { isTauri } from "@tauri-apps/api/core";
import { useSettingsContext } from "../context/SettingsContext";
import { fontScaleOptions } from "../lib/settings";

export function SettingsPage() {
  const {
    port, error, fontScale, motionMode, milestoneSound, desktopNotifications, closeToTray,
    closeBehaviorError, notificationError, autostart, autostartError, onPort, onCommitPort,
    onRefresh, onFontScale, onMotionMode, onMilestoneSound, onDesktopNotifications,
    onCloseToTray, onAutostart,
  } = useSettingsContext();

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
        <label className="field-label">FONT SIZE<span>Saved on this device · higher sizes may require scrolling</span><select value={fontScale} onChange={(event) => onFontScale(event.target.value)}>{fontScaleOptions.map((option) => <option key={option.value} value={option.value}>{option.value === "auto" ? "Auto" : `Text ${option.label}`}</option>)}</select></label>
        <label className="field-label">MOTION<span>System follows your operating-system preference</span><select value={motionMode} onChange={(event) => onMotionMode(event.target.value)}><option value="system">System preference</option><option value="reduced">Reduced motion</option><option value="full">Full motion</option></select></label>
      </div>
      <label className="sound-option"><input type="checkbox" checked={milestoneSound} onChange={(event) => onMilestoneSound(event.target.checked)} /><span><strong>Milestone sound</strong><small>Optional short tone when a locally tracked completion milestone is reached. Muted by default.</small></span><em>{milestoneSound ? "ON" : "MUTED"}</em></label>
      {isTauri() && <label className="sound-option"><input type="checkbox" checked={desktopNotifications} onChange={(event) => void onDesktopNotifications(event.target.checked)} /><span><strong>Desktop notifications</strong><small>Notify while hidden when BOINC completes a task or a contribution milestone is reached.</small></span><em>{desktopNotifications ? "ON" : "OFF"}</em></label>}
      {isTauri() && <label className="sound-option"><input type="checkbox" checked={autostart} onChange={(event) => void onAutostart(event.target.checked)} /><span><strong>Start at login</strong><small>Launch the dashboard automatically when you sign in to Windows.</small></span><em>{autostart ? "ON" : "OFF"}</em></label>}
      <label className="sound-option"><input type="checkbox" checked={closeToTray} onChange={(event) => onCloseToTray(event.target.checked)} /><span><strong>Close button hides to tray</strong><small>Keep BOINC monitoring in the background when the window closes.</small></span><em>{closeToTray ? "HIDE TO TRAY" : "EXIT APP"}</em></label>
      {closeBehaviorError && <div className="settings-error"><span>!</span>{closeBehaviorError}</div>}
      {notificationError && <div className="settings-error"><span>!</span>{notificationError}</div>}
      {autostartError && <div className="settings-error"><span>!</span>{autostartError}</div>}
    </section>
    <div className="settings-information"><span className="info-icon">i</span><p><strong>Automatic port detection</strong><br />The app checks the standard BOINC <code>cc_config.xml</code> paths and then the usual port 31416. If your client uses a custom data directory or port, enter the port above.</p></div>
  </div>;
}

function LockIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 1 1 8 0v3m-4 4v3" /></svg>;
}

function RefreshIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5" /><path d="M5.6 9A7 7 0 0 1 18 6.5L20 12M4 12l2 5.5A7 7 0 0 0 18.4 15" /></svg>;
}
