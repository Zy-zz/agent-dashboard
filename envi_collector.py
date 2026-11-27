"""Publish the CRUCIBLE-WIN-17 ENVI snapshot for the loopback dashboard."""

import re
from pathlib import Path

from codex_quota import DEFAULT_QUOTA_FILE, read_cached_quota
from runtime_collector import (
    CONTROL_TEXT, DISPLAY_LIMITS, KNOWN_SECRET, MODEL, PEER, STATES, TYPES, USAGE, UUID,
    InvalidSnapshot, attributed_call, bounded_subsets, choice, collector_parser, display_text,
    entries, fetch_snapshot, match, object_fields, observe, project_estimates,
    read_flowline_prices, run_collector, time_value, utc_stamp,
)

SCHEMA = "envi-dashboard-runtime-v1"
MACHINE = "a2a:crucible-win-17"
NAME = "CRUCIBLE-WIN-17"
RUN = "envi-personal"
STAGES = ("M0", "M1")
ROLES = {"coordination", "discovery", "kernel-codecs", "workstation-ui", "independent-review"}
EFFORTS = {"none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"}


def label(value, limit):
    return value if isinstance(value, str) and 0 < len(value) <= limit and value.strip() and not (
        CONTROL_TEXT.search(value) or KNOWN_SECRET.search(value)
    ) else None


def reference(value):
    if not isinstance(value, str) or len(value) > 300 or KNOWN_SECRET.search(value):
        return None
    return match(value, rf"artifact:{UUID}|git:[0-9a-f]{{40}}|(?:[a-zA-Z0-9_-][a-zA-Z0-9_.-]*/)+[a-zA-Z0-9_-][a-zA-Z0-9_.-]*")


def task(item, peers):
    return {
        "id": item["id"], "owner": item["owner"], "stage": choice(item.get("stage"), STAGES),
        "type": choice(item.get("type"), TYPES | {"callback"}), "state": choice(item.get("state"), STATES) or "unknown",
        "created_at": utc_stamp(item.get("created_at")), "updated_at": utc_stamp(item.get("updated_at")),
        "source_peer": choice(item.get("source_peer"), peers | {"operator"}),
        "source_task_id": match(item.get("source_task_id"), UUID), "review_of_task_id": match(item.get("review_of_task_id"), UUID),
        "callback_peer": choice(item.get("callback_peer"), peers),
        "artifact_ids": list(dict.fromkeys(value for raw in entries(item.get("artifact_ids")) if (value := match(raw, UUID))))[:32],
        **{key: value for key, limit in DISPLAY_LIMITS.items() if (value := display_text(item.get(key), limit))},
    }


def invocation(raw, owners):
    peer, task_id = match(raw.get("peer"), PEER), match(raw.get("task_id"), UUID)
    started = utc_stamp(raw.get("started_at"))
    ref = reference(raw.get("reference"))
    if not (task_id and peer and owners.get(task_id) == peer and started and ref
            and re.fullmatch(rf"runs/{peer}/{task_id}/[0-9]{{1,8}}/invocation\.json", ref)):
        return None
    samples = entries(raw.get("usage"))
    last = object_fields(samples[-1]) if samples else {}
    counts = {key: value for key in USAGE if type(value := last.get(key)) is int and 0 <= value < 2**53}
    return {
        "peer": peer, "task_id": task_id, "started_at": started, "finished_at": utc_stamp(raw.get("finished_at")),
        **{f"{kind}_model": match(raw.get(f"{kind}_model"), MODEL) for kind in ("requested", "verified")},
        **{f"{kind}_effort": choice(raw.get(f"{kind}_effort"), EFFORTS) for kind in ("requested", "verified")},
        "reference": ref, "read_only_verified": raw.get("read_only_verified") is True, "usage": [counts] if counts else [],
    }


def attribute_invocations(calls):
    """Attribute finished ENVI CLI calls via monotonic per-peer session deltas."""
    ordered = sorted(calls, key=lambda item: (time_value(item["started_at"]), item["reference"]))
    prior_by_peer = {}
    for call in ordered:
        finish = time_value(call.get("finished_at"))
        start = time_value(call.get("started_at"))
        raw_counts = call["usage"][-1] if call.get("usage") else {}
        if not (finish and start and finish > start and raw_counts and any(raw_counts.values())):
            continue
        counts = bounded_subsets(raw_counts)
        if not counts:
            continue
        prior = prior_by_peer.get(call["peer"])
        prior_by_peer[call["peer"]] = (call, counts)
        if prior:
            prev_call, prev_counts = prior
            same_config = (
                prev_call.get("requested_model") == call.get("requested_model")
                and prev_call.get("requested_effort") == call.get("requested_effort")
                and time_value(prev_call.get("finished_at")) <= start
            )
            shared = [k for k in counts if k in prev_counts]
            monotonic = bool(shared) and all(counts[k] >= prev_counts[k] for k in shared)
            if same_config and monotonic:
                delta = bounded_subsets({k: counts[k] - prev_counts[k] for k in shared})
                if delta and any(delta.values()):
                    call["attribution"] = attributed_call("session_delta", delta, call, prev_call["reference"])
                    continue
        call["attribution"] = attributed_call("new_session", counts, call)
    return ordered


def project(raw, price_table=None):
    raw = object_fields(raw)
    machine = object_fields(raw.get("machine"))
    at, protocol = utc_stamp(raw.get("at")), match(raw.get("protocol"), r"[A-Za-z0-9][A-Za-z0-9. -]{0,23}")
    if not (at and protocol and machine.get("id") == MACHINE and machine.get("name") == NAME
            and raw.get("run_id") == RUN and raw.get("source_id") == f"{MACHINE}:{RUN}"
            and all(isinstance(raw.get(key), list) for key in ("agents", "tasks", "invocations", "workflow"))):
        raise InvalidSnapshot()

    stages, gates = raw["workflow"], object_fields(raw.get("gates"))
    if len(stages) != len(STAGES) or set(gates) != set(STAGES):
        raise InvalidSnapshot()
    workflow, decisions = [], {}
    for index, (stage_id, stage_raw) in enumerate(zip(STAGES, stages)):
        stage = object_fields(stage_raw)
        details = {key: label(stage.get(key), limit) for key, limit in (("name", 72), ("phase", 48), ("criterion", 500))}
        depends = list(STAGES[:index])
        if stage.get("id") != stage_id or stage.get("depends") != depends or type(stage.get("authorized")) is not bool or not all(details.values()):
            raise InvalidSnapshot()
        workflow.append({"id": stage_id, **details, "depends": depends, "authorized": stage["authorized"]})
        gate = object_fields(gates[stage_id])
        decision = choice(gate.get("decision"), {"passed", "failed", "unknown"})
        decided_at = utc_stamp(gate.get("at"))
        evidence = list(dict.fromkeys(ref for value in entries(gate.get("evidence")) if (ref := reference(value))))[:32]
        if decision is None or decision == "passed" and not (
            decided_at and evidence and (not index or decisions["M0"]["decision"] == "passed")
        ):
            raise InvalidSnapshot()
        decisions[stage_id] = {"decision": decision, "at": decided_at,
                               "review_task_id": match(gate.get("review_task_id"), UUID), "evidence": evidence}

    agents = [{"id": match(item.get("id"), PEER), "role": choice(item.get("role"), ROLES),
               "model": match(item.get("model"), MODEL), "effort": choice(item.get("effort"), EFFORTS)}
              for item in map(object_fields, raw["agents"])]
    peers = {item["id"] for item in agents}
    if None in peers or "governor" not in peers or len(peers) != len(agents):
        raise InvalidSnapshot()
    tasks, owners = [], {}
    for item in map(object_fields, raw["tasks"]):
        task_id = match(item.get("id"), UUID)
        if not task_id or task_id in owners or not choice(item.get("owner"), peers):
            raise InvalidSnapshot()
        owners[task_id] = item["owner"]
        tasks.append(task(item, peers))
    invocations = attribute_invocations([
        call for item in map(object_fields, raw["invocations"]) if (call := invocation(item, owners))
    ])
    pricing = project_estimates(invocations, price_table) if price_table else None
    result = {
        "at": at, "source_id": raw["source_id"], "run_id": RUN, "protocol": protocol,
        "machine": {"id": MACHINE, "name": NAME, "os": match(machine.get("os"), r"Windows(?: Server [0-9]{4}| [0-9]{2})?")},
        "campaign_state": choice(raw.get("campaign_state"), {"active", "completed"}),
        "agents": agents, "tasks": tasks, "gates": decisions, "workflow": workflow,
        "invocations": invocations,
    }
    if pricing:
        result["pricing"] = pricing
    return result


def main():
    default_prices = Path.home() / "Library" / "Caches" / "local.zy.flowline" / "prices.plist"
    parser = collector_parser(__doc__)
    parser.add_argument("--flowline-prices", type=Path, default=default_prices if default_prices.is_file() else None)
    parser.add_argument("--codex-quota", type=Path, default=DEFAULT_QUOTA_FILE)
    args = parser.parse_args()
    def _load():
        snap = project(fetch_snapshot(47930, "/dashboard"), read_flowline_prices(args.flowline_prices))
        quota = read_cached_quota(args.codex_quota, NAME)
        if quota is not None:
            snap["codex_weekly"] = quota
        return snap
    return run_collector(parser, args, lambda previous: observe(_load, previous, SCHEMA))


if __name__ == "__main__":
    raise SystemExit(main())
