"""Publish the CRUCIBLE-DEVVM-222 OSS4 Harbor authoring snapshot for the loopback dashboard."""

import os
import re
import tempfile
import json
from pathlib import Path

from codex_quota import DEFAULT_QUOTA_FILE, read_cached_quota, read_cached_sessions
import envi_collector
from runtime_collector import (
    CONTROL_TEXT, DISPLAY_LIMITS, KNOWN_SECRET, MODEL, PEER, STATES, TYPES, USAGE, UUID,
    InvalidSnapshot, choice, collector_parser, display_text, entries, fetch_snapshot, match,
    object_fields, observe, project_estimates, read_flowline_prices, run_collector, utc_stamp,
)

SCHEMA = "oss4-dashboard-runtime-v1"
NAME = "CRUCIBLE-DEVVM-222"
MACHINE = "a2a:" + NAME.lower()
RUN = "oss4-harbor"
OSS4_ROLES = envi_collector.ROLES | {
    "difficulty-strategist",
    "rviz2-author",
    "qelectrotech-author",
    "drawio-author",
    "itksnap-author",
}
DEFAULT_PORT = int(os.environ.get("OSS4_STATE_PORT", "47960"))
DREAM_SECRET_RE = re.compile(r"(sk-[A-Za-z0-9_-]{16,}|Bearer\s+[A-Za-z0-9._-]{16,}|eyJ[A-Za-z0-9_-]{16,}\.[A-Za-z0-9._-]{10,})")


def _redact_dream(obj):
    if isinstance(obj, str):
        return DREAM_SECRET_RE.sub("[REDACTED]", obj)
    if isinstance(obj, list):
        return [_redact_dream(x) for x in obj]
    if isinstance(obj, dict):
        return {str(k): _redact_dream(v) for k, v in obj.items()}
    return obj


def _write_dream(port: int, dream_path: Path):
    try:
        raw = fetch_snapshot(port, "/dream.json")
        if not isinstance(raw, dict):
            return
        cleaned = _redact_dream(raw)
        dream_path.parent.mkdir(parents=True, exist_ok=True)
        body = json.dumps(cleaned, ensure_ascii=False, indent=2) + "\n"
        with tempfile.NamedTemporaryFile("w", dir=dream_path.parent, delete=False, encoding="utf-8") as tf:
            tmp = Path(tf.name)
            tf.write(body)
            tf.flush()
            os.fsync(tf.fileno())
        os.replace(tmp, dream_path)
    except Exception:
        pass


def project(raw, price_table=None, live_sessions=None):
    raw = object_fields(raw)
    machine = object_fields(raw.get("machine"))
    at = utc_stamp(raw.get("at"))
    protocol = match(raw.get("protocol"), r"[A-Za-z0-9][A-Za-z0-9. -]{0,23}")
    if not (
        at
        and protocol
        and machine.get("id") == MACHINE
        and machine.get("name") == NAME
        and raw.get("run_id") == RUN
        and raw.get("source_id") == f"{MACHINE}:{RUN}"
        and all(isinstance(raw.get(key), list) for key in ("agents", "tasks", "invocations", "workflow"))
    ):
        raise InvalidSnapshot()

    stages, gates = raw["workflow"], object_fields(raw.get("gates"))
    if len(stages) < 2:
        raise InvalidSnapshot()
    expected_ids = tuple(f"M{i}" for i in range(len(stages)))
    if set(gates) != set(expected_ids):
        raise InvalidSnapshot()

    workflow, decisions = [], {}
    for index, (stage_id, stage_raw) in enumerate(zip(expected_ids, stages)):
        stage = object_fields(stage_raw)
        details = {
            key: envi_collector.label(stage.get(key), limit)
            for key, limit in (("name", 72), ("phase", 48), ("criterion", 500))
        }
        deps = stage.get("depends")
        valid_deps = isinstance(deps, list) and (
            (index == 0 and deps == [])
            or (
                index > 0
                and len(deps) >= 1
                and len(set(deps)) == len(deps)
                and all(dep in expected_ids[:index] for dep in deps)
            )
        )
        if stage.get("id") != stage_id or not valid_deps or type(stage.get("authorized")) is not bool or not all(details.values()):
            raise InvalidSnapshot()
        workflow.append({"id": stage_id, **details, "depends": deps, "authorized": stage["authorized"]})
        gate = object_fields(gates[stage_id])
        decision = choice(gate.get("decision"), {"passed", "failed", "unknown"})
        decided_at = utc_stamp(gate.get("at"))
        evidence = list(dict.fromkeys(ref for value in entries(gate.get("evidence")) if (ref := envi_collector.reference(value))))[:32]
        if decision is None or (
            decision == "passed"
            and not (decided_at and evidence and all(decisions[dep]["decision"] == "passed" for dep in deps))
        ):
            raise InvalidSnapshot()
        decisions[stage_id] = {
            "decision": decision,
            "at": decided_at,
            "review_task_id": match(gate.get("review_task_id"), UUID),
            "evidence": evidence,
        }

    agents = [
        {
            "id": match(item.get("id"), PEER),
            "role": choice(item.get("role"), OSS4_ROLES),
            "model": match(item.get("model"), MODEL),
            "effort": choice(item.get("effort"), envi_collector.EFFORTS),
        }
        for item in map(object_fields, raw["agents"])
    ]
    peers = {item["id"] for item in agents}
    if None in peers or "governor" not in peers or len(peers) != len(agents):
        raise InvalidSnapshot()

    stage_set = set(expected_ids)
    groups, active_group_id = envi_collector.project_groups(raw.get("groups"), raw.get("active_group_id"), peers, stage_set)
    group_ids = {g["id"] for g in groups} if groups is not None else None
    tasks, owners = [], {}
    for item in map(object_fields, raw["tasks"]):
        task_id = match(item.get("id"), UUID)
        if not task_id or task_id in owners or not choice(item.get("owner"), peers):
            raise InvalidSnapshot()
        owners[task_id] = item["owner"]
        tasks.append(envi_collector.task(item, peers, stage_set, group_ids))
    tasks = [
        item for _, item in sorted(
            enumerate(tasks),
            key=lambda pair: (pair[1].get("updated_at") or pair[1].get("created_at") or "", pair[0]),
            reverse=True,
        )
    ]

    invocations = envi_collector.attribute_invocations(
        [call for item in map(object_fields, raw["invocations"]) if (call := envi_collector.invocation(item, owners, group_ids))],
        live_sessions=live_sessions,
    )
    pricing = project_estimates(invocations, price_table) if price_table else None
    result = {
        "at": at,
        "source_id": raw["source_id"],
        "run_id": RUN,
        "protocol": protocol,
        "machine": {
            "id": MACHINE,
            "name": NAME,
            "os": match(machine.get("os"), r"Linux(?: [A-Za-z0-9._-]+)?") or "Linux",
        },
        "campaign_state": choice(raw.get("campaign_state"), {"active", "completed"}),
        "agents": agents,
        "tasks": tasks,
        "gates": decisions,
        "workflow": workflow,
        "invocations": invocations,
    }
    if groups is not None:
        result["groups"] = groups
    if active_group_id is not None:
        result["active_group_id"] = active_group_id
    if pricing:
        result["pricing"] = pricing
    return result


def main():
    default_prices = Path.home() / "Library" / "Caches" / "local.zy.flowline" / "prices.plist"
    parser = collector_parser(__doc__)
    parser.add_argument("--port", type=int, default=DEFAULT_PORT)
    parser.add_argument("--dream-state", type=Path, default=None)
    parser.add_argument("--flowline-prices", type=Path, default=default_prices if default_prices.is_file() else None)
    parser.add_argument("--codex-quota", type=Path, default=DEFAULT_QUOTA_FILE)
    args = parser.parse_args()
    dream_path = args.dream_state or args.state.with_name("oss4-dream.json")

    def _project(raw):
        live_sessions = read_cached_sessions(args.codex_quota, NAME)
        snap = project(raw, read_flowline_prices(args.flowline_prices), live_sessions)
        quota = read_cached_quota(args.codex_quota, NAME)
        if quota is not None:
            snap["codex_weekly"] = quota
        return snap

    def _observe(previous):
        _write_dream(args.port, dream_path)
        return observe(lambda: _project(fetch_snapshot(args.port, "/dashboard.json")), previous, SCHEMA)

    return run_collector(parser, args, _observe)


if __name__ == "__main__":
    raise SystemExit(main())
