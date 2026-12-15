use roxmltree::{Document, Node};
use serde::Serialize;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{IpAddr, SocketAddr, TcpStream};
use std::path::PathBuf;
use std::time::Duration;
use ts_rs::TS;

const DEFAULT_PORT: u16 = 31416;
const RPC_TIMEOUT: Duration = Duration::from_secs(4);
const MAX_RESPONSE_BYTES: usize = 32 * 1024 * 1024;

#[derive(Debug)]
pub struct DashboardData {
    pub endpoint: String,
    pub client_version: Option<String>,
    pub projects: Vec<ProjectData>,
    pub tasks: Vec<Task>,
    pub client_status: Option<ClientStatus>,
    pub host_info: Option<HostInfo>,
}

#[derive(Debug, Serialize, Clone, Default, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct HostInfo {
    pub cpu_count: Option<u32>,
    pub cpu_model: Option<String>,
    pub memory_bytes: Option<f64>,
    pub cpu_peak_flops: Option<f64>,
    pub coprocessors: Vec<CoprocessorInfo>,
}

#[derive(Debug, Serialize, Clone, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct CoprocessorInfo {
    pub kind: String,
    pub name: String,
    pub count: Option<u32>,
    pub peak_flops: Option<f64>,
}

#[derive(Debug, Serialize, Clone, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ProjectData {
    pub name: String,
    pub url: String,
    pub host_total_credit: Option<f64>,
    pub host_average_credit: Option<f64>,
    pub user_total_credit: Option<f64>,
    pub user_average_credit: Option<f64>,
}

pub type ProjectFetch = (String, Option<String>, Vec<ProjectData>, Option<HostInfo>);

#[derive(Debug, Serialize, Default, Clone, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ClientStatus {
    pub task_suspend_reason: Option<i32>,
    pub network_suspend_reason: Option<i32>,
    pub task_mode: Option<i32>,
    pub network_mode: Option<i32>,
    pub gpu_mode: Option<i32>,
}

#[derive(Debug, Serialize, Clone, Copy, PartialEq, Eq, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum ResourceKind {
    Cpu,
    Gpu,
    Unknown,
}

#[derive(Debug, Serialize, serde::Deserialize, Clone, Copy, PartialEq, Eq, TS)]
#[ts(export)]
pub enum TaskStatus {
    #[serde(rename = "Running")]
    Running,
    #[serde(rename = "Active")]
    Active,
    #[serde(rename = "Finishing")]
    Finishing,
    #[serde(rename = "Wrapping up")]
    WrappingUp,
    #[serde(rename = "Stopping")]
    Stopping,
    #[serde(rename = "Suspended")]
    Suspended,
    #[serde(rename = "Waiting to run")]
    WaitingToRun,
    #[serde(rename = "Ready to start")]
    ReadyToStart,
    #[serde(rename = "Downloading")]
    Downloading,
    #[serde(rename = "Ready to report")]
    ReadyToReport,
    #[serde(rename = "Reported")]
    Reported,
    #[serde(rename = "Reported recently")]
    ReportedRecently,
    #[serde(rename = "Reported with error")]
    ReportedWithError,
    #[serde(rename = "Aborted")]
    Aborted,
    #[serde(rename = "Could not start")]
    CouldNotStart,
    #[serde(rename = "Computation error")]
    ComputationError,
    #[serde(rename = "Uploading")]
    Uploading,
    #[serde(rename = "Upload failed")]
    UploadFailed,
    #[serde(rename = "Unknown status")]
    UnknownStatus,
}

impl TaskStatus {
    pub fn failed(self) -> bool {
        matches!(
            self,
            Self::Aborted
                | Self::CouldNotStart
                | Self::ComputationError
                | Self::UploadFailed
                | Self::ReportedWithError
        )
    }

    pub fn successful(self) -> bool {
        matches!(
            self,
            Self::ReadyToReport | Self::Reported | Self::ReportedRecently
        )
    }

    pub fn is_active(self) -> bool {
        matches!(
            self,
            Self::Running | Self::Active | Self::Finishing | Self::WrappingUp | Self::Stopping
        )
    }
}

#[derive(Debug, Serialize, Clone, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Task {
    pub id: String,
    pub name: String,
    pub project_name: String,
    pub project_url: String,
    pub application: Option<String>,
    pub status: TaskStatus,
    pub scheduler_state: Option<i32>,
    pub progress: Option<f64>,
    pub progress_rate: Option<f64>,
    pub remaining_seconds: Option<f64>,
    pub deadline: Option<f64>,
    pub resource: Option<String>,
    pub resource_kind: ResourceKind,
    pub cpu_count: Option<f64>,
    pub final_cpu_time: Option<f64>,
    pub final_elapsed_time: Option<f64>,
    pub current_cpu_time: Option<f64>,
    pub elapsed_time: Option<f64>,
    pub received_time: Option<f64>,
    pub working_set_size_smoothed: Option<f64>,
    pub slot: Option<i32>,
    pub scheduler_wait: bool,
    pub scheduler_wait_reason: Option<String>,
    pub network_wait: bool,
    pub suspended_via_gui: bool,
    pub coproc_missing: bool,
    pub ready_to_report: bool,
    pub got_server_ack: bool,
    pub completed: bool,
    pub reported: bool,
    pub completed_at: Option<f64>,
}

pub fn fetch_dashboard(
    host: Option<&str>,
    manual_port: Option<u16>,
) -> Result<DashboardData, String> {
    let host = normalize_loopback(host.unwrap_or("127.0.0.1"))?;
    if manual_port == Some(0) {
        return Err("The GUI RPC port must be between 1 and 65535.".to_owned());
    }
    let ports = candidate_ports(manual_port);
    let mut errors = Vec::new();

    for port in ports {
        match fetch_from_endpoint(&host, port) {
            Ok(mut data) => {
                data.endpoint = if host.contains(':') {
                    format!("[{host}]:{port}")
                } else {
                    format!("{host}:{port}")
                };
                return Ok(data);
            }
            Err(error) => errors.push(format!("{port}: {error}")),
        }
    }

    Err(format!(
        "Could not connect to the local BOINC client. Tried {}. Make sure BOINC is running, or enter its GUI RPC port in Settings. {}",
        errors.join(", "),
        if manual_port.is_some() { String::new() } else { "The app checks the port in the standard BOINC cc_config.xml location and then tries 31416.".to_owned() }
    ))
}

pub fn fetch_projects(
    host: Option<&str>,
    manual_port: Option<u16>,
) -> Result<ProjectFetch, String> {
    let (endpoint, (version, xml, host_info_xml)) = with_endpoint(host, manual_port, |stream| {
        let version = rpc_request(stream, "<exchange_versions><major>1</major><minor>0</minor><release>0</release></exchange_versions>")
            .ok()
            .as_deref()
            .and_then(client_version);
        let xml = rpc_request(stream, "<get_project_status/>")?;
        let host_info = rpc_request(stream, "<get_host_info/>").ok();
        Ok((version, xml, host_info))
    })?;
    Ok((
        endpoint,
        version,
        parse_projects(&xml)?,
        host_info_xml.as_deref().and_then(parse_host_info),
    ))
}

pub fn fetch_live_tasks(
    host: Option<&str>,
    manual_port: Option<u16>,
    projects: &[ProjectData],
) -> Result<(String, Vec<Task>, Option<ClientStatus>), String> {
    let (endpoint, (results_xml, status_xml)) = with_endpoint(host, manual_port, |stream| {
        let results = rpc_request(stream, "<get_results/>")?;
        let status = rpc_request(stream, "<get_cc_status/>").ok();
        Ok((results, status))
    })?;
    let tasks = parse_tasks(&results_xml, projects)?;
    let status = status_xml.as_deref().and_then(parse_client_status);
    Ok((endpoint, tasks, status))
}

pub fn fetch_recent_tasks(
    host: Option<&str>,
    manual_port: Option<u16>,
    projects: &[ProjectData],
) -> Result<(String, Vec<Task>), String> {
    let (endpoint, xml) = with_endpoint(host, manual_port, |stream| {
        rpc_request(stream, "<get_old_results/>")
    })?;
    Ok((endpoint, parse_old_results(&xml, projects)?))
}

fn with_endpoint<T>(
    host: Option<&str>,
    manual_port: Option<u16>,
    mut operation: impl FnMut(&mut TcpStream) -> Result<T, String>,
) -> Result<(String, T), String> {
    let host = normalize_loopback(host.unwrap_or("127.0.0.1"))?;
    if manual_port == Some(0) {
        return Err("The GUI RPC port must be between 1 and 65535.".to_owned());
    }
    let mut errors = Vec::new();
    for port in candidate_ports(manual_port) {
        let address = if host.contains(':') {
            format!("[{host}]:{port}")
        } else {
            format!("{host}:{port}")
        };
        match connect_stream(&host, port) {
            Ok(mut stream) => match operation(&mut stream) {
                Ok(value) => return Ok((address, value)),
                Err(error) => errors.push(format!("{port}: {error}")),
            },
            Err(error) => errors.push(format!("{port}: {error}")),
        }
    }
    Err(format!(
        "Could not read from the local BOINC client. Tried {}.",
        errors.join(", ")
    ))
}

fn normalize_loopback(host: &str) -> Result<String, String> {
    if host.eq_ignore_ascii_case("localhost") || host == "127.0.0.1" {
        return Ok("127.0.0.1".to_owned());
    }
    if host == "::1" {
        return Ok("::1".to_owned());
    }
    match host.parse::<IpAddr>() {
        Ok(address) if address.is_loopback() => Ok(address.to_string()),
        _ => Err(
            "For security, this version connects only to a BOINC client on this computer."
                .to_owned(),
        ),
    }
}

fn candidate_ports(manual_port: Option<u16>) -> Vec<u16> {
    if let Some(port) = manual_port {
        return vec![port];
    }

    let mut ports = Vec::new();
    if let Some(port) = discover_configured_port() {
        ports.push(port);
    }
    if !ports.contains(&DEFAULT_PORT) {
        ports.push(DEFAULT_PORT);
    }
    ports
}

fn discover_configured_port() -> Option<u16> {
    config_paths().into_iter().find_map(|path| {
        let content = std::fs::read_to_string(path).ok()?;
        let document = Document::parse(&content).ok()?;
        let value = document
            .descendants()
            .find(|node| node.has_tag_name("gui_rpc_port"))?
            .text()?
            .trim()
            .parse::<u16>()
            .ok()?;
        (value > 0).then_some(value)
    })
}

fn config_paths() -> Vec<PathBuf> {
    let mut paths = Vec::new();
    if let Some(program_data) = std::env::var_os("ProgramData") {
        paths.push(PathBuf::from(&program_data).join("BOINC/cc_config.xml"));
        paths.push(PathBuf::from(&program_data).join("BOINC Data/cc_config.xml"));
    }
    paths.push(PathBuf::from("/var/lib/boinc-client/cc_config.xml"));
    paths.push(PathBuf::from("/var/lib/boinc/cc_config.xml"));
    if let Some(home) = std::env::var_os("HOME") {
        paths.push(
            PathBuf::from(&home).join("Library/Application Support/BOINC Data/cc_config.xml"),
        );
        paths.push(PathBuf::from(&home).join("BOINC/cc_config.xml"));
    }
    paths
}

fn fetch_from_endpoint(host: &str, port: u16) -> Result<DashboardData, String> {
    let address = if host.contains(':') {
        format!("[{host}]:{port}")
    } else {
        format!("{host}:{port}")
    };
    let mut stream = connect_stream(host, port)?;

    let version_response = rpc_request(&mut stream, "<exchange_versions><major>1</major><minor>0</minor><release>0</release></exchange_versions>").ok();
    let version = version_response.as_deref().and_then(client_version);

    let projects_response = rpc_request(&mut stream, "<get_project_status/>")?;
    let results_response = rpc_request(&mut stream, "<get_results/>")?;
    let old_results_response = rpc_request(&mut stream, "<get_old_results/>").ok();
    let client_status = rpc_request(&mut stream, "<get_cc_status/>")
        .ok()
        .and_then(|xml| parse_client_status(&xml));
    let host_info = rpc_request(&mut stream, "<get_host_info/>")
        .ok()
        .and_then(|xml| parse_host_info(&xml));
    let projects = parse_projects(&projects_response)?;
    let mut tasks = parse_tasks(&results_response, &projects)?;
    if let Some(xml) = old_results_response {
        tasks.extend(parse_old_results(&xml, &projects)?);
    }
    tasks = dedupe_tasks(tasks);

    Ok(DashboardData {
        endpoint: address,
        client_version: version,
        projects,
        tasks,
        client_status,
        host_info,
    })
}

fn parse_host_info(xml: &str) -> Option<HostInfo> {
    let document = Document::parse(xml).ok()?;
    let host = document
        .descendants()
        .find(|node| node.has_tag_name("host_info"))?;
    let coprocessors = host
        .children()
        .find(|node| node.has_tag_name("coprocs"))
        .into_iter()
        .flat_map(|node| node.children().filter(|child| child.is_element()))
        .filter_map(|node| {
            let kind = node
                .tag_name()
                .name()
                .strip_prefix("coproc_")?
                .replace('_', " ");
            let peak_flops = numeric_child(node, "peak_flops");
            let count = integer_child(node, "count").and_then(|value| u32::try_from(value).ok());
            (peak_flops.is_some() || count.is_some()).then(|| CoprocessorInfo {
                kind: kind.to_ascii_uppercase(),
                name: child_text(node, "name").unwrap_or_else(|| kind.clone()),
                count,
                peak_flops,
            })
        })
        .collect();
    Some(HostInfo {
        cpu_count: integer_child(host, "p_ncpus").and_then(|value| u32::try_from(value).ok()),
        cpu_model: child_text(host, "p_model"),
        memory_bytes: numeric_child(host, "m_nbytes"),
        cpu_peak_flops: numeric_child(host, "p_fpops"),
        coprocessors,
    })
}

fn connect_stream(host: &str, port: u16) -> Result<TcpStream, String> {
    let address = if host.contains(':') {
        format!("[{host}]:{port}")
    } else {
        format!("{host}:{port}")
    };
    let socket_address: SocketAddr = address
        .parse()
        .map_err(|error| format!("Invalid local address: {error}"))?;
    let stream = TcpStream::connect_timeout(&socket_address, RPC_TIMEOUT)
        .map_err(|error| format!("BOINC is not reachable ({error})"))?;
    stream
        .set_read_timeout(Some(RPC_TIMEOUT))
        .map_err(|error| error.to_string())?;
    stream
        .set_write_timeout(Some(RPC_TIMEOUT))
        .map_err(|error| error.to_string())?;
    Ok(stream)
}

fn parse_client_status(xml: &str) -> Option<ClientStatus> {
    let document = Document::parse(xml).ok()?;
    let status = document
        .descendants()
        .find(|node| node.has_tag_name("cc_status"))?;
    Some(ClientStatus {
        task_suspend_reason: integer_child(status, "task_suspend_reason"),
        network_suspend_reason: integer_child(status, "network_suspend_reason"),
        task_mode: integer_child(status, "task_mode"),
        network_mode: integer_child(status, "network_mode"),
        gpu_mode: integer_child(status, "gpu_mode"),
    })
}

fn rpc_request(stream: &mut TcpStream, request: &str) -> Result<String, String> {
    let xml = format!("<boinc_gui_rpc_request>{request}</boinc_gui_rpc_request>\x03");
    stream
        .write_all(xml.as_bytes())
        .map_err(|error| format!("Could not send BOINC request ({error})"))?;

    let mut response = Vec::with_capacity(16 * 1024);
    let mut chunk = [0_u8; 8192];
    loop {
        let count = stream
            .read(&mut chunk)
            .map_err(|error| format!("No BOINC reply ({error})"))?;
        if count == 0 {
            return Err("BOINC closed the connection before replying".to_owned());
        }
        if let Some(end) = chunk[..count].iter().position(|byte| *byte == 0x03) {
            response.extend_from_slice(&chunk[..end]);
            let reply = String::from_utf8(response)
                .map_err(|error| format!("BOINC sent invalid UTF-8 ({error})"))?;
            if reply.contains("<unauthorized") {
                return Err(
                    "BOINC requires GUI RPC authentication. Check local client access.".into(),
                );
            }
            if reply.contains("<error>") {
                if let Ok(doc) = Document::parse(&reply) {
                    if let Some(message) = child_text(doc.root_element(), "error") {
                        return Err(format!("BOINC RPC error: {message}"));
                    }
                }
            }
            return Ok(reply);
        }
        response.extend_from_slice(&chunk[..count]);
        if response.len() > MAX_RESPONSE_BYTES {
            return Err("BOINC reply exceeded the 32 MiB safety limit".to_owned());
        }
    }
}

fn client_version(xml: &str) -> Option<String> {
    let document = Document::parse(xml).ok()?;
    let version = document
        .descendants()
        .find(|node| node.has_tag_name("server_version"))?;
    let major = child_text(version, "major")?;
    let minor = child_text(version, "minor").unwrap_or_else(|| "0".to_owned());
    let release = child_text(version, "release").unwrap_or_else(|| "0".to_owned());
    Some(format!("{major}.{minor}.{release}"))
}

fn parse_projects(xml: &str) -> Result<Vec<ProjectData>, String> {
    let document = Document::parse(xml)
        .map_err(|error| format!("Could not parse BOINC project list: {error}"))?;
    let projects_node = document
        .descendants()
        .find(|node| node.has_tag_name("projects"));
    let mut projects = Vec::new();
    {
        let projects_node = projects_node.ok_or("Missing BOINC projects_node in RPC response")?;
        for project in projects_node
            .children()
            .filter(|node| node.has_tag_name("project"))
        {
            let url = child_text(project, "master_url")
                .or_else(|| child_text(project, "project_url"))
                .unwrap_or_default();
            if url.is_empty() {
                continue;
            }
            let name = child_text(project, "project_name")
                .or_else(|| child_text(project, "name"))
                .unwrap_or_else(|| project_label(&url));
            let host_total_credit = numeric_child(project, "host_total_credit");
            let host_average_credit = numeric_child(project, "host_expavg_credit");
            let user_total_credit = numeric_child(project, "user_total_credit");
            let user_average_credit = numeric_child(project, "user_expavg_credit");
            projects.push(ProjectData {
                name,
                url,
                host_total_credit,
                host_average_credit,
                user_total_credit,
                user_average_credit,
            });
        }
    }
    Ok(projects)
}

fn parse_tasks(xml: &str, projects: &[ProjectData]) -> Result<Vec<Task>, String> {
    let document = Document::parse(xml)
        .map_err(|error| format!("Could not parse BOINC task list: {error}"))?;
    let by_url: HashMap<&str, &str> = projects
        .iter()
        .map(|project| (project.url.as_str(), project.name.as_str()))
        .collect();
    let results_node = document
        .descendants()
        .find(|node| node.has_tag_name("results"));
    let mut tasks = Vec::new();
    {
        let results_node = results_node.ok_or("Missing BOINC results_node in RPC response")?;
        for result in results_node
            .children()
            .filter(|node| node.has_tag_name("result"))
        {
            let name = child_text(result, "name").unwrap_or_else(|| "Unnamed task".to_owned());
            let project_url = child_text(result, "project_url").unwrap_or_default();
            let project_name = by_url
                .get(project_url.as_str())
                .copied()
                .map(str::to_owned)
                .unwrap_or_else(|| project_label(&project_url));
            let active_task = result
                .children()
                .find(|node| node.has_tag_name("active_task"));
            let active_state = active_task.and_then(|node| child_text(node, "active_task_state"));
            let scheduler_state =
                active_task.and_then(|node| integer_child(node, "scheduler_state"));
            let state = child_text(result, "state")
                .and_then(|value| value.parse::<i32>().ok())
                .unwrap_or(-1);
            let ready_to_report = bool_child(result, "ready_to_report");
            let got_server_ack = bool_child(result, "got_server_ack");
            let mut status = task_status(
                state,
                active_state.as_deref(),
                scheduler_state,
                active_task,
                ready_to_report,
                got_server_ack,
            );
            if status.successful()
                && integer_child(result, "exit_status").is_some_and(|code| code != 0)
            {
                status = if got_server_ack {
                    TaskStatus::ReportedWithError
                } else {
                    TaskStatus::ComputationError
                };
            }
            if status.successful() && state != 5 {
                status = TaskStatus::UnknownStatus;
            }
            let completed = state == 5 && status.successful();
            let progress = active_task
                .and_then(|node| child_text(node, "fraction_done"))
                .and_then(|value| value.parse::<f64>().ok())
                .filter(|value| value.is_finite())
                .map(|value| value.clamp(0.0, 1.0));
            let remaining_seconds = active_task
                .and_then(|node| child_text(node, "estimated_cpu_time_remaining"))
                .or_else(|| child_text(result, "estimated_cpu_time_remaining"))
                .and_then(|value| value.parse::<f64>().ok())
                .filter(|value| value.is_finite() && *value >= 0.0);
            let deadline = child_text(result, "report_deadline")
                .and_then(|value| value.parse::<f64>().ok())
                .filter(|value| value.is_finite() && *value > 0.0);
            let resource = child_text(result, "resources").filter(|value| !value.trim().is_empty());
            let plan_class = child_text(result, "plan_class");
            let resource_kind = classify_resource(resource.as_deref(), plan_class.as_deref());
            let cpu_count = resource.as_deref().and_then(cpu_count_from_resources);
            let current_cpu_time =
                active_task.and_then(|node| numeric_child(node, "current_cpu_time"));
            let elapsed_time = active_task.and_then(|node| numeric_child(node, "elapsed_time"));
            let progress_rate = active_task.and_then(|node| numeric_child(node, "progress_rate"));
            let working_set_size_smoothed =
                active_task.and_then(|node| numeric_child(node, "working_set_size_smoothed"));
            let slot = active_task.and_then(|node| integer_child(node, "slot"));
            let scheduler_wait = bool_child(result, "scheduler_wait");
            let scheduler_wait_reason = child_text(result, "scheduler_wait_reason");
            let network_wait = bool_child(result, "network_wait");
            let suspended_via_gui = bool_child(result, "suspended_via_gui");
            let coproc_missing = bool_child(result, "coproc_missing");
            tasks.push(Task {
                id: format!("{project_url}::{name}"),
                name,
                project_name,
                project_url,
                application: child_text(result, "app_name"),
                status,
                scheduler_state,
                progress,
                progress_rate,
                remaining_seconds,
                deadline,
                resource,
                resource_kind,
                cpu_count,
                final_cpu_time: numeric_child(result, "final_cpu_time"),
                final_elapsed_time: numeric_child(result, "final_elapsed_time"),
                current_cpu_time,
                elapsed_time,
                received_time: numeric_child(result, "received_time"),
                working_set_size_smoothed,
                slot,
                scheduler_wait,
                scheduler_wait_reason,
                network_wait,
                suspended_via_gui,
                coproc_missing,
                ready_to_report,
                got_server_ack,
                completed,
                reported: got_server_ack,
                completed_at: numeric_child(result, "completed_time"),
            });
        }
    }
    Ok(tasks)
}

fn parse_old_results(xml: &str, projects: &[ProjectData]) -> Result<Vec<Task>, String> {
    let document = Document::parse(xml)
        .map_err(|error| format!("Could not parse BOINC recent results: {error}"))?;
    let by_url: HashMap<&str, &str> = projects
        .iter()
        .map(|project| (project.url.as_str(), project.name.as_str()))
        .collect();
    let old_results_node = document
        .descendants()
        .find(|node| node.has_tag_name("old_results"));
    let mut tasks = Vec::new();
    {
        let old_results_node =
            old_results_node.ok_or("Missing BOINC old_results_node in RPC response")?;
        for result in old_results_node
            .children()
            .filter(|node| node.has_tag_name("old_result"))
        {
            let name = child_text(result, "result_name")
                .unwrap_or_else(|| "Recently reported task".to_owned());
            let project_url = child_text(result, "project_url").unwrap_or_default();
            let project_name = by_url
                .get(project_url.as_str())
                .copied()
                .map(str::to_owned)
                .unwrap_or_else(|| project_label(&project_url));
            let successful = child_text(result, "exit_status")
                .and_then(|value| value.parse::<i32>().ok())
                == Some(0);
            tasks.push(Task {
                id: format!("{project_url}::{name}"),
                name,
                project_name,
                project_url,
                application: child_text(result, "app_name"),
                status: if successful {
                    TaskStatus::ReportedRecently
                } else {
                    TaskStatus::ReportedWithError
                },
                scheduler_state: None,
                progress: successful.then_some(1.0),
                progress_rate: None,
                remaining_seconds: None,
                deadline: None,
                resource: None,
                resource_kind: ResourceKind::Unknown,
                cpu_count: None,
                final_cpu_time: numeric_child(result, "cpu_time"),
                final_elapsed_time: numeric_child(result, "elapsed_time"),
                current_cpu_time: None,
                elapsed_time: None,
                received_time: numeric_child(result, "create_time"),
                working_set_size_smoothed: None,
                slot: None,
                scheduler_wait: false,
                scheduler_wait_reason: None,
                network_wait: false,
                suspended_via_gui: false,
                coproc_missing: false,
                ready_to_report: false,
                got_server_ack: true,
                completed: successful,
                reported: true,
                completed_at: numeric_child(result, "completed_time"),
            });
        }
    }
    Ok(tasks)
}

fn task_status(
    state: i32,
    active_state: Option<&str>,
    scheduler_state: Option<i32>,
    active_task: Option<Node<'_, '_>>,
    ready_to_report: bool,
    got_server_ack: bool,
) -> TaskStatus {
    match state {
        3 => return TaskStatus::ComputationError,
        6 => return TaskStatus::Aborted,
        7 => return TaskStatus::UploadFailed,
        _ => {}
    }
    match active_state {
        Some("6") => return TaskStatus::Aborted,
        Some("7") => return TaskStatus::CouldNotStart,
        _ => {}
    }
    if got_server_ack {
        return TaskStatus::Reported;
    }
    if ready_to_report || state == 5 {
        return TaskStatus::ReadyToReport;
    }
    if active_task.is_some() {
        if scheduler_state == Some(1) {
            return TaskStatus::WaitingToRun;
        }
        return match active_state.and_then(|value| value.parse::<i32>().ok()) {
            Some(1) => TaskStatus::Running,
            Some(5) | Some(8) => TaskStatus::Stopping,
            Some(6) => TaskStatus::Aborted,
            Some(7) => TaskStatus::CouldNotStart,
            Some(9) => TaskStatus::Suspended,
            Some(10) => TaskStatus::Finishing,
            Some(2..=4) => TaskStatus::WrappingUp,
            Some(0) | None => TaskStatus::WaitingToRun,
            _ => TaskStatus::Active,
        };
    }
    match state {
        0 | 2 => TaskStatus::ReadyToStart,
        1 => TaskStatus::Downloading,
        3 => TaskStatus::ComputationError,
        4 => TaskStatus::Uploading,
        5 => TaskStatus::ReadyToReport,
        6 => TaskStatus::Aborted,
        7 => TaskStatus::UploadFailed,
        _ => TaskStatus::UnknownStatus,
    }
}

fn classify_resource(resources: Option<&str>, plan_class: Option<&str>) -> ResourceKind {
    let details = [resources, plan_class]
        .into_iter()
        .flatten()
        .collect::<Vec<_>>()
        .join(" ")
        .to_ascii_lowercase();
    if ["gpu", "cuda", "opencl", "nvidia", "radeon"]
        .iter()
        .any(|needle| details.contains(needle))
        || details
            .split(|c: char| !c.is_ascii_alphanumeric())
            .any(|word| matches!(word, "amd" | "ati"))
    {
        ResourceKind::Gpu
    } else {
        ResourceKind::Cpu
    }
}

fn cpu_count_from_resources(resources: &str) -> Option<f64> {
    let lowered = resources.to_ascii_lowercase();
    let cpu_index = lowered.find("cpu")?;
    let preceding = resources[..cpu_index].trim_end();
    let token = preceding.split_whitespace().last()?;
    let numeric = token
        .trim_start_matches('(')
        .trim_end_matches(|character: char| !character.is_ascii_digit() && character != '.');
    let count = numeric.parse::<f64>().ok()?;
    (count.is_finite() && count >= 0.0).then_some(count)
}

pub fn dedupe_tasks(tasks: Vec<Task>) -> Vec<Task> {
    let mut indexes = HashMap::new();
    let mut deduplicated: Vec<Task> = Vec::new();
    for task in tasks {
        if let Some(index) = indexes.get(&task.id).copied() {
            let existing: &mut Task = &mut deduplicated[index];
            if existing.resource_kind == ResourceKind::Unknown {
                existing.resource_kind = task.resource_kind;
            }
            if existing.application.is_none() {
                existing.application = task.application;
            }
            if existing.final_cpu_time.is_none() {
                existing.final_cpu_time = task.final_cpu_time;
            }
            if existing.final_elapsed_time.is_none() {
                existing.final_elapsed_time = task.final_elapsed_time;
            }
            if existing.received_time.is_none() {
                existing.received_time = task.received_time;
            }
            if existing.completed_at.is_none() {
                existing.completed_at = task.completed_at;
            }
            if !existing.status.failed()
                && (task.status.failed() || (!existing.completed && task.completed))
            {
                existing.status = task.status;
            }
            existing.completed = existing.status.successful();
            existing.reported |= task.reported;
            if existing.reported && existing.completed {
                existing.status = TaskStatus::Reported;
                existing.progress = Some(1.0);
            }
            existing.ready_to_report =
                !existing.reported && (existing.ready_to_report || task.ready_to_report);
            existing.got_server_ack |= task.got_server_ack;
        } else {
            indexes.insert(task.id.clone(), deduplicated.len());
            deduplicated.push(task);
        }
    }
    deduplicated
}

fn child_text(node: Node<'_, '_>, name: &str) -> Option<String> {
    node.children()
        .find(|child| child.has_tag_name(name))?
        .text()
        .map(str::trim)
        .filter(|text| !text.is_empty())
        .map(str::to_owned)
}

fn numeric_child(node: Node<'_, '_>, name: &str) -> Option<f64> {
    child_text(node, name)
        .and_then(|value| value.parse::<f64>().ok())
        .filter(|value| value.is_finite() && *value >= 0.0)
}

fn integer_child(node: Node<'_, '_>, name: &str) -> Option<i32> {
    child_text(node, name).and_then(|value| value.parse::<i32>().ok())
}

fn bool_child(node: Node<'_, '_>, name: &str) -> bool {
    let Some(child) = node.children().find(|child| child.has_tag_name(name)) else {
        return false;
    };
    child
        .text()
        .map(str::trim)
        .map(|value| !matches!(value, "" | "0" | "false" | "FALSE"))
        .unwrap_or(true)
}

fn project_label(url: &str) -> String {
    url.trim_end_matches('/')
        .rsplit('/')
        .next()
        .filter(|part| !part.is_empty())
        .unwrap_or("BOINC project")
        .replace("_", " ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_successful_results_enter_history() {
        use crate::{empty_history, update_history, DashboardSnapshot, HardwareTelemetry};
        let mut history = empty_history();
        let mut snapshot = DashboardSnapshot {
            sequence: 1, endpoint: "local".into(), client_version: None, projects: vec![],
            tasks: parse_tasks("<results><result><name>x</name><state>2</state></result><result><name>done</name><state>5</state></result></results>", &[]).unwrap(),
            client_status: None, host_info: None, hardware_telemetry: HardwareTelemetry::default()
        };
        update_history(&mut history, &snapshot, "2026-01-01T00:00:00Z");
        assert_eq!(history["completions"].as_array().unwrap().len(), 0);
        snapshot.tasks = parse_tasks(
            "<results><result><name>x</name><state>5</state></result></results>",
            &[],
        )
        .unwrap();
        snapshot.tasks.extend(parse_old_results("<old_results><old_result><result_name>bad</result_name><exit_status>1</exit_status><completed_time>1767225605</completed_time></old_result></old_results>", &[]).unwrap());
        for _ in 0..2 {
            update_history(&mut history, &snapshot, "2026-01-01T00:00:10Z");
            assert_eq!(history["completions"].as_array().unwrap().len(), 1);
            assert_eq!(history["completions"][0]["taskName"], "x");
        }
    }

    #[test]
    fn rejects_missing_results_and_non_gpu_architectures() {
        assert!(parse_tasks("<unauthorized/>", &[]).is_err());
        assert_eq!(
            classify_resource(None, Some("native_amd64")),
            ResourceKind::Cpu
        );
        assert_eq!(
            classify_resource(None, Some("ati_opencl")),
            ResourceKind::Gpu
        );
    }

    #[test]
    fn failures_override_reporting_flags_and_duplicate_successes() {
        for (state, code, expected) in [
            (3, 0, TaskStatus::ComputationError),
            (6, 0, TaskStatus::Aborted),
            (7, 0, TaskStatus::UploadFailed),
            (5, 1, TaskStatus::ReportedWithError),
        ] {
            let xml = format!("<results><result><name>x</name><state>{state}</state><exit_status>{code}</exit_status><ready_to_report>1</ready_to_report><got_server_ack>1</got_server_ack></result></results>");
            let failed = parse_tasks(&xml, &[]).unwrap().remove(0);
            assert_eq!(failed.status, expected);
            assert!(!failed.completed);
            let success = parse_old_results("<old_results><old_result><result_name>x</result_name><exit_status>0</exit_status></old_result></old_results>",&[]).unwrap().remove(0);
            for pair in [vec![success.clone(), failed.clone()], vec![failed, success]] {
                let results = dedupe_tasks(pair);
                assert_eq!(results.len(), 1);
                assert!(!results[0].completed);
            }
        }
    }

    #[test]
    fn parses_project_and_live_task_fields() {
        let projects = r#"<boinc_gui_rpc_reply><projects><project><master_url>https://example.test/</master_url><project_name>Sample Science</project_name><host_total_credit>42.5</host_total_credit><host_expavg_credit>1.25</host_expavg_credit><user_total_credit>123.5</user_total_credit><user_expavg_credit>2.25</user_expavg_credit></project></projects></boinc_gui_rpc_reply>"#;
        let results = r#"<boinc_gui_rpc_reply><results><result><name>unit_42</name><project_url>https://example.test/</project_url><app_name>sample_app</app_name><state>2</state><report_deadline>1900000000</report_deadline><estimated_cpu_time_remaining>120</estimated_cpu_time_remaining><resources>0.5 CPUs + 1 NVIDIA GPU</resources><ready_to_report>0</ready_to_report><got_server_ack>0</got_server_ack><final_cpu_time>4.5</final_cpu_time><received_time>1700000000</received_time><active_task><active_task_state>1</active_task_state><scheduler_state>2</scheduler_state><fraction_done>0.375</fraction_done><current_cpu_time>3.25</current_cpu_time><elapsed_time>4</elapsed_time><progress_rate>0.001</progress_rate><working_set_size_smoothed>1048576</working_set_size_smoothed><slot>2</slot><estimated_cpu_time_remaining>118.5</estimated_cpu_time_remaining></active_task></result></results></boinc_gui_rpc_reply>"#;
        let project_list = parse_projects(projects).unwrap();
        let tasks = parse_tasks(results, &project_list).unwrap();
        assert_eq!(project_list[0].name, "Sample Science");
        assert_eq!(project_list[0].host_total_credit, Some(42.5));
        assert_eq!(project_list[0].host_average_credit, Some(1.25));
        assert_eq!(project_list[0].user_total_credit, Some(123.5));
        assert_eq!(project_list[0].user_average_credit, Some(2.25));
        assert_eq!(tasks[0].project_name, "Sample Science");
        assert_eq!(tasks[0].progress, Some(0.375));
        assert_eq!(tasks[0].remaining_seconds, Some(118.5));
        assert_eq!(tasks[0].status, TaskStatus::Running);
        assert_eq!(tasks[0].resource_kind, ResourceKind::Gpu);
        assert_eq!(tasks[0].cpu_count, Some(0.5));
        assert_eq!(tasks[0].scheduler_state, Some(2));
        assert_eq!(tasks[0].progress_rate, Some(0.001));
        assert_eq!(tasks[0].working_set_size_smoothed, Some(1_048_576.0));
        assert_eq!(tasks[0].slot, Some(2));
        assert_eq!(tasks[0].current_cpu_time, Some(3.25));
        assert_eq!(tasks[0].final_cpu_time, Some(4.5));
        assert!(!tasks[0].reported);
    }

    #[test]
    fn unknown_active_state_with_progress_is_waiting_to_run() {
        let xml = r#"<boinc_gui_rpc_reply><results><result><name>queued</name><project_url>https://example.test/</project_url><state>2</state><resources> </resources><active_task><active_task_state>0</active_task_state><scheduler_state>1</scheduler_state><fraction_done>0.42</fraction_done></active_task></result></results></boinc_gui_rpc_reply>"#;
        let task = parse_tasks(xml, &[]).unwrap().remove(0);
        assert_eq!(task.status, TaskStatus::WaitingToRun);
        assert_eq!(task.progress, Some(0.42));
        assert_eq!(task.resource, None);
        assert_eq!(task.resource_kind, ResourceKind::Cpu);
        assert_eq!(task.cpu_count, None);
    }

    #[test]
    fn parses_old_results_and_deduplicates_result_ids() {
        let project_url = "https://example.test/";
        let projects = [];
        let current = format!(
            r#"<boinc_gui_rpc_reply><results><result><name>same_name</name><project_url>{project_url}</project_url><state>5</state><ready_to_report>1</ready_to_report><got_server_ack>0</got_server_ack></result></results></boinc_gui_rpc_reply>"#
        );
        let old = format!(
            r#"<boinc_gui_rpc_reply><old_results><old_result><result_name>same_name</result_name><project_url>{project_url}</project_url><app_name>sample_app</app_name><exit_status>0</exit_status><cpu_time>12.5</cpu_time><elapsed_time>14</elapsed_time><completed_time>1700000123</completed_time></old_result><old_result><result_name>reported_elsewhere</result_name><project_url>{project_url}</project_url><exit_status>0</exit_status></old_result></old_results></boinc_gui_rpc_reply>"#
        );
        let mut tasks = parse_tasks(&current, &projects).unwrap();
        tasks[0].progress = Some(0.42);
        tasks.extend(parse_old_results(&old, &projects).unwrap());
        let tasks = dedupe_tasks(tasks);
        assert_eq!(tasks.len(), 2);
        assert_eq!(tasks[0].status, TaskStatus::Reported);
        assert_eq!(tasks[1].status, TaskStatus::ReportedRecently);
        assert_eq!(tasks[0].progress, Some(1.0));
        assert_eq!(tasks[0].final_cpu_time, Some(12.5));
        assert_eq!(tasks[0].completed_at, Some(1_700_000_123.0));
    }

    #[test]
    fn parses_client_suspend_reason_and_flag_elements() {
        let xml = r#"<boinc_gui_rpc_reply><cc_status><task_suspend_reason>2</task_suspend_reason><network_suspend_reason>0</network_suspend_reason><task_mode>1</task_mode><network_mode>2</network_mode><gpu_mode>1</gpu_mode></cc_status></boinc_gui_rpc_reply>"#;
        let status = parse_client_status(xml).unwrap();
        assert_eq!(status.task_suspend_reason, Some(2));
        assert_eq!(status.network_suspend_reason, Some(0));
        let flagged = Document::parse("<result><scheduler_wait/></result>").unwrap();
        assert!(bool_child(flagged.root_element(), "scheduler_wait"));
    }

    #[test]
    fn rejects_non_loopback_hosts() {
        assert!(normalize_loopback("192.0.2.10").is_err());
        assert_eq!(normalize_loopback("localhost").unwrap(), "127.0.0.1");
    }

    #[test]
    fn maps_non_active_result_states() {
        assert_eq!(
            task_status(0, None, None, None, false, false),
            TaskStatus::ReadyToStart
        );
        assert_eq!(
            task_status(4, None, None, None, false, false),
            TaskStatus::Uploading
        );
        assert_eq!(
            task_status(7, None, None, None, false, false),
            TaskStatus::UploadFailed
        );
    }
}

#[test]
fn parenthesized_cpu_fraction() {
    assert_eq!(cpu_count_from_resources("(0.5 CPUs)"), Some(0.5));
    assert_eq!(cpu_count_from_resources("-1 CPUs"), None);
}
