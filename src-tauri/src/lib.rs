mod rpc;

use nvml_wrapper::Nvml;
use serde::Serialize;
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
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_dashboard(app);
        }))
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
                tauri::WindowEvent::Resized(_) if window.is_minimized().unwrap_or(false) => true,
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
    let current_started = merged["trackingStartedAt"].as_str();
    let imported_started = imported["trackingStartedAt"].as_str();
    merged["trackingStartedAt"] = match (current_started, imported_started) {
        (Some(left), Some(right)) => json!(left.min(right)),
        (Some(value), None) | (None, Some(value)) => json!(value),
        (None, None) => Value::Null,
    };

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
    merged["snapshots"] = json!(snapshots.into_values().collect::<Vec<_>>());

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
    merged["completions"] = json!(completions.into_values().collect::<Vec<_>>());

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

    app.path()
        .app_data_dir()
        .ok()
        .and_then(|directory| std::fs::read(directory.join("history.json")).ok())
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_else(empty_history)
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
    let bytes = serde_json::to_vec_pretty(history)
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

fn epoch_seconds_from_iso8601(value: &str) -> Option<i64> {
    let (date, time) = value.split_once('T')?;
    let mut date_parts = date.split('-');
    let year = date_parts.next()?.parse::<i64>().ok()?;
    let month = date_parts.next()?.parse::<i64>().ok()?;
    let day = date_parts.next()?.parse::<i64>().ok()?;
    let time = time.trim_end_matches('Z');
    let mut time_parts = time.split(':');
    let hour = time_parts.next()?.parse::<i64>().ok()?;
    let minute = time_parts.next()?.parse::<i64>().ok()?;
    let second = time_parts.next()?.split('.').next()?.parse::<i64>().ok()?;
    if !(1..=12).contains(&month)
        || !(1..=31).contains(&day)
        || hour > 23
        || minute > 59
        || second > 59
    {
        return None;
    }
    let adjusted_year = year - i64::from(month <= 2);
    let era = adjusted_year.div_euclid(400);
    let year_of_era = adjusted_year - era * 400;
    let adjusted_month = month + if month > 2 { -3 } else { 9 };
    let day_of_year = (153 * adjusted_month + 2) / 5 + day - 1;
    let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
    let days = era * 146_097 + day_of_era - 719_468;
    Some(days * 86_400 + hour * 3_600 + minute * 60 + second)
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
    let completion_ids = history["completions"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|event| event["id"].as_str())
        .map(str::to_owned)
        .collect::<std::collections::HashSet<_>>();
    let mut new_events = Vec::new();

    for task in &snapshot.tasks {
        let previous = history["taskStates"].get(&task.id).and_then(Value::as_bool);
        let observed_transition = task.completed && previous == Some(false);
        let completed_at = task.completed_at.and_then(iso8601_from_epoch);
        let reported_during_tracking = task.reported
            && completed_at
                .as_ref()
                .is_some_and(|value| value >= &tracking_started_at);
        if (reported_during_tracking || observed_transition) && !completion_ids.contains(&task.id) {
            new_events.push(json!({
                "id": task.id,
                "taskId": task.id,
                "taskName": task.name,
                "projectName": task.project_name,
                "projectUrl": task.project_url,
                "observedAt": captured_at,
                "completedAt": completed_at,
            }));
            changed = true;
        }
        if previous != Some(task.completed) {
            changed = true;
        }
        history["taskStates"][task.id.as_str()] = json!(task.completed);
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
        .and_then(epoch_seconds_from_iso8601)
        .zip(epoch_seconds_from_iso8601(captured_at))
        .is_none_or(|(previous, current)| current.saturating_sub(previous) >= 3_600);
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
            let oldest = states.keys().take(excess).cloned().collect::<Vec<_>>();
            for key in oldest {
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
    let mut live_tasks = Vec::new();
    let mut recent_tasks = Vec::new();
    let mut client_status = None;
    let mut host_info = None;
    let mut client_version = None;
    let mut endpoint = "127.0.0.1:31416".to_owned();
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

    loop {
        let target = app
            .state::<MonitorTarget>()
            .0
            .lock()
            .map(|value| value.clone())
            .unwrap_or_else(|_| ("127.0.0.1".to_owned(), None));
        if last_target.as_ref() != Some(&target) {
            projects.clear();
            live_tasks.clear();
            recent_tasks.clear();
            client_status = None;
            host_info = None;
            client_version = None;
            last_target = Some(target.clone());
            next_projects = Instant::now();
            next_live = Instant::now();
            next_recent = Instant::now();
        }

        let visible = app
            .get_webview_window("main")
            .and_then(|window| window.is_visible().ok())
            .unwrap_or(true);
        if last_visible != Some(visible) {
            next_live = Instant::now();
            last_visible = Some(visible);
        }
        let mut changed = false;
        let mut poll_error = None;

        if Instant::now() >= next_hardware_sample {
            if system.is_none() {
                system = System::new().ok();
            }
            hardware_telemetry = sample_hardware_telemetry(system.as_mut(), nvml.as_ref());
            if let Ok(mut latest) = app.state::<HardwareTelemetryState>().0.lock() {
                *latest = hardware_telemetry.clone();
            }
            changed = true;
            next_hardware_sample = Instant::now() + Duration::from_secs(2);
        }

        if Instant::now() >= next_projects {
            match rpc::fetch_projects(Some(&target.0), target.1) {
                Ok((found_endpoint, version, found_projects, found_host_info)) => {
                    endpoint = found_endpoint;
                    client_version = version;
                    projects = found_projects;
                    host_info = found_host_info;
                    changed = true;
                }
                Err(error) => poll_error = Some(error),
            }
            next_projects = Instant::now() + Duration::from_secs(45);
        }
        if Instant::now() >= next_recent {
            match rpc::fetch_recent_tasks(Some(&target.0), target.1, &projects) {
                Ok((found_endpoint, found_tasks)) => {
                    endpoint = found_endpoint;
                    recent_tasks = found_tasks;
                    changed = true;
                }
                Err(error) => poll_error = Some(error),
            }
            next_recent = Instant::now() + Duration::from_secs(20 * 60);
        }
        if Instant::now() >= next_live {
            match rpc::fetch_live_tasks(Some(&target.0), target.1, &projects) {
                Ok((found_endpoint, found_tasks, status)) => {
                    endpoint = found_endpoint;
                    live_tasks = found_tasks;
                    client_status = status;
                    changed = true;
                    poll_error = None;
                }
                Err(error) => poll_error = Some(error),
            }
            next_live = Instant::now() + Duration::from_secs(if visible { 3 } else { 30 });
        }

        if let Some(error) = poll_error {
            let _ = app.emit("dashboard-error", error);
        }
        if changed {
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
            let _ = app.emit("dashboard-updated", &snapshot);

            let captured_at = current_iso8601();
            if let Ok(mut history) = app.state::<HistoryStore>().0.lock() {
                if update_history(&mut history, &snapshot, &captured_at)
                    && persist_history(&app, &history).is_ok()
                {
                    let _ = app.emit("contribution-history-updated", history.clone());
                }
            }
        }
        thread::sleep(Duration::from_millis(400));
    }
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
