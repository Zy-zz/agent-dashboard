"""Publish the Altium A2A machine from the existing local dashboard API."""

import math
import re
import subprocess
from pathlib import Path

from codex_quota import DEFAULT_QUOTA_FILE, read_cached_quota
from runtime_collector import (
    MODEL, PEER, STATES, TYPES, UUID, InvalidSnapshot, choice, collector_parser,
    display_text, entries, fetch_snapshot, match, object_fields, observe,
    read_flowline_prices, run_collector, time_value, utc_stamp,
)

SCHEMA = "altium-dashboard-runtime-v1"
HOST = "zy-windows-01"
# Allow slow snapshot reconstruction and the next in-flight fetch before the file updates.
STALE_SECONDS = 180
MAX_RESPONSE_BYTES = 128 * 1024 * 1024
MAX_SYNC_BYTES = 8 * 1024 * 1024
EFFORTS = {"none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"}
PHASE = r"P(?:[0-9]|1[0-7])"
GROUP_ID = r"[a-z0-9][a-z0-9-]{0,39}"
GROUP_STATUSES = {"active", "completed", "archived"}
PHASE_STATES = {"verified", "accepted_bounded", "repair_in_progress", "awaiting_dependency",
                "prerequisite_unpassed", "planned", "in_progress", "failed"}


def timestamp(value):
    if not isinstance(value, str):
        return None
    return utc_stamp(re.sub(r"(\.\d{6})\d+(?=Z$)", r"\1", value.replace("+00:00", "Z")))


def stamp_ms(value):
    dt = time_value(value)
    if dt is None:
        return None
    return int(dt.replace(microsecond=0).timestamp()) * 1000 + (dt.microsecond // 1000)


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


def task_summary(task, owner, task_id, group_ids=None):
    category = task.get("task_category")
    # Altium legacy task names may contain raw dispatch text. Use only a short, allowlisted title.
    name = task.get("name")
    title = None
    if category != "callback" and isinstance(name, str):
        first_phrase = re.split(r"[\r\n:：。；;，]|" + UUID, name[:200], maxsplit=1)[0].strip()
        title = display_text(name, 72) or display_text(first_phrase, 72)
    gid = choice(task.get("group_id"), group_ids) if group_ids is not None else match(task.get("group_id"), GROUP_ID)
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
        **({"group_id": gid} if gid else {}),
    }


def project_groups(raw_groups, raw_active, peers):
    if not isinstance(raw_groups, list) or not raw_groups:
        return None, None
    groups, group_ids = [], set()
    for item in map(object_fields, raw_groups):
        gid = match(item.get("id"), GROUP_ID)
        name = display_text(item.get("name"), 72)
        status = choice(item.get("status"), GROUP_STATUSES)
        created_at = timestamp(item.get("created_at"))
        archived_at = timestamp(item.get("archived_at")) if item.get("archived_at") is not None else None
        launched_by = choice(item.get("launched_by"), peers | {"operator"})
        stages = [s for s in entries(item.get("stages")) if match(s, PHASE)]
        group_peers = [p for p in entries(item.get("peers")) if choice(p, peers)]
        if not (gid and gid not in group_ids and name and status and created_at and launched_by and stages and group_peers):
            continue
        group_ids.add(gid)
        group = {
            "id": gid, "name": name, "stages": list(dict.fromkeys(stages)),
            "status": status, "created_at": created_at, "launched_by": launched_by,
            "peers": list(dict.fromkeys(group_peers)),
        }
        if archived_at:
            group["archived_at"] = archived_at
        groups.append(group)
    if not groups:
        return None, None
    active_group_id = choice(raw_active, group_ids) if raw_active is not None else None
    return groups, active_group_id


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


def fallback_usd(req, rates):
    if not rates:
        return None
    model = match(req.get("model"), MODEL)
    row = rates.get(model) if model else None
    input_tokens = count(req.get("input_tokens"))
    output_tokens = count(req.get("output_tokens"))
    cached_tokens = count(req.get("cached_input_tokens"))
    if cached_tokens is None and input_tokens is not None:
        cached_tokens = 0
    if row is None or None in (input_tokens, output_tokens, cached_tokens) or cached_tokens > input_tokens:
        return None
    input_rate, output_rate, cached_rate = row
    estimate = (input_tokens - cached_tokens) * input_rate + output_tokens * output_rate + cached_tokens * cached_rate
    return estimate if math.isfinite(estimate) and estimate >= 0 else None


def invocation_intervals(invocations, agents):
    intervals = {}
    for inv in map(object_fields, invocations):
        peer = match(inv.get("peer"), PEER)
        task_id = match(inv.get("task_id"), UUID)
        run = inv.get("run")
        start, end = timestamp(inv.get("started_at")), timestamp(inv.get("finished_at"))
        if peer in agents and task_id and run is not None and start:
            valid_end = end if end and stamp_ms(end) > stamp_ms(start) else None
            intervals[(peer, task_id, str(run))] = (start, valid_end)
    return intervals


def coalesced_tps(samples):
    timed = []
    for sample in samples:
        start, end, out = time_value(sample.get("start")), time_value(sample.get("at")), sample.get("output_tokens")
        if start and end and end > start and type(out) is int and out >= 0:
            timed.append((start.timestamp(), end.timestamp(), out))
    if not timed:
        return None, 0
    timed.sort(key=lambda item: (item[1], item[0]))
    intervals, elapsed, total_out = [], 0.0, 0
    for start, end, out in timed:
        while intervals and intervals[-1][1] >= start:
            p_start, p_end = intervals.pop()
            start = min(start, p_start)
            elapsed -= p_end - p_start
        intervals.append((start, end))
        elapsed += end - start
        total_out += out
    return (total_out / elapsed if elapsed > 0 else None), len(timed)


def _assign_invocation_spans(items, inv_start, inv_end):
    """Assign non-overlapping millisecond-strict spans to responses sharing an invocation."""
    inv_start_ms = stamp_ms(inv_start)
    if inv_start_ms is None:
        return
    inv_end_ms = stamp_ms(inv_end) if inv_end else None
    timed = []
    untimed = []
    for sample, rec_utc, output, response_id in items:
        rec_ms = stamp_ms(rec_utc) if rec_utc else None
        if rec_utc and rec_ms is not None and rec_ms > inv_start_ms:
            timed.append((rec_ms, response_id, sample, rec_utc, output))
        else:
            untimed.append((sample, output))
    if timed:
        timed.sort(key=lambda row: (row[0], row[1]))
        prev_start, prev_end, prev_end_ms = inv_start, inv_start, inv_start_ms
        last_timed_sample = None
        for end_ms, _, sample, rec_utc, output in timed:
            if end_ms > prev_end_ms:
                span_start = prev_end
                prev_start = span_start
                prev_end = rec_utc
                prev_end_ms = end_ms
            else:
                span_start = prev_start
            sample.update(start=span_start, at=rec_utc, output_tokens=output)
            last_timed_sample = sample
        if inv_end and inv_end_ms is not None and inv_end_ms > prev_end_ms and last_timed_sample is not None:
            last_timed_sample["at"] = inv_end
    if inv_end and inv_end_ms is not None and inv_end_ms > inv_start_ms:
        for sample, output in untimed:
            sample.update(start=inv_start, at=inv_end, output_tokens=output)


def response_usage(requests, agents, rates=None, inv_intervals=None, group_ids=None, task_groups=None):
    samples = {}
    pending = {}
    inv_intervals = inv_intervals or {}
    task_groups = task_groups or {}
    for req in map(object_fields, requests):
        peer = match(req.get("peer_id"), PEER)
        response_id = match(req.get("response_id"), r"[A-Za-z0-9_-]{1,128}")
        if (peer not in agents or not response_id or req.get("response_completed") is not True
                or req.get("association_state") != "unique_invocation_interval"):
            continue
        start, end = timestamp(req.get("started_utc")), timestamp(req.get("ended_utc"))
        rec_utc = timestamp(req.get("recorded_utc"))
        output = count(req.get("output_tokens"))
        task_id = match(req.get("a2a_task_id") or req.get("task_id"), UUID)
        run = req.get("invocation_run")
        inv_key = (peer, task_id, str(run)) if task_id and run is not None else None
        inv_matched = inv_intervals.get(inv_key) if inv_key else None
        explicit_timed = bool(start and end and output is not None and stamp_ms(end) > stamp_ms(start))
        at = end if explicit_timed else (rec_utc or (inv_matched[1] if inv_matched else None))
        if not at:
            continue
        sample = {"peer": peer, "at": at}
        gid = (choice(req.get("group_id"), group_ids) if group_ids is not None else match(req.get("group_id"), GROUP_ID)) or (task_groups.get(task_id) if task_id else None)
        if gid:
            sample["group_id"] = gid
        if explicit_timed:
            sample.update(start=start, output_tokens=output)
        usd = metric(req.get("estimate_usd"))
        if usd is None:
            usd = fallback_usd(req, rates)
        if usd is not None:
            sample["usd"] = usd
        if response_id not in samples:
            samples[response_id] = sample
            if not explicit_timed and output is not None and inv_matched is not None:
                pending.setdefault(inv_key, []).append((sample, rec_utc, output, response_id))
    for inv_key, items in pending.items():
        inv_start, inv_end = inv_intervals[inv_key]
        _assign_invocation_spans(items, inv_start, inv_end)
    return list(samples.values())


def project(raw, price_table=None):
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

    groups, active_group_id = project_groups(a2a.get("groups"), a2a.get("active_group_id"), set(agents))
    group_ids = {g["id"] for g in groups} if groups is not None else None

    tasks = {}
    for task in map(object_fields, a2a["tasks"]):
        task_id = match(task.get("id"), UUID)
        owner = match(task.get("peer_id"), PEER)
        if not task_id or task_id in tasks or owner not in agents:
            raise InvalidSnapshot("invalid Altium task list")
        tasks[task_id] = task_summary(task, owner, task_id, group_ids)
    for task in tasks.values():
        original = tasks.get(task["source_task_id"])
        if task["type"] == "callback" and original and original["owner"] == task["source_peer"]:
            original["callback_peer"] = task["owner"]

    task_groups = {tid: t["group_id"] for tid, t in tasks.items() if t.get("group_id")}
    rates = price_table[0] if price_table else None
    inv_intervals = invocation_intervals(entries(a2a.get("invocations")), agents)
    responses = response_usage(entries(a2a.get("requests")), agents, rates, inv_intervals, group_ids, task_groups)
    by_peer = {}
    for sample in responses:
        by_peer.setdefault(sample["peer"], []).append(sample)
    for peer, summary in agents.items():
        peer_samples = by_peer.get(peer, [])
        if not peer_samples:
            continue
        tps_val, timed_cnt = coalesced_tps(peer_samples)
        if tps_val is not None and timed_cnt > (summary["timed_responses"] or 0):
            summary["response_count"] = max(summary["response_count"] or 0, len(peer_samples))
            summary["timed_responses"] = timed_cnt
            summary["tps"] = tps_val
        if rates:
            priced_samples = [s["usd"] for s in peer_samples if "usd" in s]
            if priced_samples and len(priced_samples) > (summary["priced_responses"] or 0):
                summary["response_count"] = max(summary["response_count"] or 0, len(peer_samples))
                summary["priced_responses"] = len(priced_samples)
                summary["cost_usd"] = sum(priced_samples)

    machine = object_fields(raw.get("machine"))
    phases, gates = workflow(raw, a2a)
    run = f"altium-personal-{root}"
    result = {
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
        "responses": responses,
    }
    if groups is not None:
        result["groups"] = groups
    if active_group_id is not None:
        result["active_group_id"] = active_group_id
    return result


def fetch_sync(ssh_config, ssh_host, previous):
    from altium_sync import apply_packet, decode_packet
    command = (r'C:\Users\Administrator\altium-personal\.tools\gerbonara-1.6.3\python.exe '
               r'C:\Users\Administrator\altium-control\dashboard-sync\altium_sync.py '
               r'--workspace C:\Users\Administrator\altium-personal')
    if previous:
        cursor = previous["revision"]
        if not re.fullmatch(r"[0-9a-f]{64}", cursor):
            raise InvalidSnapshot("invalid sync cursor")
        command += " --since " + cursor
    try:
        result = subprocess.run(["ssh", "-F", str(ssh_config), "-o", "BatchMode=yes", "-o", "ConnectTimeout=8",
                                 ssh_host, command], capture_output=True, timeout=90)
    except subprocess.SubprocessError as exc:
        raise OSError("Windows sync failed") from exc
    if result.returncode:
        raise OSError("Windows sync failed")
    if len(result.stdout) > MAX_SYNC_BYTES:
        raise InvalidSnapshot("source_too_large")
    return apply_packet(previous, decode_packet(result.stdout))


def main():
    parser = collector_parser(__doc__)
    parser.add_argument("--flowline-prices", type=Path)
    parser.add_argument("--codex-quota", type=Path, default=DEFAULT_QUOTA_FILE)
    parser.add_argument("--port", type=int, default=18765)
    parser.add_argument("--ssh-config", type=Path, help="Use incremental SSH sync instead of the legacy full HTTP response.")
    parser.add_argument("--ssh-host", default="zy-windows-01-operator")
    args = parser.parse_args()
    sync_state = None
    def _load():
        nonlocal sync_state
        candidate = fetch_sync(args.ssh_config, args.ssh_host, sync_state) if args.ssh_config else None
        raw = candidate["snapshot"] if candidate else fetch_snapshot(args.port, "/api/dashboard", timeout=65,
                    headers={"Host": "127.0.0.1:8765"}, max_response=MAX_RESPONSE_BYTES)
        snap = project(raw, read_flowline_prices(args.flowline_prices))
        if candidate:
            sync_state = candidate
        quota = read_cached_quota(args.codex_quota, HOST)
        if quota is not None:
            snap["codex_weekly"] = quota
        return snap
    return run_collector(parser, args, lambda previous: observe(_load, previous, SCHEMA, STALE_SECONDS))


if __name__ == "__main__":
    raise SystemExit(main())
