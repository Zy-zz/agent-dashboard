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
STAGE_ID = r"M[0-9]{1,2}"
GROUP_ID = r"[a-z0-9][a-z0-9-]{0,39}"
SESSION_KEY = r"[0-9a-f]{16,64}"
GROUP_STATUSES = {"active", "completed", "archived"}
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


def task(item, peers, stage_ids, group_ids=None):
    gid = choice(item.get("group_id"), group_ids) if group_ids is not None else match(item.get("group_id"), GROUP_ID)
    return {
        "id": item["id"], "owner": item["owner"], "stage": choice(item.get("stage"), stage_ids),
        "type": choice(item.get("type"), TYPES | {"callback"}), "state": choice(item.get("state"), STATES) or "unknown",
        "created_at": utc_stamp(item.get("created_at")), "updated_at": utc_stamp(item.get("updated_at")),
        "source_peer": choice(item.get("source_peer"), peers | {"operator"}),
        "source_task_id": match(item.get("source_task_id"), UUID), "review_of_task_id": match(item.get("review_of_task_id"), UUID),
        "callback_peer": choice(item.get("callback_peer"), peers),
        "artifact_ids": list(dict.fromkeys(value for raw in entries(item.get("artifact_ids")) if (value := match(raw, UUID))))[:32],
        **({"group_id": gid} if gid else {}),
        **{key: value for key, limit in DISPLAY_LIMITS.items() if (value := display_text(item.get(key), limit))},
    }


def invocation(raw, owners, group_ids=None):
    peer, task_id = match(raw.get("peer"), PEER), match(raw.get("task_id"), UUID)
    started = utc_stamp(raw.get("started_at"))
    ref = reference(raw.get("reference"))
    if not (task_id and peer and owners.get(task_id) == peer and started and ref
            and re.fullmatch(rf"runs/{peer}/{task_id}/[0-9]{{1,8}}/invocation\.json", ref)):
        return None
    samples = entries(raw.get("usage"))
    last = object_fields(samples[-1]) if samples else {}
    counts = {key: value for key in USAGE if type(value := last.get(key)) is int and 0 <= value < 2**53}
    gid = choice(raw.get("group_id"), group_ids) if group_ids is not None else match(raw.get("group_id"), GROUP_ID)
    session_key = match(raw.get("session_key"), SESSION_KEY)
    resumed_key = match(raw.get("resumed_session_key"), SESSION_KEY)
    complete = raw.get("complete") if type(raw.get("complete")) is bool else None
    result = {
        "peer": peer, "task_id": task_id, "started_at": started, "finished_at": utc_stamp(raw.get("finished_at")),
        **{f"{kind}_model": match(raw.get(f"{kind}_model"), MODEL) for kind in ("requested", "verified")},
        **{f"{kind}_effort": choice(raw.get(f"{kind}_effort"), EFFORTS) for kind in ("requested", "verified")},
        "reference": ref, "read_only_verified": raw.get("read_only_verified") is True, "usage": [counts] if counts else [],
        **({"group_id": gid} if gid else {}),
    }
    if session_key is not None:
        result["_session_key"] = session_key
        result["_resumed_session_key"] = resumed_key
    if complete is not None:
        result["_complete"] = complete
    return result


def attribute_invocations(calls):
    """Attribute finished ENVI CLI calls via exact session identity when available, or monotonic peer deltas."""
    ordered = sorted(calls, key=lambda item: (time_value(item["started_at"]), item["reference"]))
    prior_by_peer = {}
    prior_by_session = {}
    seen_sessions = set()
    for call in ordered:
        session_key = call.pop("_session_key", None)
        resumed_key = call.pop("_resumed_session_key", None)
        complete = call.pop("_complete", None)
        finish = time_value(call.get("finished_at"))
        start = time_value(call.get("started_at"))
        raw_counts = call["usage"][-1] if call.get("usage") else {}
        if complete is False:
            if finish and raw_counts and any(raw_counts.values()):
                call["usage_gap"] = "unattributed"
            continue
        if not (finish and start and finish > start and raw_counts and any(raw_counts.values())):
            continue
        counts = bounded_subsets(raw_counts)
        if not counts:
            continue
        if session_key is not None:
            # Key by (peer, session_key) across groups so a governor session continuing from
            # group-01 into group-02 produces an exact incremental session_delta (never double-counted),
            # while fresh worker sessions in a new group always get new_session (never subtracted).
            skey = (call["peer"], session_key)
            is_first = skey not in seen_sessions
            seen_sessions.add(skey)
            prior = prior_by_session.get(skey)
            prior_by_session[skey] = (call, counts)
            if resumed_key is None and is_first:
                call["attribution"] = attributed_call("new_session", counts, call)
                continue
            if resumed_key == session_key and prior:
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
            call["usage_gap"] = "unattributed"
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


def project_groups(raw_groups, raw_active, peers, stage_ids):
    if raw_groups is None:
        return None, None
    if not isinstance(raw_groups, list) or not raw_groups:
        raise InvalidSnapshot()
    groups, group_ids = [], set()
    for item in map(object_fields, raw_groups):
        gid = match(item.get("id"), GROUP_ID)
        name = label(item.get("name"), 72)
        status = choice(item.get("status"), GROUP_STATUSES)
        created_at = utc_stamp(item.get("created_at"))
        archived_at = utc_stamp(item.get("archived_at")) if item.get("archived_at") is not None else None
        launched_by = choice(item.get("launched_by"), peers | {"operator"})
        stages = [s for s in entries(item.get("stages")) if choice(s, stage_ids)]
        group_peers = [p for p in entries(item.get("peers")) if choice(p, peers)]
        if not (gid and gid not in group_ids and name and status and created_at and launched_by and stages and group_peers):
            raise InvalidSnapshot()
        if item.get("archived_at") is not None and archived_at is None:
            raise InvalidSnapshot()
        group_ids.add(gid)
        group = {
            "id": gid, "name": name, "stages": list(dict.fromkeys(stages)),
            "status": status, "created_at": created_at, "launched_by": launched_by,
            "peers": list(dict.fromkeys(group_peers)),
        }
        if archived_at:
            group["archived_at"] = archived_at
        groups.append(group)
    active_group_id = choice(raw_active, group_ids) if raw_active is not None else None
    if raw_active is not None and active_group_id is None:
        raise InvalidSnapshot()
    return groups, active_group_id


def project(raw, price_table=None):
    raw = object_fields(raw)
    machine = object_fields(raw.get("machine"))
    at, protocol = utc_stamp(raw.get("at")), match(raw.get("protocol"), r"[A-Za-z0-9][A-Za-z0-9. -]{0,23}")
    if not (at and protocol and machine.get("id") == MACHINE and machine.get("name") == NAME
            and raw.get("run_id") == RUN and raw.get("source_id") == f"{MACHINE}:{RUN}"
            and all(isinstance(raw.get(key), list) for key in ("agents", "tasks", "invocations", "workflow"))):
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
        details = {key: label(stage.get(key), limit) for key, limit in (("name", 72), ("phase", 48), ("criterion", 500))}
        deps = stage.get("depends")
        valid_deps = (
            isinstance(deps, list)
            and ((index == 0 and deps == []) or (
                index > 0 and len(deps) >= 1 and len(set(deps)) == len(deps)
                and all(dep in expected_ids[:index] for dep in deps)
            ))
        )
        if stage.get("id") != stage_id or not valid_deps or type(stage.get("authorized")) is not bool or not all(details.values()):
            raise InvalidSnapshot()
        workflow.append({"id": stage_id, **details, "depends": deps, "authorized": stage["authorized"]})
        gate = object_fields(gates[stage_id])
        decision = choice(gate.get("decision"), {"passed", "failed", "unknown"})
        decided_at = utc_stamp(gate.get("at"))
        evidence = list(dict.fromkeys(ref for value in entries(gate.get("evidence")) if (ref := reference(value))))[:32]
        if decision is None or decision == "passed" and not (
            decided_at and evidence and all(decisions[dep]["decision"] == "passed" for dep in deps)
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
    stage_set = set(expected_ids)
    groups, active_group_id = project_groups(raw.get("groups"), raw.get("active_group_id"), peers, stage_set)
    group_ids = {g["id"] for g in groups} if groups is not None else None
    tasks, owners = [], {}
    for item in map(object_fields, raw["tasks"]):
        task_id = match(item.get("id"), UUID)
        if not task_id or task_id in owners or not choice(item.get("owner"), peers):
            raise InvalidSnapshot()
        owners[task_id] = item["owner"]
        tasks.append(task(item, peers, stage_set, group_ids))
    invocations = attribute_invocations([
        call for item in map(object_fields, raw["invocations"]) if (call := invocation(item, owners, group_ids))
    ])
    pricing = project_estimates(invocations, price_table) if price_table else None
    result = {
        "at": at, "source_id": raw["source_id"], "run_id": RUN, "protocol": protocol,
        "machine": {"id": MACHINE, "name": NAME, "os": match(machine.get("os"), r"Windows(?: Server [0-9]{4}| [0-9]{2})?")},
        "campaign_state": choice(raw.get("campaign_state"), {"active", "completed"}),
        "agents": agents, "tasks": tasks, "gates": decisions, "workflow": workflow,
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
