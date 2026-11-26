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


def task_summary(raw):
    meta = object_fields(raw.get("metadata"))
    status = object_fields(raw.get("status"))
    history = entries(raw.get("history"))
    first = object_fields(history[0]) if history else {}
    mode = object_fields(object_fields(first.get("metadata")).get("runtime")).get("mode")
    artifacts = (match(object_fields(item).get("artifactId"), UUID) for item in entries(raw.get("artifacts")))
    return {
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
    usage = []
    for event in entries(raw.get("usage")):
        event = object_fields(event)
        known = {key: event[key] for key in USAGE
                 if type(event.get(key)) is int and 0 <= event[key] <= 2**53 - 1}
        if known:
            usage.append(known)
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
        "usage": usage,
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
    invocations = [invocation_summary(item) for item in map(object_fields, raw["invocations"])]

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
        "invocations": [item for item in invocations if item and task_owners.get(item["task_id"]) == item["peer"]],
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
