"""Publish the VASP governor's allowlisted runtime state for the loopback dashboard."""

import argparse
import http.client
import json
import os
import re
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path

SCHEMA = "vasp-dashboard-runtime-v1"
POLL_SECONDS = 5
STALE_SECONDS = 30
MAX_RESPONSE = 16 * 1024 * 1024
MAX_STATE = 2 * 1024 * 1024
WORKFLOW = Path(__file__).with_name("src") / "workflow.json"
STAGES = tuple(f"P{i}" for i in range(13))
ROLES = {
    "coordination", "discovery", "scientific-implementation",
    "dashboard-implementation", "independent-review",
}
TYPES = {"implementation", "validation", "coordination", "review", "model-proof"}
STATES = {"submitted", "working", "completed", "failed", "canceled", "input-required", "rejected"}
USAGE = (
    "input_tokens", "cached_input_tokens", "cache_write_input_tokens",
    "output_tokens", "reasoning_output_tokens",
)

DISPLAY_LIMITS = {"title": 72, "summary": 200}
DISPLAY_CHARS = re.compile(r"[A-Za-z0-9\u3400-\u9fff .,+!?\-—，。！？、；：（）「」《》·]+")
DISPLAY_PRIVATE = re.compile(
    r"\b(?:token|secret|password|cookie|bearer|authorization|credential|api[ -]?key|"
    r"private[ -]?key)\b|[A-Za-z0-9-]{24,}|密码|密钥|凭据|口令", re.IGNORECASE
)

UUID = r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}"
PEER = r"governor|worker-[0-9]{2}"
RECEIPT = (
    rf"C:\\Users\\Administrator\\a2a-stacks\\vasp-personal\\runs\\"
    rf"({PEER})\\({UUID})\\[1-9][0-9]{{0,5}}\\invocation\.json"
)
DASHBOARD_EVIDENCE = (
    r"C:\\Users\\Administrator\\agent-dashboard\\"
    r"(?:dashboard-review\.bundle|README\.md|verification\.json)"
)
PROJECT_EVIDENCE = (
    r"C:\\Users\\Administrator\\vasp-personal\\docs\\"
    r"(?:WORKFLOW\.json|ORCHESTRATION\.md|SESSION_HANDOFF\.json)"
)


class InvalidSnapshot(ValueError):
    pass


def object_fields(value):
    return value if isinstance(value, dict) else {}


def entries(value):
    return value if isinstance(value, list) else []


def match(value, pattern):
    return value if isinstance(value, str) and re.fullmatch(pattern, value) else None


def choice(value, choices):
    return value if isinstance(value, str) and value in choices else None


def utc_stamp(value):
    if not match(value, r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z"):
        return None
    try:
        datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return value


def utc_now():
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def evidence_refs(value):
    allowed = (RECEIPT, DASHBOARD_EVIDENCE, PROJECT_EVIDENCE, rf"artifact:{UUID}", r"git:[0-9a-f]{40}")
    refs = (item for item in entries(value) if any(match(item, pattern) for pattern in allowed))
    return list(dict.fromkeys(refs))[:32]


def acknowledge_gate(raw):
    gate = object_fields(raw)
    decision = choice(gate.get("decision"), {"passed", "failed"}) or "unknown"
    if decision == "unknown":
        return {"decision": decision, "at": None, "review_task_id": None, "evidence": []}
    return {
        "decision": decision,
        "at": utc_stamp(gate.get("at")),
        "review_task_id": match(gate.get("review_task_id"), UUID),
        "evidence": evidence_refs(gate.get("evidence")),
    }



def display_text(value, limit):
    if not isinstance(value, str) or not 0 < len(value) <= limit:
        return None
    label = value.strip(" ")
    if not DISPLAY_CHARS.fullmatch(label) or DISPLAY_PRIVATE.search(label):
        return None
    return label


def task_summary(raw):
    meta = object_fields(raw.get("metadata"))
    status = object_fields(raw.get("status"))
    history = entries(raw.get("history"))
    first = object_fields(history[0]) if history else {}
    mode = object_fields(object_fields(first.get("metadata")).get("runtime")).get("mode")
    artifacts = (match(object_fields(item).get("artifactId"), UUID) for item in entries(raw.get("artifacts")))
    labels = {key: text for key, limit in DISPLAY_LIMITS.items()
              if (text := display_text(meta.get(key), limit)) is not None}
    return {
        **labels,
        "id": match(raw.get("id"), UUID),
        "owner": match(meta.get("owner"), PEER),
        "stage": choice(meta.get("stage"), STAGES),
        "type": "callback" if mode == "notification" else choice(meta.get("task_type"), TYPES),
        "state": choice(status.get("state"), STATES) or "unknown",
        "created_at": utc_stamp(meta.get("created_at")),
        "updated_at": utc_stamp(status.get("timestamp")),
        "source_peer": match(meta.get("source_peer"), rf"{PEER}|operator"),
        "source_task_id": match(meta.get("source_task_id"), UUID),
        "review_of_task_id": match(meta.get("review_of_task_id"), UUID),
        "callback_peer": match(meta.get("callback_peer"), PEER),
        "artifact_ids": list(dict.fromkeys(item for item in artifacts if item))[:32],
    }


def invocation_summary(raw):
    peer = match(raw.get("peer"), PEER)
    task = match(raw.get("task_id"), UUID)
    started = utc_stamp(raw.get("started_at"))
    path = raw.get("path")
    receipt = re.fullmatch(RECEIPT, path) if isinstance(path, str) else None
    if not (peer and task and started and raw.get("backend") == "codex-cli"
            and receipt and receipt.groups() == (peer, task)):
        return None

    model_pattern = r"(?:gpt-[0-9]+(?:\.[0-9]+)?(?:-[a-z0-9]{1,12}){0,3}|o[1-9](?:-mini|-pro)?)"
    efforts = {"none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"}
    proof = object_fields(raw.get("proof"))
    context = object_fields(proof.get("turn_context"))
    verified = proof.get("verified_model_effort") is True
    samples = entries(raw.get("usage"))
    event = object_fields(samples[-1]) if samples else {}
    known = {key: event[key] for key in USAGE
             if type(event.get(key)) is int and 0 <= event[key] <= 2**53 - 1}
    return {
        "peer": peer,
        "task_id": task,
        "started_at": started,
        "finished_at": utc_stamp(raw.get("finished_at")),
        "requested_model": match(raw.get("requested_model"), model_pattern),
        "requested_effort": choice(raw.get("requested_effort"), efforts),
        "verified_model": match(context.get("model"), model_pattern) if verified else None,
        "verified_effort": choice(context.get("effort") or context.get("model_reasoning_effort"), efforts) if verified else None,
        "read_only_verified": proof.get("verified_read_only") is True,
        "reference": path,
        "usage": [known] if known else [],
    }



def invocation_attribution(receipts, task_owners, declared):
    """Use one copy per verified receipt path and the previous call of that peer as a baseline."""
    by_path = {}
    conflicts = set()
    for raw in map(object_fields, receipts):
        call = invocation_summary(raw)
        if not call or task_owners.get(call["task_id"]) != call["peer"]:
            continue
        key = call["reference"]
        session = match(raw.get("thread_id"), UUID)
        resumed = match(raw.get("resumed_session_id"), UUID)
        complete = raw.get("terminal_event") == "turn.completed" and type(raw.get("exit_code")) is int and raw["exit_code"] == 0
        fresh = "resumed_session_id" in raw and raw["resumed_session_id"] is None
        candidate = (call, session, resumed, fresh, complete)
        prior = by_path.get(key)
        if prior is None or (complete and not prior[4] and call["started_at"] == prior[0]["started_at"]):
            by_path[key] = candidate
        elif prior != candidate and not (prior[4] and not complete and call["started_at"] == prior[0]["started_at"]):
            conflicts.add(key)

    # Retain only the receipt's final usage event. The CLI emits a session total.
    # Session IDs are used locally for attribution and omitted from the published state.
    calls = sorted(by_path.values(), key=lambda item: (time_value(item[0]["started_at"]), item[0]["reference"]))
    session_owners = {}
    for call, session, *_ in calls:
        if session:
            session_owners.setdefault(session, set()).add(call["peer"])
    missing_peers = {peer for reference, peer in declared.items() if reference not in by_path}
    previous = {}
    seen_sessions = set()
    result = []
    for item in calls:
        call, session, resumed, fresh, _ = item
        prior = previous.get(call["peer"])
        previous[call["peer"]] = item
        new_session = fresh and session not in seen_sessions
        if session:
            seen_sessions.add(session)
        counts = scope_counts(item, conflicts)
        gap = "unattributed" if call["usage"] else "no_usage"
        raw_counts = call["usage"][-1] if call["usage"] else {}
        call["usage"] = [raw_counts] if raw_counts and call["reference"] not in conflicts else []
        if counts and session and len(session_owners[session]) == 1:
            if new_session:
                call["attribution"] = attributed_call("new_session", counts, call)
            elif (resumed == session and call["peer"] not in missing_peers and prior
                  and prior[1] == session and comparable(prior[0], call)):
                baseline = scope_counts(prior, conflicts)
                if baseline:
                    delta = {key: value - baseline[key] for key, value in counts.items() if key in baseline}
                    if delta and all(value >= 0 for value in delta.values()):
                        delta = bounded_subsets(delta)
                        if delta:
                            call["attribution"] = attributed_call("session_delta", delta, call, prior[0]["reference"])
        if "attribution" not in call:
            call["usage_gap"] = gap
        result.append(call)
    return result


def time_value(stamp):
    return datetime.fromisoformat(stamp.replace("Z", "+00:00")) if stamp else None


def bounded_subsets(counts):
    counts = counts.copy()
    for subset, total in (("cached_input_tokens", "input_tokens"), ("reasoning_output_tokens", "output_tokens")):
        if subset in counts and total in counts and counts[subset] > counts[total]:
            del counts[subset]
    return counts


def scope_counts(item, conflicts):
    call, _, _, _, complete = item
    if not complete or call["reference"] in conflicts or not call["usage"]:
        return None
    totals = call["usage"][-1]
    # The CLI also emits its zero-filled default when no usage update was received.
    if not any(totals.values()):
        return None
    return bounded_subsets(totals)


def comparable(prior, current):
    return (prior["finished_at"] and time_value(prior["finished_at"]) <= time_value(current["started_at"])
            and time_value(prior["started_at"]) < time_value(current["started_at"])
            and prior["requested_model"] and prior["requested_model"] == current["requested_model"]
            and prior["requested_effort"] and prior["requested_effort"] == current["requested_effort"])


def attributed_call(basis, counts, call, baseline=None):
    start = time_value(call["started_at"])
    finish = time_value(call["finished_at"])
    elapsed = round((finish - start).total_seconds() * 1000) if finish else 0
    return {
        "basis": basis,
        "tokens": counts,
        "elapsed_ms": elapsed if elapsed > 0 else None,
        "baseline_reference": baseline,
    }


def project(snapshot, workflow):
    """Select known fields without copying messages, artifacts, or raw receipts."""
    raw = object_fields(snapshot)
    at = utc_stamp(raw.get("at"))
    machine = object_fields(raw.get("machine"))
    host = match(machine.get("id"), r"zy-[a-z0-9-]{1,20}-[0-9]{2}")
    run = match(raw.get("run_id"), r"vasp-personal(?:-[a-z0-9-]{1,24})?")
    authorized = [stage["id"] for stage in workflow if stage["authorized"]]
    fields = ("id", "name", "criterion", "depends", "phase", "authorized")
    source_workflow = [
        {key: object_fields(stage).get(key) for key in fields}
        for stage in entries(raw.get("workflow"))
    ]
    if (not at or not host or not run or raw.get("backend") != "codex-cli"
            or raw.get("protocolVersion") != "0.3.0" or source_workflow != workflow
            or raw.get("authorized_stages") != authorized
            or not isinstance(raw.get("gates"), dict)
            or not all(isinstance(raw.get(key), list) for key in ("agents", "tasks", "invocations"))):
        raise InvalidSnapshot("unsupported snapshot")

    agents = []
    peers = set()
    for agent in map(object_fields, raw["agents"]):
        peer = match(agent.get("id"), PEER)
        if not peer or peer in peers:
            raise InvalidSnapshot("invalid peer list")
        peers.add(peer)
        agents.append({
            "id": peer,
            "role": choice(agent.get("role"), ROLES),
        })
    if "governor" not in peers:
        raise InvalidSnapshot("governor missing")

    tasks = [task_summary(task) for task in map(object_fields, raw["tasks"])]
    task_owners = {task["id"]: task["owner"] for task in tasks}
    if len(task_owners) != len(tasks) or any(not task["id"] or task["owner"] not in peers for task in tasks):
        raise InvalidSnapshot("invalid task list")
    declared = {}
    for item in map(object_fields, raw["tasks"]):
        task_id = item.get("id")
        meta = object_fields(item.get("metadata"))
        for path in entries(meta.get("runs")):
            reference = path + r"\invocation.json" if isinstance(path, str) else ""
            parsed = re.fullmatch(RECEIPT, reference)
            if parsed and parsed.groups() == (task_owners.get(task_id), task_id):
                declared[reference] = task_owners[task_id]
    invocations = invocation_attribution(raw["invocations"], task_owners, declared)

    return {
        "at": at,
        "source_id": f"a2a:{host}:{run}",
        "machine": {"id": f"a2a:{host}", "name": host, "os": match(machine.get("os"), r"Windows(?: Server [0-9]{4})?")},
        "run_id": run,
        "protocol": "0.3.0",
        "campaign_state": choice(raw.get("campaign_state"), {"active", "completed"}),
        "agents": agents,
        "tasks": tasks,
        "gates": {stage: acknowledge_gate(raw["gates"].get(stage)) for stage in STAGES},
        "invocations": invocations,
    }


def fetch_snapshot():
    connection = http.client.HTTPConnection("127.0.0.1", 47820, timeout=4)
    try:
        connection.request("GET", "/runtime/snapshot", headers={"Accept": "application/json"})
        response = connection.getresponse()
        if response.status != 200:
            raise InvalidSnapshot("source_http")
        content = response.read(MAX_RESPONSE + 1)
        if len(content) > MAX_RESPONSE:
            raise InvalidSnapshot("source_invalid")
        return json.loads(content.decode("utf-8"))
    finally:
        connection.close()


def collect(workflow, previous=None):
    try:
        snapshot = project(fetch_snapshot(), workflow)
    except OSError:
        status, error, snapshot = "unavailable", "source_unreachable", previous
    except InvalidSnapshot as exc:
        status, error, snapshot = "failed", "source_http" if str(exc) == "source_http" else "source_invalid", previous
    except (ValueError, http.client.HTTPException, RecursionError):
        status, error, snapshot = "failed", "source_invalid", previous
    else:
        status, error = "live", None
        observed = datetime.fromisoformat(snapshot["at"].replace("Z", "+00:00"))
        age = (datetime.now(timezone.utc) - observed).total_seconds()
        if age > STALE_SECONDS:
            status, error = "stale", "source_stale"
        elif age < -STALE_SECONDS:
            status, error = "stale", "source_clock"
    return {"schema": SCHEMA, "status": status, "error": error, "checked_at": utc_now(), "snapshot": snapshot}


def encode_state(state):
    return (json.dumps(state, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n").encode("utf-8")


def publish(path, state):
    encoded = encode_state(state)
    if len(encoded) > MAX_STATE:
        state = {**state, "status": "failed", "error": "state_too_large", "snapshot": None}
        encoded = encode_state(state)
    with tempfile.NamedTemporaryFile(dir=path.parent, prefix=f".{path.name}.", delete=False) as temp:
        pending = Path(temp.name)
        try:
            temp.write(encoded)
            temp.flush()
            os.fsync(temp.fileno())
            temp.close()
            os.replace(pending, path)
        finally:
            pending.unlink(missing_ok=True)
    return state


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--state", required=True, type=Path, help="local JSON file shared with the dashboard")
    parser.add_argument("--once", action="store_true", help="publish one observation and exit")
    args = parser.parse_args()
    workflow = json.loads(WORKFLOW.read_text(encoding="utf-8"))
    last_snapshot = None
    try:
        while True:
            state = publish(args.state, collect(workflow, last_snapshot))
            last_snapshot = state["snapshot"]
            if args.once:
                return 0 if state["status"] == "live" else 1
            time.sleep(POLL_SECONDS)
    except KeyboardInterrupt:
        return 0
    except OSError:
        parser.exit(1, "Could not publish the runtime state file.\n")


if __name__ == "__main__":
    raise SystemExit(main())
