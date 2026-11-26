use axum::{
    http::{header, StatusCode},
    response::{IntoResponse, Response},
};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    fs::{self, File},
    io::{self, Read},
    path::{Path, PathBuf},
    time::{Duration, SystemTime},
};

const SCHEMA: &str = "vasp-dashboard-runtime-v1";
const MAX_STATE: u64 = 2 * 1024 * 1024;
const STALE_AFTER: Duration = Duration::from_secs(30);

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
enum Health {
    Live,
    Stale,
    Unavailable,
    Failed,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
enum Fault {
    SourceUnreachable,
    SourceHttp,
    SourceInvalid,
    SourceStale,
    SourceClock,
    StateTooLarge,
    StateMissing,
    StateInvalid,
    CollectorStale,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct State {
    schema: String,
    status: Health,
    error: Option<Fault>,
    checked_at: Option<String>,
    snapshot: Option<Snapshot>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Snapshot {
    at: String,
    source_id: String,
    machine: Machine,
    run_id: String,
    protocol: String,
    campaign_state: Option<String>,
    agents: Vec<Agent>,
    tasks: Vec<Task>,
    gates: BTreeMap<String, Gate>,
    invocations: Vec<Invocation>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Machine {
    id: String,
    name: String,
    os: Option<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Agent {
    id: String,
    role: Option<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Task {
    id: String,
    owner: String,
    stage: Option<String>,
    #[serde(rename = "type")]
    task_type: Option<String>,
    state: String,
    created_at: Option<String>,
    updated_at: Option<String>,
    source_peer: Option<String>,
    source_task_id: Option<String>,
    review_of_task_id: Option<String>,
    callback_peer: Option<String>,
    artifact_ids: Vec<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
enum Decision {
    Unknown,
    Passed,
    Failed,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Gate {
    decision: Decision,
    at: Option<String>,
    review_task_id: Option<String>,
    evidence: Vec<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Invocation {
    peer: String,
    task_id: String,
    started_at: String,
    finished_at: Option<String>,
    requested_model: Option<String>,
    requested_effort: Option<String>,
    verified_model: Option<String>,
    verified_effort: Option<String>,
    read_only_verified: bool,
    reference: String,
    usage: Vec<Usage>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Usage {
    #[serde(skip_serializing_if = "Option::is_none")]
    input_tokens: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    cached_input_tokens: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    cache_write_input_tokens: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    output_tokens: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    reasoning_output_tokens: Option<u64>,
}

fn open_state(path: &Path) -> io::Result<File> {
    if !fs::symlink_metadata(path)?.file_type().is_file() {
        return Err(io::Error::new(io::ErrorKind::InvalidData, "expected a regular file"));
    }
    File::open(path)
}

fn from_file(path: &Path) -> io::Result<(State, SystemTime)> {
    let file = open_state(path)?;
    let modified = file.metadata()?.modified()?;
    let mut bytes = Vec::new();
    file.take(MAX_STATE + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > MAX_STATE {
        return Err(io::Error::new(io::ErrorKind::InvalidData, "state exceeds size limit"));
    }
    let state: State = serde_json::from_slice(&bytes)?;
    let valid_gates = state.snapshot.as_ref().map_or(true, |snapshot| {
        snapshot.gates.len() == 13
            && (0..13).all(|stage| snapshot.gates.contains_key(&format!("P{stage}")))
    });
    if state.schema != SCHEMA
        || !valid_gates
        || (matches!(state.status, Health::Live | Health::Stale) && state.snapshot.is_none())
    {
        return Err(io::Error::new(io::ErrorKind::InvalidData, "invalid runtime state"));
    }
    Ok((state, modified))
}

fn missing(status: Health, error: Fault) -> State {
    State {
        schema: SCHEMA.into(),
        status,
        error: Some(error),
        checked_at: None,
        snapshot: None,
    }
}

fn load(path: &Path) -> State {
    let (mut state, modified) = match from_file(path) {
        Ok(result) => result,
        Err(error) if error.kind() == io::ErrorKind::NotFound => {
            return missing(Health::Unavailable, Fault::StateMissing);
        }
        Err(_) => return missing(Health::Failed, Fault::StateInvalid),
    };
    if matches!(state.status, Health::Live)
        && modified.elapsed().is_ok_and(|elapsed| elapsed > STALE_AFTER)
    {
        state.status = Health::Stale;
        state.error = Some(Fault::CollectorStale);
    }
    state
}

pub async fn response(path: PathBuf) -> Response {
    let state = tokio::task::spawn_blocking(move || load(&path))
        .await
        .unwrap_or_else(|_| missing(Health::Failed, Fault::StateInvalid));
    let status = match state.status {
        Health::Live | Health::Stale => StatusCode::OK,
        Health::Unavailable | Health::Failed => StatusCode::SERVICE_UNAVAILABLE,
    };
    (
        status,
        [
            (header::CONTENT_TYPE, "application/json; charset=utf-8"),
            (header::CACHE_CONTROL, "no-store"),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
        ],
        serde_json::to_vec(&state).expect("runtime state contains only JSON types"),
    )
        .into_response()
}
