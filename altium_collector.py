"""Publish the Altium A2A machine from the existing local dashboard API."""

import math
import re

from runtime_collector import (
    MODEL, PEER, STATES, TYPES, UUID, InvalidSnapshot, choice, collector_parser,
    display_text, entries, fetch_snapshot, match, object_fields, observe, run_collector, utc_stamp,
)

SCHEMA = "altium-dashboard-runtime-v1"
HOST = "zy-windows-01"
STALE_SECONDS = 60
EFFORTS = {"none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"}
PHASE = r"P(?:[0-9]|1[0-7])"
PHASE_STATES = {"verified", "accepted_bounded", "repair_in_progress", "awaiting_dependency",
                "prerequisite_unpassed", "planned", "in_progress", "failed"}


def timestamp(value):
    if not isinstance(value, str):
        return None
    return utc_stamp(re.sub(r"(\.\d{6})\d+(?=Z$)", r"\1", value.replace("+00:00", "Z")))


def count(value):
    return value if type(value) is int and 0 <= value < 2**53 else None


def metric(value):
    return value if type(value) in (float, int) and 0 <= value < 2**53 and math.isfinite(value) else None


def agent_summary(agent, peer):
    observed = object_fields(agent.get("latest_actual_run"))
    model = match(observed.get("model"), MODEL) if timestamp(observed.get("context_utc")) else None
    total = count(agent.get("response_count"))
    timed = count(agent.get("timed_responses"))
    priced = count(agent.get("priced_responses"))
    return {
        "id": peer,
        "role": display_text(agent.get("role"), 40),
        "model": model or match(agent.get("model"), MODEL),
        "effort": choice((observed if model else agent).get("effort"), EFFORTS),
        "model_observed": bool(model),
        "response_count": total,
        "timed_responses": timed,
        "priced_responses": priced,
        "tps": metric(agent.get("tps")) if total and timed and timed <= total else None,
        "cost_usd": metric(agent.get("priced_subtotal_usd")) if total and priced and priced <= total else None,
    }


def task_summary(task, owner, task_id):
    category = task.get("task_category")
    # Altium legacy task names may contain raw dispatch text. Use only a short, allowlisted title.
    name = task.get("name")
    title = None
    if category != "callback" and isinstance(name, str):
        first_phrase = re.split(r"[\r\n:：。；;，]|" + UUID, name[:200], maxsplit=1)[0].strip()
        title = display_text(name, 72) or display_text(first_phrase, 72)
    return {
        "id": task_id, "owner": owner,
        "stage": match(task.get("phase"), PHASE),
        "type": "callback" if category == "callback" else choice(task.get("task_type"), TYPES),
        "title": title,
        "state": choice(task.get("state"), STATES) or "unknown",
        "created_at": timestamp(task.get("created_utc")),
        "updated_at": timestamp(task.get("completed_utc") or task.get("started_utc") or task.get("created_utc")),
        "source_peer": match(task.get("source_peer"), rf"{PEER}|operator"),
        "source_task_id": match(task.get("source_task_id"), UUID),
        "review_of_task_id": match(task.get("review_of_task_id"), UUID),
        "callback_peer": None,
        "artifact_ids": [],
    }


def workflow(raw, a2a):
    phases = {}
    for phase in map(object_fields, entries(raw.get("phases"))):
        phase_id = match(phase.get("id"), PHASE)
        name = display_text(phase.get("name"), 100)
        if phase_id and name:
            phases[phase_id] = {
                "id": phase_id, "name": name,
                "status": choice(phase.get("state"), PHASE_STATES) or "unknown",
                "criterion": display_text(phase.get("acceptance_scope"), 200),
                "depends": phase.get("depends_on"),
            }
    for phase in phases.values():
        depends = phase["depends"]
        phase["depends"] = list(dict.fromkeys(dep for dep in depends if match(dep, PHASE) in phases
                                             and dep != phase["id"])) if isinstance(depends, list) else []
    gates = {}
    for key, gate in object_fields(a2a.get("gates")).items():
        if not match(key, PHASE):
            continue
        gate = object_fields(gate)
        gates[key] = {
            "decision": choice(gate.get("decision"), {"passed", "failed"}) or "unknown",
            "at": timestamp(gate.get("at")),
            "review_task_id": match(gate.get("review_task_id"), UUID),
            "evidence": [],
        }
    return list(phases.values()), gates


def response_usage(requests, agents):
    samples = {}
    for req in map(object_fields, requests):
        peer = match(req.get("peer_id"), PEER)
        response_id = match(req.get("response_id"), r"[A-Za-z0-9_-]{1,128}")
        if (peer not in agents or not response_id or req.get("response_completed") is not True
                or req.get("association_state") != "unique_invocation_interval"):
            continue
        start, end = timestamp(req.get("started_utc")), timestamp(req.get("ended_utc"))
        output = count(req.get("output_tokens"))
        at = end or timestamp(req.get("recorded_utc"))
        if not at:
            continue
        sample = {"peer": peer, "at": at}
        if start and end and output is not None:
            sample.update(start=start, output_tokens=output)
        usd = metric(req.get("estimate_usd"))
        if usd is not None:
            sample["usd"] = usd
        samples.setdefault(response_id, sample)
    return list(samples.values())


def project(raw):
    raw = object_fields(raw)
    a2a = object_fields(raw.get("a2a"))
    runtime_at = timestamp(a2a.get("runtime_at"))
    dashboard_at = timestamp(raw.get("generated_utc"))
    root = match(raw.get("root_session_id"), UUID)
    if (raw.get("schema") != 1 or a2a.get("schema") != 1 or a2a.get("backend") != "codex-cli"
            or not root or not runtime_at or not dashboard_at
            or not all(isinstance(a2a.get(field), list) for field in ("agents", "tasks"))):
        raise InvalidSnapshot("unsupported Altium snapshot")

    agents = {}
    for agent in map(object_fields, a2a["agents"]):
        peer = match(agent.get("id"), PEER)
        if not peer or peer in agents:
            raise InvalidSnapshot("invalid Altium peer list")
        agents[peer] = agent_summary(agent, peer)
    if "governor" not in agents:
        raise InvalidSnapshot("Altium governor missing")

    tasks = {}
    for task in map(object_fields, a2a["tasks"]):
        task_id = match(task.get("id"), UUID)
        owner = match(task.get("peer_id"), PEER)
        if not task_id or task_id in tasks or owner not in agents:
            raise InvalidSnapshot("invalid Altium task list")
        tasks[task_id] = task_summary(task, owner, task_id)
    for task in tasks.values():
        original = tasks.get(task["source_task_id"])
        if task["type"] == "callback" and original and original["owner"] == task["source_peer"]:
            original["callback_peer"] = task["owner"]

    machine = object_fields(raw.get("machine"))
    phases, gates = workflow(raw, a2a)
    run = f"altium-personal-{root}"
    return {
        "at": min(runtime_at, dashboard_at),
        "source_id": f"a2a:{HOST}:{run}",
        "machine": {"id": f"a2a:{HOST}", "name": HOST, "os": display_text(machine.get("os"), 40)},
        "run_id": run,
        "protocol": "A2A",
        "agents": list(agents.values()),
        "tasks": list(tasks.values()),
        "gates": gates,
        "invocations": [],
        "phases": phases,
        "responses": response_usage(entries(a2a.get("requests")), agents),
    }


def main():
    parser = collector_parser(__doc__)
    args = parser.parse_args()
    return run_collector(parser, args, lambda previous: observe(
        lambda: project(fetch_snapshot(8765, "/api/dashboard", timeout=65)), previous, SCHEMA, STALE_SECONDS,
    ))


if __name__ == "__main__":
    raise SystemExit(main())
