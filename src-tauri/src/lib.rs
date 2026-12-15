mod rpc;

use nvml_wrapper::Nvml;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use sysinfo::System;
use ts_rs::TS;

struct CloseToTray(AtomicBool);
struct MonitorTarget(Mutex<(String, Option<u16>)>);
struct HistoryStore(Mutex<Value>);
struct SnapshotSequence(std::sync::atomic::AtomicU64);
struct HardwareTelemetryState(Mutex<HardwareTelemetry>);
struct RemoteTelemetryState(Mutex<RemoteTelemetryRuntime>);

#[derive(Clone, PartialEq, Eq)]
struct RemotePushConfig {
    destination: String,
    endpoint: String,
    token: String,
    gist_id: Option<String>,
    public_gist: bool,
    interval: Duration,
}

struct RemoteTelemetryRuntime {
    config: Option<RemotePushConfig>,
    latest_snapshot: Option<RemoteTelemetryInput>,
    next_push: Instant,
    generation: u64,
    in_flight: bool,
    waiting_for_boinc: bool,
}

impl Default for RemoteTelemetryRuntime {
    fn default() -> Self {
        Self {
            config: None,
            latest_snapshot: None,
            next_push: Instant::now(),
            generation: 0,
            in_flight: false,
            waiting_for_boinc: false,
        }
    }
}

enum RemotePushDecision {
    Idle,
    WaitingForBoinc,
    Push(RemotePushConfig, RemoteTelemetryInput),
}

impl RemoteTelemetryRuntime {
    fn record_snapshot(&mut self, snapshot: RemoteTelemetryInput, now: Instant) {
        self.latest_snapshot = Some(snapshot);
        if self.waiting_for_boinc {
            self.waiting_for_boinc = false;
            self.next_push = now;
        }
    }

    fn take_due_push(&mut self, now: Instant) -> RemotePushDecision {
        if self.in_flight || now < self.next_push {
            return RemotePushDecision::Idle;
        }
        let Some(config) = self.config.clone() else {
            return RemotePushDecision::Idle;
        };
        let Some(snapshot) = self.latest_snapshot.clone() else {
            self.next_push = now + Duration::from_secs(5);
            if self.waiting_for_boinc {
                return RemotePushDecision::Idle;
            }
            self.waiting_for_boinc = true;
            return RemotePushDecision::WaitingForBoinc;
        };
        self.in_flight = true;
        self.waiting_for_boinc = false;
        self.next_push = now + config.interval;
        RemotePushDecision::Push(config, snapshot)
    }
}

#[derive(Debug, Default, Serialize, Clone, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
struct HardwareTelemetry {
    cpu_usage_percent: Option<f32>,
    nvidia_gpu_usage_percent: Option<f32>,
}

#[derive(Debug, Serialize, Clone, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
struct DashboardSnapshot {
    #[ts(type = "number")]
    sequence: u64,
    endpoint: String,
    client_version: Option<String>,
    projects: Vec<rpc::ProjectData>,
    tasks: Vec<rpc::Task>,
    client_status: Option<rpc::ClientStatus>,
    host_info: Option<rpc::HostInfo>,
    hardware_telemetry: HardwareTelemetry,
}

#[tauri::command]
async fn refresh_dashboard(
    host: Option<String>,
    port: Option<u16>,
    app: tauri::AppHandle,
) -> Result<DashboardSnapshot, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let data = rpc::fetch_dashboard(host.as_deref(), port)?;
        Ok(DashboardSnapshot {
            sequence: next_snapshot_sequence(&app),
            endpoint: data.endpoint,
            client_version: data.client_version,
            projects: data.projects,
            tasks: data.tasks,
            client_status: data.client_status,
            host_info: data.host_info,
            hardware_telemetry: current_hardware_telemetry(&app),
        })
    })
    .await
    .map_err(|error| format!("Dashboard refresh stopped: {error}"))?
}

#[tauri::command]
fn get_history(state: tauri::State<'_, HistoryStore>) -> Result<Value, String> {
    state
        .0
        .lock()
        .map(|history| history.clone())
        .map_err(|error| format!("Could not read saved history: {error}"))
}

#[tauri::command]
fn import_history(
    history: Value,
    app: tauri::AppHandle,
    state: tauri::State<'_, HistoryStore>,
) -> Result<Value, String> {
    let mut saved = state
        .0
        .lock()
        .map_err(|error| format!("Could not update saved history: {error}"))?;
    let merged = merge_history(&saved, &history);
    persist_history(&app, &merged)?;
    *saved = merged.clone();
    Ok(merged)
}

#[tauri::command]
fn export_impact_png(path: String, bytes: Vec<u8>) -> Result<(), String> {
    if !path.to_ascii_lowercase().ends_with(".png")
        || !bytes.starts_with(b"\x89PNG\r\n\x1a\n")
        || bytes.len() > 10_000_000
    {
        return Err("Expected a PNG file under 10 MB.".into());
    }
    std::fs::write(path, bytes).map_err(|err| format!("Could not save PNG: {err}"))
}

#[tauri::command]
fn export_history(path: String, state: tauri::State<'_, HistoryStore>) -> Result<(), String> {
    let saved = state
        .0
        .lock()
        .map_err(|error| format!("Could not read saved history: {error}"))?;
    let bytes = serde_json::to_vec_pretty(&*saved)
        .map_err(|error| format!("Could not encode contribution history: {error}"))?;
    std::fs::write(path, bytes)
        .map_err(|error| format!("Could not save contribution history: {error}"))
}

#[tauri::command]
fn build_remote_snapshot(snapshot: RemoteTelemetryInput) -> Value {
    sanitize_remote_snapshot(snapshot)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RemoteSettings {
    enabled: bool,
    destination: String,
    endpoint: String,
    token: String,
    gist_id: Option<String>,
    public_gist: bool,
    interval_minutes: u64,
}

#[tauri::command]
fn configure_remote_telemetry(
    settings: RemoteSettings,
    state: tauri::State<'_, RemoteTelemetryState>,
) -> Result<u64, String> {
    let mut runtime = state
        .0
        .lock()
        .map_err(|_| "Could not update remote telemetry settings.".to_owned())?;
    apply_remote_settings(&mut runtime, settings)
}

fn apply_remote_settings(
    runtime: &mut RemoteTelemetryRuntime,
    settings: RemoteSettings,
) -> Result<u64, String> {
    let RemoteSettings {
        enabled,
        destination,
        endpoint,
        token,
        gist_id,
        public_gist,
        interval_minutes,
    } = settings;
    let gist_id = gist_id.filter(|id| !id.trim().is_empty());
    let config = if enabled {
        if token.trim().is_empty() {
            return Err("Enter a token before enabling remote telemetry.".to_owned());
        }
        if interval_minutes != 5 && interval_minutes != 10 {
            return Err("Remote telemetry can update every 5 or 10 minutes.".to_owned());
        }
        match destination.as_str() {
            "github-gist" => {
                if let Some(id) = gist_id.as_deref() {
                    validate_gist_id(id)?;
                }
            }
            "https" => {
                validate_https_endpoint(&endpoint)?;
            }
            _ => return Err("Choose GitHub Gist or an HTTPS endpoint.".to_owned()),
        }
        Some(RemotePushConfig {
            destination,
            endpoint: endpoint.trim().to_owned(),
            token: token.trim().to_owned(),
            gist_id: gist_id
                .map(|id| id.trim().to_owned())
                .filter(|id| !id.is_empty()),
            public_gist,
            interval: Duration::from_secs(interval_minutes * 60),
        })
    } else {
        None
    };
    if runtime.config != config {
        runtime.generation = runtime.generation.wrapping_add(1);
        runtime.next_push = Instant::now();
        runtime.waiting_for_boinc = false;
    }
    runtime.config = config;
    Ok(runtime.generation)
}

fn sanitize_remote_snapshot(snapshot: RemoteTelemetryInput) -> Value {
    let projects = snapshot
        .projects
        .iter()
        .map(|project| {
            let tasks = snapshot
                .tasks
                .iter()
                .filter(|task| task.project_url.as_str() == project.url.as_str())
                .collect::<Vec<_>>();
            let active_task_count = tasks.iter().filter(|task| task.is_active()).count();
            let progress_values = tasks
                .iter()
                .filter_map(|task| task.progress)
                .filter(|value| value.is_finite())
                .collect::<Vec<_>>();
            let mean_progress_percent = if progress_values.is_empty() {
                None
            } else {
                Some(
                    (progress_values.iter().sum::<f64>() / progress_values.len() as f64 * 100.0)
                        .clamp(0.0, 100.0),
                )
            };
            json!({
                "name": project.name,
                "taskCount": tasks.len(),
                "activeTaskCount": active_task_count,
                "meanProgressPercent": mean_progress_percent,
                "hostCredit": project.host_total_credit,
            })
        })
        .collect::<Vec<_>>();
    let credit_values = snapshot
        .projects
        .iter()
        .filter_map(|project| project.host_total_credit)
        .filter(|value| value.is_finite())
        .collect::<Vec<_>>();
    let host_credit = if credit_values.is_empty() {
        None
    } else {
        Some(credit_values.iter().copied().sum::<f64>())
    };
    json!({
        "schemaVersion": 1,
        "capturedAt": current_iso8601(),
        "projects": projects,
        "taskCount": snapshot.tasks.len(),
        "activeTaskCount": snapshot.tasks.iter().filter(|task| task.is_active()).count(),
        "hostCredit": host_credit,
        "cpuUsagePercent": snapshot.hardware_telemetry.cpu_usage_percent,
        "gpuUsagePercent": snapshot.hardware_telemetry.nvidia_gpu_usage_percent,
    })
}

async fn push_remote_snapshot_inner(
    snapshot: RemoteTelemetryInput,
    endpoint: String,
    token: String,
) -> Result<(), String> {
    let endpoint = validate_https_endpoint(&endpoint)?;
    if token.trim().is_empty() {
        return Err("Enter a bearer token before sending remote telemetry.".to_owned());
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| "Could not prepare the remote telemetry connection.".to_owned())?;
    let response = client
        .post(endpoint)
        .bearer_auth(token.trim())
        .json(&sanitize_remote_snapshot(snapshot))
        .send()
        .await
        .map_err(|_| "Could not send the remote telemetry snapshot.".to_owned())?;
    if !response.status().is_success() {
        return Err(format!(
            "The remote endpoint returned HTTP {}.",
            response.status().as_u16()
        ));
    }
    Ok(())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct GistPushResult {
    gist_id: String,
    html_url: String,
}

#[derive(Debug, Deserialize)]
struct GistResponse {
    id: String,
    html_url: String,
}

async fn push_gist_snapshot_inner(
    snapshot: RemoteTelemetryInput,
    token: String,
    gist_id: Option<String>,
    public_gist: bool,
) -> Result<GistPushResult, String> {
    if token.trim().is_empty() {
        return Err("Enter a GitHub token before sending remote telemetry.".to_owned());
    }
    if let Some(id) = gist_id.as_deref() {
        validate_gist_id(id)?;
    }

    let payload = build_gist_payload(snapshot, gist_id.is_none().then_some(public_gist))?;
    let url = if let Some(id) = gist_id.as_deref() {
        format!("https://api.github.com/gists/{}", id.trim())
    } else {
        "https://api.github.com/gists".to_owned()
    };
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent("BOINC-Science-Dashboard")
        .build()
        .map_err(|_| "Could not prepare the GitHub Gist connection.".to_owned())?;
    let request = if gist_id.is_some() {
        client.patch(url)
    } else {
        client.post(url)
    };
    let response = request
        .header(reqwest::header::ACCEPT, "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2026-03-10")
        .bearer_auth(token.trim())
        .json(&payload)
        .send()
        .await
        .map_err(|_| "Could not send the status snapshot to GitHub.".to_owned())?;
    if !response.status().is_success() {
        return Err(match response.status().as_u16() {
            401 | 403 => {
                "GitHub rejected the token. Check that it has Gists: write permission.".to_owned()
            }
            404 => "GitHub could not find this Gist, or the token does not have access to it."
                .to_owned(),
            status => format!("GitHub returned HTTP {status} while updating the Gist."),
        });
    }
    let result = response.json::<GistResponse>().await.map_err(|_| {
        "GitHub accepted the request but returned an unreadable Gist response.".to_owned()
    })?;
    Ok(GistPushResult {
        gist_id: result.id,
        html_url: result.html_url,
    })
}

fn build_gist_payload(
    snapshot: RemoteTelemetryInput,
    visibility: Option<bool>,
) -> Result<Value, String> {
    let content = serde_json::to_string_pretty(&sanitize_remote_snapshot(snapshot))
        .map_err(|_| "Could not encode the sanitized status snapshot.".to_owned())?;
    let mut payload = json!({
        "description": "BOINC Science Dashboard status snapshot",
        "files": { "boinc-status.json": { "content": content } }
    });
    if let Some(public) = visibility {
        payload["public"] = json!(public);
    }
    Ok(payload)
}

fn validate_gist_id(value: &str) -> Result<(), String> {
    let id = value.trim();
    if id.len() < 20 || id.len() > 64 || !id.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return Err(
            "Enter a valid GitHub Gist ID, or leave it blank to create a new Gist.".to_owned(),
        );
    }
    Ok(())
}

fn validate_https_endpoint(value: &str) -> Result<reqwest::Url, String> {
    let endpoint = reqwest::Url::parse(value.trim())
        .map_err(|_| "Enter a valid HTTPS ingest endpoint.".to_owned())?;
    if endpoint.scheme() != "https"
        || endpoint.username() != ""
        || endpoint.password().is_some()
        || endpoint.query().is_some()
        || endpoint.fragment().is_some()
    {
        return Err("The ingest endpoint must use HTTPS and keep credentials, query parameters, and fragments out of the URL.".to_owned());
    }
    Ok(endpoint)
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct RemoteTelemetryInput {
    projects: Vec<RemoteProjectInput>,
    tasks: Vec<RemoteTaskInput>,
    hardware_telemetry: RemoteHardwareInput,
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct RemoteProjectInput {
    name: String,
    url: String,
    host_total_credit: Option<f64>,
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct RemoteTaskInput {
    project_url: String,
    status: rpc::TaskStatus,
    progress: Option<f64>,
}

impl RemoteTaskInput {
    fn is_active(&self) -> bool {
        self.status.is_active()
    }
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct RemoteHardwareInput {
    cpu_usage_percent: Option<f32>,
    nvidia_gpu_usage_percent: Option<f32>,
}

#[cfg(target_os = "windows")]
#[tauri::command]
fn set_display_power(window: tauri::WebviewWindow, awake: bool) -> Result<(), String> {
    #[link(name = "user32")]
    extern "system" {
        fn PostMessageW(hwnd: *mut std::ffi::c_void, msg: u32, wp: usize, lp: isize) -> i32;
    }
    // One WM_SYSCOMMAND / SC_MONITORPOWER request. Broadcasting synchronously
    // can block the UI and replay power-off after the first wake input.
    let hwnd = window.hwnd().map_err(|e| e.to_string())?;
    let sent = unsafe { PostMessageW(hwnd.0, 0x0112, 0xF170, if awake { -1 } else { 2 }) };
    if sent == 0 {
        return Err(std::io::Error::last_os_error().to_string());
    }
    Ok(())
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
fn set_display_power(awake: bool) -> Result<(), String> {
    let _ = awake;
    Err("Display power control is available on Windows only.".to_owned())
}

#[tauri::command]
fn set_monitor_target(
    host: String,
    port: Option<u16>,
    state: tauri::State<'_, MonitorTarget>,
) -> Result<(), String> {
    let host = host.trim();
    let host = if host.is_empty() { "127.0.0.1" } else { host };
    let mut target = state
        .0
        .lock()
        .map_err(|error| format!("Could not update BOINC connection: {error}"))?;
    *target = (host.to_owned(), port);
    Ok(())
}

#[tauri::command]
fn get_close_to_tray(state: tauri::State<'_, CloseToTray>) -> bool {
    state.0.load(Ordering::Relaxed)
}

#[tauri::command]
fn set_close_to_tray(
    enabled: bool,
    app: tauri::AppHandle,
    state: tauri::State<'_, CloseToTray>,
) -> Result<(), String> {
    use tauri::Manager;

    let directory = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Could not find app data directory: {error}"))?;
    std::fs::create_dir_all(&directory)
        .map_err(|error| format!("Could not create app data directory: {error}"))?;
    let path = directory.join("close-to-tray.txt");
    let temporary = directory.join("close-to-tray.txt.tmp");
    std::fs::write(&temporary, if enabled { "true" } else { "false" })
        .map_err(|error| format!("Could not save close behavior: {error}"))?;
    std::fs::rename(&temporary, &path)
        .map_err(|error| format!("Could not update close behavior: {error}"))?;
    state.0.store(enabled, Ordering::Relaxed);
    Ok(())
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_dashboard(app);
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .setup(|app| {
            use tauri::{
                menu::{Menu, MenuItem},
                tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
                Manager,
            };

            if let Some(window) = app.get_webview_window("main") {
                window.set_background_color(Some(tauri::window::Color(8, 19, 26, 255)))?;
            }

            let close_to_tray = app
                .path()
                .app_data_dir()
                .ok()
                .and_then(|directory| {
                    std::fs::read_to_string(directory.join("close-to-tray.txt")).ok()
                })
                .map(|value| value.trim() == "true")
                .unwrap_or(true);
            app.manage(CloseToTray(AtomicBool::new(close_to_tray)));
            app.manage(MonitorTarget(Mutex::new(("127.0.0.1".to_owned(), None))));
            app.manage(HistoryStore(Mutex::new(read_saved_history(app.handle()))));
            app.manage(SnapshotSequence(std::sync::atomic::AtomicU64::new(0)));
            app.manage(HardwareTelemetryState(Mutex::new(
                HardwareTelemetry::default(),
            )));
            app.manage(RemoteTelemetryState(Mutex::new(
                RemoteTelemetryRuntime::default(),
            )));

            let show =
                MenuItem::with_id(app, "show-dashboard", "Show Dashboard", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit-dashboard", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &quit])?;
            let icon = app
                .default_window_icon()
                .expect("bundle icon is configured")
                .clone();

            TrayIconBuilder::with_id("boinc-science-dashboard-tray")
                .icon(icon)
                .tooltip("BOINC Science Dashboard")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "show-dashboard" => show_dashboard(app),
                    "quit-dashboard" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if matches!(
                        event,
                        TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        }
                    ) {
                        show_dashboard(tray.app_handle());
                    }
                })
                .build(app)?;

            let app_handle = app.handle().clone();
            thread::spawn(move || loop {
                let poller_app = app_handle.clone();
                if std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                    run_background_poller(poller_app)
                }))
                .is_err()
                {
                    use tauri::Emitter;
                    let _ = app_handle.emit(
                        "dashboard-error",
                        "The background monitor recovered from an internal error and is restarting.",
                    );
                    thread::sleep(Duration::from_secs(2));
                }
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            use tauri::{Emitter, Manager};

            let should_hide = match event {
                tauri::WindowEvent::Resized(_) => {
                    let minimized = window.is_minimized().unwrap_or(false);
                    let _ = window.app_handle().emit("app-window-visibility", !minimized && window.is_visible().unwrap_or(false));
                    false
                }
                tauri::WindowEvent::CloseRequested { api, .. }
                    if window
                        .app_handle()
                        .state::<CloseToTray>()
                        .0
                        .load(Ordering::Relaxed)
                => {
                        api.prevent_close();
                        true
                    }
                tauri::WindowEvent::CloseRequested { .. } => false,
                _ => false,
            };
            if should_hide {
                let _ = window.hide();
                let _ = window.app_handle().emit("app-window-visibility", false);
            }
        })
        .invoke_handler(tauri::generate_handler![
            refresh_dashboard,
            get_history,
            import_history,
            export_history,
            export_impact_png,
            build_remote_snapshot,
            configure_remote_telemetry,
            set_display_power,
            set_monitor_target,
            get_close_to_tray,
            set_close_to_tray
        ])
        .run(tauri::generate_context!())
        .expect("failed to run BOINC Science Dashboard");
}

fn empty_history() -> Value {
    json!({ "version": 1, "trackingStartedAt": null, "snapshots": [], "completions": [], "taskStates": {} })
}

fn merge_history(current: &Value, imported: &Value) -> Value {
    let mut merged = current.clone();
    if !merged.is_object() {
        merged = empty_history();
    }
    let earliest = [&merged, imported]
        .into_iter()
        .filter_map(|data| data["trackingStartedAt"].as_str())
        .filter_map(|stamp| Some((timestamp_nanos(stamp)?, stamp)))
        .min()
        .map(|(_, stamp)| stamp.to_owned());
    merged["trackingStartedAt"] = json!(earliest);

    let mut snapshots = std::collections::BTreeMap::<String, Value>::new();
    for item in merged["snapshots"].as_array().into_iter().flatten() {
        if let Some(at) = item["capturedAt"].as_str() {
            snapshots.insert(at.to_owned(), item.clone());
        }
    }
    for item in imported["snapshots"].as_array().into_iter().flatten() {
        if let Some(at) = item["capturedAt"].as_str() {
            snapshots
                .entry(at.to_owned())
                .or_insert_with(|| item.clone());
        }
    }
    let mut records = snapshots.into_values().collect::<Vec<_>>();
    records.sort_by_key(|record| record["capturedAt"].as_str().and_then(timestamp_nanos));
    merged["snapshots"] = Value::Array(records);

    let mut completions = std::collections::BTreeMap::<String, Value>::new();
    for item in merged["completions"].as_array().into_iter().flatten() {
        if let Some(id) = item["id"].as_str() {
            completions.insert(id.to_owned(), item.clone());
        }
    }
    for item in imported["completions"].as_array().into_iter().flatten() {
        if let Some(id) = item["id"].as_str() {
            completions
                .entry(id.to_owned())
                .or_insert_with(|| item.clone());
        }
    }
    let mut events = completions.into_values().collect::<Vec<_>>();
    events.sort_by_key(|event| {
        event["observedAt"]
            .as_str()
            .map(|at| (timestamp_nanos(at), at.to_owned()))
    });
    merged["completions"] = Value::Array(events);

    let mut task_states = serde_json::Map::new();
    if let Some(states) = imported["taskStates"].as_object() {
        task_states.extend(
            states
                .iter()
                .map(|(key, value)| (key.clone(), value.clone())),
        );
    }
    if let Some(states) = current["taskStates"].as_object() {
        task_states.extend(
            states
                .iter()
                .map(|(key, value)| (key.clone(), value.clone())),
        );
    }
    merged["taskStates"] = Value::Object(task_states);
    merged["version"] = json!(1);
    merged
}

fn read_saved_history(app: &tauri::AppHandle) -> Value {
    use tauri::Manager;

    let Ok(dir) = app.path().app_data_dir() else {
        return empty_history();
    };
    let path = dir.join("history.json");
    let Ok(bytes) = std::fs::read(&path) else {
        return empty_history();
    };
    if let Ok(history) = serde_json::from_slice::<Value>(&bytes) {
        if history["version"] == 1
            && history["snapshots"].is_array()
            && history["completions"].is_array()
        {
            return history;
        }
    }
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    if let Err(error) =
        std::fs::rename(&path, dir.join(format!("history-{timestamp}.invalid.json")))
    {
        eprintln!("Could not archive invalid history: {error}");
    }
    empty_history()
}

fn persist_history(app: &tauri::AppHandle, history: &Value) -> Result<(), String> {
    use tauri::Manager;

    let directory = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Could not find app data directory: {error}"))?;
    std::fs::create_dir_all(&directory)
        .map_err(|error| format!("Could not create app data directory: {error}"))?;
    let path = directory.join("history.json");
    let temporary = directory.join("history.json.tmp");
    let bytes = serde_json::to_vec(history)
        .map_err(|error| format!("Could not encode contribution history: {error}"))?;
    std::fs::write(&temporary, bytes)
        .map_err(|error| format!("Could not save contribution history: {error}"))?;
    std::fs::rename(&temporary, &path)
        .map_err(|error| format!("Could not update contribution history: {error}"))
}

fn current_iso8601() -> String {
    let seconds = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs_f64();
    iso8601_from_epoch(seconds).unwrap_or_else(|| "1970-01-01T00:00:00Z".to_owned())
}

fn iso8601_from_epoch(timestamp: f64) -> Option<String> {
    if !timestamp.is_finite() || timestamp < 0.0 {
        return None;
    }
    let whole = timestamp.floor() as i64;
    let days = whole.div_euclid(86_400);
    let day_seconds = whole.rem_euclid(86_400);
    let z = days.checked_add(719_468)?;
    let era = if z >= 0 { z } else { z - 146_096 }.div_euclid(146_097);
    let day_of_era = z - era * 146_097;
    let year_of_era =
        (day_of_era - day_of_era / 1_460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let mut year = year_of_era + era * 400;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let month_part = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * month_part + 2) / 5 + 1;
    let month = month_part + if month_part < 10 { 3 } else { -9 };
    year += if month <= 2 { 1 } else { 0 };
    let hour = day_seconds / 3_600;
    let minute = (day_seconds % 3_600) / 60;
    let second = day_seconds % 60;
    Some(format!(
        "{year:04}-{month:02}-{day:02}T{hour:02}:{minute:02}:{second:02}Z"
    ))
}

fn timestamp_nanos(value: &str) -> Option<i128> {
    time::OffsetDateTime::parse(value, &time::format_description::well_known::Rfc3339)
        .ok()
        .map(|stamp| stamp.unix_timestamp_nanos())
}

fn update_history(history: &mut Value, snapshot: &DashboardSnapshot, captured_at: &str) -> bool {
    if !history.is_object() {
        *history = empty_history();
    }
    if !history["snapshots"].is_array() {
        history["snapshots"] = json!([]);
    }
    if !history["completions"].is_array() {
        history["completions"] = json!([]);
    }
    if !history["taskStates"].is_object() {
        history["taskStates"] = json!({});
    }
    history["version"] = json!(1);
    let mut changed = false;

    let tracking_started_at = history["trackingStartedAt"]
        .as_str()
        .map(str::to_owned)
        .unwrap_or_else(|| {
            history["trackingStartedAt"] = json!(captured_at);
            changed = true;
            captured_at.to_owned()
        });
    let tracking_start = timestamp_nanos(&tracking_started_at);
    // Reconcile older records only when BOINC still supplies evidence of failure.
    let failed: std::collections::HashSet<_> = snapshot
        .tasks
        .iter()
        .filter(|t| t.status.failed())
        .map(|t| t.id.as_str())
        .collect();
    if !failed.is_empty() {
        let events = history["completions"].as_array_mut().unwrap();
        let before = events.len();
        events.retain(|event| {
            !event["taskId"]
                .as_str()
                .is_some_and(|id| failed.contains(id))
        });
        changed |= events.len() != before;
    }
    let completion_ids = std::cell::OnceCell::new();
    let mut state_updates = Vec::new();
    let events = &history["completions"];
    let existing_ids = || {
        events
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|event| event["id"].as_str())
            .map(str::to_owned)
            .collect::<std::collections::HashSet<_>>()
    };
    let mut new_events = Vec::new();

    for task in &snapshot.tasks {
        let previous = history["taskStates"].get(&task.id).and_then(Value::as_bool);
        let observed_transition = task.completed && previous == Some(false);
        let completed_at = task.completed_at.and_then(iso8601_from_epoch);
        let reported_during_tracking = task.reported
            && completed_at
                .as_deref()
                .and_then(timestamp_nanos)
                .zip(tracking_start)
                .is_some_and(|(end, start)| end >= start);
        if task.completed
            && task.status.successful()
            && (reported_during_tracking || observed_transition)
            && !completion_ids.get_or_init(existing_ids).contains(&task.id)
        {
            new_events.push(json!({
                "id": task.id,
                "taskId": task.id,
                "taskName": task.name,
                "projectName": task.project_name,
                "projectUrl": task.project_url,
                "resourceKind": (task.resource_kind != rpc::ResourceKind::Unknown).then_some(task.resource_kind),
                "observedAt": captured_at,
                "completedAt": completed_at,
            }));
            changed = true;
        }
        if previous != Some(task.completed) {
            changed = true;
        }
        if previous != Some(task.completed) {
            state_updates.push((task.id.as_str(), task.completed));
        }
    }
    for (key, completed) in state_updates {
        history["taskStates"][key] = json!(completed);
    }
    if !new_events.is_empty() {
        history["completions"]
            .as_array_mut()
            .unwrap()
            .extend(new_events);
    }

    let project_values = snapshot
        .projects
        .iter()
        .map(|project| {
            json!({
                "name": project.name,
                "url": project.url,
                "hostTotalCredit": project.host_total_credit,
                "hostAverageCredit": project.host_average_credit,
                "userTotalCredit": project.user_total_credit,
                "userAverageCredit": project.user_average_credit,
            })
        })
        .collect::<Vec<_>>();
    let snapshot_record = json!({
        "capturedAt": captured_at,
        "endpoint": snapshot.endpoint,
        "projects": project_values,
        "knownTasks": snapshot.tasks.len(),
        "activeTasks": snapshot.tasks.iter().filter(|task| task.status.is_active()).count(),
    });
    let previous_snapshot = history["snapshots"]
        .as_array()
        .and_then(|items| items.last());
    let values_changed = previous_snapshot.is_none_or(|prior| {
        prior["endpoint"] != snapshot_record["endpoint"]
            || prior["projects"] != snapshot_record["projects"]
            || prior["knownTasks"] != snapshot_record["knownTasks"]
            || prior["activeTasks"] != snapshot_record["activeTasks"]
    });
    let hourly_due = previous_snapshot
        .and_then(|prior| prior["capturedAt"].as_str())
        .and_then(timestamp_nanos)
        .zip(timestamp_nanos(captured_at))
        .is_none_or(|(previous, current)| current.saturating_sub(previous) >= 3_600_000_000_000);
    if values_changed || hourly_due {
        history["snapshots"]
            .as_array_mut()
            .unwrap()
            .push(snapshot_record);
        let snapshots = history["snapshots"].as_array_mut().unwrap();
        if snapshots.len() > 20_000 {
            let excess = snapshots.len() - 20_000;
            snapshots.drain(..excess);
        }
        changed = true;
    }
    if let Some(states) = history["taskStates"].as_object_mut() {
        if states.len() > 20_000 {
            let excess = states.len() - 20_000;
            let live: std::collections::HashSet<_> = snapshot.tasks.iter().map(|t| &t.id).collect();
            let inactive = states
                .keys()
                .filter(|id| !live.contains(id))
                .take(excess)
                .cloned()
                .collect::<Vec<_>>();
            for key in inactive {
                states.remove(&key);
            }
        }
    }
    changed
}

fn run_background_poller(app: tauri::AppHandle) {
    use tauri::{Emitter, Manager};

    let mut last_target: Option<(String, Option<u16>)> = None;
    let mut projects = Vec::new();
    let mut recent_tasks = Vec::new();
    let mut client_version = None;
    let mut host_info = None;
    let mut endpoint = String::new();
    let mut system = System::new().ok();
    if let Some(system) = system.as_mut() {
        system.refresh_cpu_usage();
    }
    let nvml = Nvml::init().ok();
    let mut hardware_telemetry = HardwareTelemetry::default();
    let mut next_hardware_sample = Instant::now() + Duration::from_secs(2);
    let mut next_projects = Instant::now();
    let mut next_live = Instant::now();
    let mut next_recent = Instant::now();
    let mut last_visible: Option<bool> = None;
    let mut boinc_connected = false;

    loop {
        let target = app
            .state::<MonitorTarget>()
            .0
            .lock()
            .map(|value| value.clone())
            .unwrap_or_else(|_| ("127.0.0.1".to_owned(), None));
        if last_target.as_ref() != Some(&target) {
            boinc_connected = false;
            clear_remote_snapshot(&app);
            projects.clear();
            recent_tasks.clear();
            last_target = Some(target.clone());
            next_projects = Instant::now();
            next_live = Instant::now();
            next_recent = Instant::now();
        }

        let visible = app
            .get_webview_window("main")
            .map(|window| {
                window.is_visible().unwrap_or(true) && !window.is_minimized().unwrap_or(false)
            })
            .unwrap_or(true);
        if last_visible != Some(visible) {
            next_hardware_sample = Instant::now();
            next_live = Instant::now();
            last_visible = Some(visible);
        }

        if Instant::now() >= next_hardware_sample {
            if system.is_none() {
                system = System::new().ok();
            }
            hardware_telemetry = sample_hardware_telemetry(system.as_mut(), nvml.as_ref());
            if let Ok(mut latest) = app.state::<HardwareTelemetryState>().0.lock() {
                *latest = hardware_telemetry.clone();
            }
            next_hardware_sample =
                Instant::now() + Duration::from_secs(if visible { 2 } else { 30 });
        }

        if Instant::now() >= next_live {
            let retry = Duration::from_secs(if visible { 3 } else { 30 });
            // Never publish live results against an uninitialized project cache.
            let poll = (|| {
                if !boinc_connected || Instant::now() >= next_projects {
                    let (found, version, data, host) =
                        rpc::fetch_projects(Some(&target.0), target.1)?;
                    if !boinc_connected || found != endpoint {
                        recent_tasks.clear();
                        next_recent = Instant::now();
                    }
                    endpoint = found;
                    projects = data;
                    client_version = version;
                    host_info = host;
                    next_projects = Instant::now() + Duration::from_secs(45);
                }
                let (found, tasks, status) =
                    rpc::fetch_live_tasks(Some(&target.0), target.1, &projects)?;
                if found != endpoint {
                    return Err("BOINC endpoint changed. Refreshing project data.".to_owned());
                }
                Ok((tasks, status))
            })();
            let (live_tasks, client_status) = match poll {
                Ok(data) => data,
                Err(error) => {
                    boinc_connected = false;
                    clear_remote_snapshot(&app);
                    let _ = app.emit("dashboard-error", error);
                    next_live = Instant::now() + retry;
                    continue;
                }
            };
            boinc_connected = true;
            let mut warning = None;
            if Instant::now() >= next_recent {
                match rpc::fetch_recent_tasks(Some(&target.0), target.1, &projects) {
                    Ok((found, tasks)) if found == endpoint => {
                        recent_tasks = tasks;
                        next_recent = Instant::now() + Duration::from_secs(20 * 60);
                    }
                    Ok(_) => {
                        warning =
                            Some("BOINC endpoint changed while reading recent tasks.".to_owned())
                    }
                    Err(error) => warning = Some(error),
                }
            }
            next_live = Instant::now() + retry;
            let tasks = rpc::dedupe_tasks(
                live_tasks
                    .iter()
                    .cloned()
                    .chain(recent_tasks.iter().cloned())
                    .collect(),
            );
            let snapshot = DashboardSnapshot {
                sequence: next_snapshot_sequence(&app),
                endpoint: endpoint.clone(),
                client_version: client_version.clone(),
                projects: projects.clone(),
                tasks,
                client_status: client_status.clone(),
                host_info: host_info.clone(),
                hardware_telemetry: hardware_telemetry.clone(),
            };
            record_remote_snapshot(&app, &snapshot);
            let _ = app.emit("dashboard-updated", &snapshot);

            if let Some(error) = warning {
                let _ = app.emit(
                    "dashboard-warning",
                    format!("Could not refresh recent tasks: {error}"),
                );
            }
            let captured_at = current_iso8601();
            {
                let store = app.state::<HistoryStore>();
                let mut history = store.0.lock().unwrap_or_else(|e| e.into_inner());
                if update_history(&mut history, &snapshot, &captured_at)
                    && persist_history(&app, &history).is_ok()
                {
                    let _ = app.emit("contribution-history-updated", history.clone());
                }
            }
        }
        dispatch_due_remote_push(&app);
        thread::sleep(Duration::from_millis(400));
    }
}

fn record_remote_snapshot(app: &tauri::AppHandle, snapshot: &DashboardSnapshot) {
    use tauri::Manager;

    let projects = snapshot
        .projects
        .iter()
        .map(|project| RemoteProjectInput {
            name: project.name.clone(),
            url: project.url.clone(),
            host_total_credit: project.host_total_credit,
        })
        .collect();
    let tasks = snapshot
        .tasks
        .iter()
        .map(|task| RemoteTaskInput {
            project_url: task.project_url.clone(),
            status: task.status,
            progress: task.progress,
        })
        .collect();
    let remote_snapshot = RemoteTelemetryInput {
        projects,
        tasks,
        hardware_telemetry: RemoteHardwareInput {
            cpu_usage_percent: snapshot.hardware_telemetry.cpu_usage_percent,
            nvidia_gpu_usage_percent: snapshot.hardware_telemetry.nvidia_gpu_usage_percent,
        },
    };
    if let Ok(mut runtime) = app.state::<RemoteTelemetryState>().0.lock() {
        runtime.record_snapshot(remote_snapshot, Instant::now());
    }
}

fn clear_remote_snapshot(app: &tauri::AppHandle) {
    use tauri::Manager;

    if let Ok(mut runtime) = app.state::<RemoteTelemetryState>().0.lock() {
        runtime.latest_snapshot = None;
    }
}

// Drop also runs if the asynchronous request unwinds or is cancelled.
struct PushGuard(tauri::AppHandle);
impl Drop for PushGuard {
    fn drop(&mut self) {
        use tauri::Manager;
        self.0
            .state::<RemoteTelemetryState>()
            .0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .in_flight = false;
    }
}

fn dispatch_due_remote_push(app: &tauri::AppHandle) {
    use tauri::{Emitter, Manager};

    let (generation, config, snapshot) = {
        let state = app.state::<RemoteTelemetryState>();
        let Ok(mut runtime) = state.0.lock() else {
            return;
        };
        match runtime.take_due_push(Instant::now()) {
            RemotePushDecision::Idle => return,
            RemotePushDecision::WaitingForBoinc => {
                let _ = app.emit("remote-telemetry-status",
                    json!({"ok":false,"waiting":true,"error":"Waiting for a BOINC connection.", "generation":runtime.generation}));
                return;
            }
            RemotePushDecision::Push(config, snapshot) => (runtime.generation, config, snapshot),
        }
    };
    let guard = PushGuard(app.clone());
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let _guard = guard;
        let destination = config.destination.clone();
        let result = if destination == "github-gist" {
            push_gist_snapshot_inner(
                snapshot,
                config.token.clone(),
                config.gist_id.clone(),
                config.public_gist,
            )
            .await
            .map(|gist| (Some(gist.gist_id), Some(gist.html_url)))
        } else {
            push_remote_snapshot_inner(snapshot, config.endpoint.clone(), config.token.clone())
                .await
                .map(|()| (None, None))
        };
        let state = app.state::<RemoteTelemetryState>();
        let Ok(mut runtime) = state.0.lock() else {
            return;
        };
        if runtime.generation != generation {
            return;
        }
        let Some(current) = runtime.config.as_mut() else {
            return;
        };
        let event = match result {
            Ok((gist_id, html_url)) => {
                if current.destination == "github-gist" && current.gist_id.is_none() {
                    current.gist_id.clone_from(&gist_id);
                }
                json!({"generation":generation,"ok":true,"destination":destination,"gistId":gist_id,"htmlUrl":html_url})
            }
            Err(error) => {
                json!({"generation":generation,"ok":false,"destination":destination,"error":error})
            }
        };
        let _ = app.emit("remote-telemetry-status", event);
    });
}

fn current_hardware_telemetry(app: &tauri::AppHandle) -> HardwareTelemetry {
    use tauri::Manager;

    app.state::<HardwareTelemetryState>()
        .0
        .lock()
        .map(|telemetry| telemetry.clone())
        .unwrap_or_default()
}

fn sample_hardware_telemetry(
    system: Option<&mut System>,
    nvml: Option<&Nvml>,
) -> HardwareTelemetry {
    let cpu_usage_percent = system.and_then(|system| {
        system.refresh_cpu_usage();
        let cpu_usages = system
            .cpus()
            .iter()
            .map(|cpu| cpu.usage())
            .filter(|usage| usage.is_finite())
            .collect::<Vec<_>>();
        (!cpu_usages.is_empty())
            .then(|| (cpu_usages.iter().sum::<f32>() / cpu_usages.len() as f32).clamp(0.0, 100.0))
    });

    let nvidia_gpu_usage_percent = nvml.and_then(|nvml| {
        let count = nvml.device_count().ok()?;
        let readings = (0..count)
            .filter_map(|index| nvml.device_by_index(index).ok())
            .filter_map(|device| device.utilization_rates().ok())
            .map(|utilization| utilization.gpu as f32)
            .collect::<Vec<_>>();
        (!readings.is_empty())
            .then(|| (readings.iter().sum::<f32>() / readings.len() as f32).clamp(0.0, 100.0))
    });

    HardwareTelemetry {
        cpu_usage_percent,
        nvidia_gpu_usage_percent,
    }
}

fn next_snapshot_sequence(app: &tauri::AppHandle) -> u64 {
    use tauri::Manager;

    app.state::<SnapshotSequence>()
        .0
        .fetch_add(1, Ordering::Relaxed)
        .saturating_add(1)
}

fn show_dashboard(app: &tauri::AppHandle) {
    use tauri::{Emitter, Manager};

    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        let _ = app.emit("app-window-visibility", true);
    }
}

#[cfg(test)]
mod remote_telemetry_tests {
    use super::*;

    fn empty_snapshot() -> RemoteTelemetryInput {
        RemoteTelemetryInput {
            projects: vec![],
            tasks: vec![],
            hardware_telemetry: RemoteHardwareInput {
                cpu_usage_percent: None,
                nvidia_gpu_usage_percent: None,
            },
        }
    }

    #[test]
    fn saves_png_bytes_and_rejects_other_content() {
        let path =
            std::env::temp_dir().join(format!("boinc-impact-test-{}.png", std::process::id()));
        let name = path.to_string_lossy().to_string();
        let png = include_bytes!("../icons/icon.png").to_vec();
        assert!(export_impact_png(format!("{name}.txt"), png.clone()).is_err());
        assert!(export_impact_png(name.clone(), vec![0, 1, 2]).is_err());
        export_impact_png(name, png.clone()).unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), png);
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn history_merge_preserves_local_values_and_event_order() {
        let local = json!({"snapshots":[{"capturedAt":"a","activeTasks":2}],"completions":[{"id":"z","observedAt":"a"}]});
        let other = json!({"snapshots":[{"capturedAt":"a","activeTasks":0}],"completions":[{"id":"a","observedAt":"b"}]});
        let merged = merge_history(&local, &other);
        assert_eq!(merged["snapshots"][0]["activeTasks"], 2);
        assert_eq!(merged["completions"][0]["id"], "z");
    }

    #[test]
    fn invalid_replacement_preserves_active_session() {
        let mut runtime = RemoteTelemetryRuntime::default();
        let input = |enabled, id: &str| RemoteSettings {
            enabled,
            destination: "github-gist".into(),
            endpoint: String::new(),
            token: "test-token".into(),
            gist_id: Some(id.into()),
            public_gist: false,
            interval_minutes: 5,
        };
        let session = apply_remote_settings(&mut runtime, input(true, " ")).unwrap();
        assert!(
            apply_remote_settings(&mut runtime, input(true, "https://gist.github.com/bad"))
                .is_err()
        );
        assert!(runtime.config == Some(gist_config()));
        assert_eq!(runtime.generation, session);
        assert_ne!(
            apply_remote_settings(&mut runtime, input(false, "")).unwrap(),
            session
        );
        assert!(runtime.config.is_none());
    }

    fn gist_config() -> RemotePushConfig {
        RemotePushConfig {
            destination: "github-gist".to_owned(),
            endpoint: String::new(),
            token: "test-token".to_owned(),
            gist_id: None,
            public_gist: false,
            interval: Duration::from_secs(300),
        }
    }

    #[test]
    fn scheduler_waits_for_boinc_and_resumes_without_duplicate_pushes() {
        let now = Instant::now();
        let mut runtime = RemoteTelemetryRuntime {
            next_push: now,
            ..Default::default()
        };
        assert!(matches!(
            runtime.take_due_push(now),
            RemotePushDecision::Idle
        ));
        runtime.config = Some(gist_config());
        assert!(matches!(
            runtime.take_due_push(now),
            RemotePushDecision::WaitingForBoinc
        ));
        assert!(matches!(
            runtime.take_due_push(now + Duration::from_secs(5)),
            RemotePushDecision::Idle
        ));

        let reconnect = now + Duration::from_secs(6);
        runtime.record_snapshot(empty_snapshot(), reconnect);
        assert!(matches!(
            runtime.take_due_push(reconnect),
            RemotePushDecision::Push(_, _)
        ));
        assert!(matches!(
            runtime.take_due_push(reconnect),
            RemotePushDecision::Idle
        ));
        runtime.in_flight = false;
        assert!(matches!(
            runtime.take_due_push(reconnect + Duration::from_secs(299)),
            RemotePushDecision::Idle
        ));
        assert!(matches!(
            runtime.take_due_push(reconnect + Duration::from_secs(300)),
            RemotePushDecision::Push(_, _)
        ));
    }

    #[test]
    fn gist_payload_creates_visibility_only_on_creation() {
        let create = build_gist_payload(empty_snapshot(), Some(false)).unwrap();
        assert_eq!(create["public"], false);
        let content = create["files"]["boinc-status.json"]["content"]
            .as_str()
            .unwrap();
        let snapshot: Value = serde_json::from_str(content).unwrap();
        assert_eq!(snapshot["schemaVersion"], 1);
        assert_eq!(snapshot["taskCount"], 0);
        let update = build_gist_payload(empty_snapshot(), None).unwrap();
        assert!(update.get("public").is_none());
    }

    #[test]
    fn remote_destinations_reject_invalid_ids_and_credentials_in_urls() {
        assert!(validate_gist_id("0123456789abcdef0123456789abcdef").is_ok());
        assert!(validate_gist_id("../other").is_err());
        assert!(validate_gist_id("abc").is_err());
        assert!(validate_https_endpoint("https://example.com/api/ingest").is_ok());
        for endpoint in [
            "http://example.com/api/ingest",
            "https://user:password@example.com/api/ingest",
            "https://example.com/api/ingest?token=secret",
            "https://example.com/api/ingest#secret",
        ] {
            assert!(validate_https_endpoint(endpoint).is_err(), "{endpoint}");
        }
    }

    #[test]
    fn remote_snapshot_contains_only_sanitized_aggregates() {
        let snapshot = RemoteTelemetryInput {
            projects: vec![RemoteProjectInput {
                name: "Example Research".to_owned(),
                url: "https://private.example/project?host=secret-host".to_owned(),
                host_total_credit: Some(1234.5),
            }],
            tasks: vec![
                RemoteTaskInput {
                    project_url: "https://private.example/project?host=secret-host".to_owned(),
                    status: rpc::TaskStatus::Running,
                    progress: Some(0.5),
                },
                RemoteTaskInput {
                    project_url: "https://private.example/project?host=secret-host".to_owned(),
                    status: rpc::TaskStatus::Suspended,
                    progress: Some(0.9),
                },
            ],
            hardware_telemetry: RemoteHardwareInput {
                cpu_usage_percent: Some(33.0),
                nvidia_gpu_usage_percent: Some(43.0),
            },
        };

        let sanitized = sanitize_remote_snapshot(snapshot);
        let serialized = sanitized.to_string();
        assert_eq!(sanitized["taskCount"], 2);
        assert_eq!(sanitized["activeTaskCount"], 1);
        assert_eq!(sanitized["projects"][0]["taskCount"], 2);
        assert_eq!(sanitized["projects"][0]["activeTaskCount"], 1);
        assert_eq!(sanitized["projects"][0]["meanProgressPercent"], 70.0);
        assert_eq!(sanitized["projects"][0]["hostCredit"], 1234.5);
        assert_eq!(sanitized["cpuUsagePercent"], 33.0);
        assert_eq!(sanitized["gpuUsagePercent"], 43.0);
        assert!(!serialized.contains("private.example"));
        assert!(!serialized.contains("secret-host"));
        assert!(!serialized.contains("projectUrl"));
        assert!(!serialized.contains("status"));
    }
}

#[test]
fn compares_history_instants_with_fraction_and_offset() {
    let base = timestamp_nanos("2026-01-01T00:00:00Z").unwrap();
    assert_eq!(timestamp_nanos("2026-01-01T05:30:00+05:30"), Some(base));
    assert_eq!(
        timestamp_nanos("2026-01-01T00:00:00.500Z"),
        Some(base + 500_000_000)
    );
    for clock in ["-1:00:00", "00:-1:00", "00:00:-1"] {
        assert_eq!(timestamp_nanos(&format!("2026-01-01T{clock}Z")), None);
    }
}
