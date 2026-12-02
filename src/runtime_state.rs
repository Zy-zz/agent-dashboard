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

pub const VASP_SCHEMA: &str = "vasp-dashboard-runtime-v1";
pub const ALTIUM_SCHEMA: &str = "altium-dashboard-runtime-v1";
pub const ENVI_SCHEMA: &str = "envi-dashboard-runtime-v1";
pub const TECPLOT_SCHEMA: &str = "tecplot-dashboard-runtime-v1";
pub const OSS4_SCHEMA: &str = "oss4-dashboard-runtime-v1";
const MAX_STATE: u64 = 8 * 1024 * 1024;
const MAX_ASSIGNMENT_CHARS: usize = 16_000;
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
    SourceTooLarge,
    SourceStale,
    SourceStopped,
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
    #[serde(skip_serializing_if = "Option::is_none")]
    pricing: Option<Pricing>,
    #[serde(skip_serializing_if = "Option::is_none")]
    phases: Option<Vec<AltiumPhase>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    responses: Option<Vec<AltiumResponse>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    workflow: Option<Vec<WorkflowStage>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    groups: Option<Vec<AgentGroup>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    active_group_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    codex_weekly: Option<CodexWeeklyQuota>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct AgentGroup {
    id: String,
    name: String,
    stages: Vec<String>,
    status: String,
    created_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    archived_at: Option<String>,
    launched_by: String,
    peers: Vec<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct CodexWeeklyQuota {
    used_percent: f64,
    remaining_percent: f64,
    window_minutes: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    resets_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    observed_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    plan_type: Option<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct WorkflowStage {
    id: String,
    name: String,
    phase: String,
    criterion: String,
    authorized: bool,
    depends: Vec<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct AltiumPhase {
    id: String,
    name: String,
    status: String,
    criterion: Option<String>,
    depends: Vec<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct AltiumResponse {
    peer: String,
    at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    start: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    output_tokens: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    usd: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    group_id: Option<String>,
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
    #[serde(skip_serializing_if = "Option::is_none")]
    model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    effort: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    model_observed: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    tps: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    cost_usd: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    response_count: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    timed_responses: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    priced_responses: Option<u64>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Task {
    id: String,
    owner: String,
    stage: Option<String>,
    #[serde(rename = "type")]
    task_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    summary: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    assignment: Option<Assignment>,
    state: String,
    created_at: Option<String>,
    updated_at: Option<String>,
    source_peer: Option<String>,
    source_task_id: Option<String>,
    review_of_task_id: Option<String>,
    callback_peer: Option<String>,
    artifact_ids: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    group_id: Option<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Assignment {
    text: String,
    redacted: bool,
    truncated: bool,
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
    #[serde(skip_serializing_if = "Option::is_none")]
    observed_at: Option<String>,
    requested_model: Option<String>,
    requested_effort: Option<String>,
    verified_model: Option<String>,
    verified_effort: Option<String>,
    read_only_verified: bool,
    reference: String,
    usage: Vec<Usage>,
    #[serde(skip_serializing_if = "Option::is_none")]
    attribution: Option<Attribution>,
    #[serde(skip_serializing_if = "Option::is_none")]
    usage_gap: Option<UsageGap>,
    #[serde(skip_serializing_if = "Option::is_none")]
    estimated_usd: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    group_id: Option<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
enum PricingSource {
    FlowlineLocalPlist,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Pricing {
    source: PricingSource,
    catalog_updated_ms: Option<u64>,
    #[serde(rename = "cache_mtime_ms", skip_serializing)]
    _legacy_cache_mtime_ms: Option<u64>,
    rates: BTreeMap<String, [f64; 3]>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
enum UsageGap {
    NoUsage,
    Unattributed,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
enum UsageBasis {
    NewSession,
    SessionDelta,
    LiveSession,
    LiveDelta,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Attribution {
    basis: UsageBasis,
    tokens: Usage,
    elapsed_ms: Option<u64>,
    baseline_reference: Option<String>,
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

fn safe_task_text(value: &str, limit: usize) -> bool {
    const PUNCTUATION: &str = " .,+!?-—，。！？、；：（）「」《》·";
    let allowed = |c: char| {
        c.is_ascii_alphanumeric() || ('\u{3400}'..='\u{9fff}').contains(&c) || PUNCTUATION.contains(c)
    };
    if value.trim_matches(' ').is_empty() || value.chars().count() > limit || !value.chars().all(allowed) {
        return false;
    }
    let lower = value.to_ascii_lowercase();
    let private_words = ["token", "secret", "password", "cookie", "bearer", "authorization", "credential"];
    !lower.split(|c: char| !c.is_ascii_alphanumeric()).any(|word| private_words.contains(&word))
        && !["api key", "api-key", "private key", "private-key", "密码", "密钥", "凭据", "口令"]
            .iter()
            .any(|&part| lower.contains(part))
        && !value.split(|c: char| !c.is_ascii_alphanumeric() && c != '-').any(|part| part.len() >= 24)
}

fn validate_pricing(snapshot: &mut Snapshot) {
    let (pricing, invocations) = (&mut snapshot.pricing, &mut snapshot.invocations);
    if let Some(table) = pricing.as_mut() {
        table.catalog_updated_ms = table.catalog_updated_ms.filter(|value| *value <= 8_640_000_000_000_000);
        table.rates.retain(|model, rates| {
            model.len() <= 64
                && model.bytes().all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || b".-".contains(&byte))
                && rates.iter().all(|rate| rate.is_finite() && *rate >= 0.0)
        });
    }
    for call in invocations.iter_mut() {
        let is_priced = call.verified_model.as_deref().is_some_and(|model| {
            pricing.as_ref().is_some_and(|table| table.rates.contains_key(model))
        });
        let has_usage = call.attribution.as_ref().is_some_and(|usage| {
            let tokens = &usage.tokens;
            matches!((tokens.input_tokens, tokens.cached_input_tokens, tokens.output_tokens),
                (Some(input), Some(cached), Some(_)) if cached <= input)
        });
        call.estimated_usd = call.estimated_usd.filter(|usd| is_priced && has_usage && usd.is_finite() && *usd >= 0.0);
    }
    if let Some(table) = pricing.as_mut() {
        table.rates.retain(|model, _| invocations.iter().any(|call| {
            call.estimated_usd.is_some() && call.verified_model.as_ref() == Some(model)
        }));
    }
}

fn valid_groups(snapshot: &Snapshot) -> bool {
    snapshot.groups.as_deref().map_or(snapshot.active_group_id.is_none(), |groups| {
        !groups.is_empty()
            && groups.iter().all(|g| {
                !g.id.is_empty()
                    && g.id.len() <= 40
                    && g.id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
                    && matches!(g.status.as_str(), "active" | "completed" | "archived")
                    && !g.stages.is_empty()
                    && !g.peers.is_empty()
            })
            && snapshot
                .active_group_id
                .as_deref()
                .map_or(true, |aid| groups.iter().any(|g| g.id == aid))
    })
}

fn from_file(path: &Path, schema: &str) -> io::Result<(State, SystemTime)> {
    let file = open_state(path)?;
    let modified = file.metadata()?.modified()?;
    let mut bytes = Vec::new();
    file.take(MAX_STATE + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > MAX_STATE {
        return Err(io::Error::new(io::ErrorKind::InvalidData, "state exceeds size limit"));
    }
    let mut state: State = serde_json::from_slice(&bytes)?;
    let valid_snapshot = state.snapshot.as_ref().map_or(true, |snapshot| match schema {
        ALTIUM_SCHEMA => snapshot.machine.id == "a2a:zy-windows-01"
            && snapshot.invocations.is_empty() && snapshot.pricing.is_none() && snapshot.workflow.is_none(),
        ENVI_SCHEMA | TECPLOT_SCHEMA | OSS4_SCHEMA => snapshot.machine.id == format!("a2a:{}", snapshot.machine.name.to_ascii_lowercase())
            && snapshot.machine.name == if schema == TECPLOT_SCHEMA {
                "CRUCIBLE-WIN-22"
            } else if schema == OSS4_SCHEMA {
                "CRUCIBLE-DEVVM-222"
            } else {
                "CRUCIBLE-WIN-17"
            }
            && snapshot.run_id == if schema == TECPLOT_SCHEMA {
                "tecplot-personal"
            } else if schema == OSS4_SCHEMA {
                "oss4-harbor"
            } else {
                "envi-personal"
            }
            && snapshot.source_id == format!("{}:{}", snapshot.machine.id, snapshot.run_id)
            && snapshot.phases.is_none() && snapshot.responses.is_none()
            && snapshot.workflow.as_deref().is_some_and(|stages| {
                stages.len() >= 2
                    && snapshot.gates.len() == stages.len()
                    && stages.iter().enumerate().all(|(idx, st)| {
                        let expected_id = format!("M{idx}");
                        let valid_deps = if idx == 0 {
                            st.depends.is_empty()
                        } else {
                            !st.depends.is_empty()
                                && st.depends.iter().all(|dep| {
                                    (0..idx).any(|prev| dep == &format!("M{prev}"))
                                })
                        };
                        let valid_gate = snapshot.gates.get(&expected_id).is_some_and(|gate| {
                            !matches!(gate.decision, Decision::Passed)
                                || (gate.at.is_some()
                                    && !gate.evidence.is_empty()
                                    && st.depends.iter().all(|dep| {
                                        snapshot
                                            .gates
                                            .get(dep)
                                            .is_some_and(|g| matches!(g.decision, Decision::Passed))
                                    }))
                        });
                        st.id == expected_id && valid_deps && valid_gate
                    })
            })
            && valid_groups(snapshot),
        _ => snapshot.gates.len() == 13
            && (0..13).all(|stage| snapshot.gates.contains_key(&format!("P{stage}")))
            && snapshot.phases.is_none() && snapshot.responses.is_none() && snapshot.workflow.is_none()
            && valid_groups(snapshot),
    });
    if state.schema != schema
        || !valid_snapshot
        || (matches!(state.status, Health::Live | Health::Stale) && state.snapshot.is_none())
    {
        return Err(io::Error::new(io::ErrorKind::InvalidData, "invalid runtime state"));
    }
    if let Some(snapshot) = &mut state.snapshot {
        validate_pricing(snapshot);
        snapshot.codex_weekly = snapshot.codex_weekly.take().filter(|q| {
            q.used_percent.is_finite()
                && (0.0..=100.0).contains(&q.used_percent)
                && q.remaining_percent.is_finite()
                && (0.0..=100.0).contains(&q.remaining_percent)
                && (1..=525_600).contains(&q.window_minutes)
                && q.plan_type.as_deref().map_or(true, |p| {
                    !p.is_empty()
                        && p.len() <= 24
                        && p.bytes().all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
                })
        });
        for task in &mut snapshot.tasks {
            task.title = task.title.take().filter(|value| safe_task_text(value, 72));
            task.summary = task.summary.take().filter(|value| safe_task_text(value, 200));
            let is_callback = task.task_type.as_deref() == Some("callback");
            task.assignment = task.assignment.take().filter(|assignment| {
                !matches!(schema, ENVI_SCHEMA | TECPLOT_SCHEMA) && !is_callback
                    && !assignment.text.trim().is_empty()
                    && assignment.text.chars().count() <= MAX_ASSIGNMENT_CHARS
                    && assignment.text.chars().all(|c| {
                        c == '\n' || c == '\t' || (!c.is_control()
                            && !matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}'))
                    })
            });
        }
    }
    Ok((state, modified))
}

fn missing(schema: &str, status: Health, error: Fault) -> State {
    State {
        schema: schema.into(),
        status,
        error: Some(error),
        checked_at: None,
        snapshot: None,
    }
}

fn load(path: &Path, schema: &str) -> State {
    let (mut state, modified) = match from_file(path, schema) {
        Ok(result) => result,
        Err(error) if error.kind() == io::ErrorKind::NotFound => {
            return missing(schema, Health::Unavailable, Fault::StateMissing);
        }
        Err(_) => return missing(schema, Health::Failed, Fault::StateInvalid),
    };
    let max_age = if schema == ALTIUM_SCHEMA { Duration::from_secs(180) } else { STALE_AFTER };
    if matches!(state.status, Health::Live)
        && modified.elapsed().is_ok_and(|elapsed| elapsed > max_age)
    {
        state.status = Health::Stale;
        state.error = Some(Fault::CollectorStale);
    }
    state
}

pub async fn response(path: PathBuf, schema: &'static str) -> Response {
    let state = tokio::task::spawn_blocking(move || load(&path, schema))
        .await
        .unwrap_or_else(|_| missing(schema, Health::Failed, Fault::StateInvalid));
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
