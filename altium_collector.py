"""Publish the Altium A2A machine from the existing local dashboard API."""

import math
import re

from runtime_collector import (
    MODEL, PEER, STATES, TYPES, UUID, InvalidSnapshot, choice, collector_parser,
    display_text, fetch_snapshot, match, object_fields, observe, run_collector, utc_stamp,
)

SCHEMA = "altium-dashboard-runtime-v1"
HOST = "zy-windows-01"
EFFORTS = {"none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"}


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
        "stage": match(task.get("phase"), r"P(?:[0-9]|1[0-3])"),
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
    run = f"altium-personal-{root}"
    return {
        "at": min(runtime_at, dashboard_at),
        "source_id": f"a2a:{HOST}:{run}",
        "machine": {"id": f"a2a:{HOST}", "name": HOST, "os": display_text(machine.get("os"), 40)},
        "run_id": run,
        "protocol": "A2A",
        "agents": list(agents.values()),
        "tasks": list(tasks.values()),
        "gates": {},
        "invocations": [],
    }


def main():
    parser = collector_parser(__doc__)
    args = parser.parse_args()
    return run_collector(parser, args, lambda previous: observe(
        lambda: project(fetch_snapshot(8765, "/api/dashboard", timeout=20)), previous, SCHEMA,
    ))


if __name__ == "__main__":
    raise SystemExit(main())
