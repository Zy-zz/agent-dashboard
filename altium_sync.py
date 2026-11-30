"""Single latest Altium record set on the Windows host; cursor-based SSH updates."""
from __future__ import annotations

import argparse
from contextlib import contextmanager
import copy
import gzip
import hashlib
import io
import json
import os
from pathlib import Path
import runpy
import sys
import urllib.request

sys.path.insert(0, str(Path(__file__).resolve().parent))  # Windows embedded Python omits the script directory.

SCHEMA = "altium-sync-v1"
COLLECTIONS = ("tasks", "requests", "invocations")
MAX_WIRE_BYTES = 8 * 1024 * 1024
MAX_EXPANDED_BYTES = 32 * 1024 * 1024


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), sort_keys=True).encode("utf-8")


def revision(snapshot):
    return hashlib.sha256(encode(snapshot)).hexdigest()


def encode_packet(packet):
    data = encode(packet)
    if len(data) > MAX_EXPANDED_BYTES:
        raise ValueError("sync record set too large")
    packed = gzip.compress(data, mtime=0)
    if len(packed) > MAX_WIRE_BYTES:
        raise ValueError("sync packet too large")
    return packed


def decode_packet(data):
    if len(data) > MAX_WIRE_BYTES:
        raise ValueError("sync packet too large")
    try:
        with gzip.GzipFile(fileobj=io.BytesIO(data)) as stream:
            expanded = stream.read(MAX_EXPANDED_BYTES + 1)
    except (OSError, EOFError) as exc:
        raise ValueError("invalid compressed sync packet") from exc
    if len(expanded) > MAX_EXPANDED_BYTES:
        raise ValueError("expanded sync packet too large")
    return json.loads(expanded)


def record_key(collection, row):
    if collection == "invocations":
        return json.dumps([row["peer"], row["task_id"], str(row["run"])], separators=(",", ":"))
    return row["id" if collection == "tasks" else "response_id"]


def pick(row, fields):
    return {key: row[key] for key in fields.split() if key in row}


def compact(raw):
    import altium_collector as altium
    source = raw["a2a"]
    agents = []
    for row in source["agents"]:
        agent = pick(row, "id role model effort response_count timed_responses priced_responses tps priced_subtotal_usd")
        if isinstance(row.get("latest_actual_run"), dict):
            agent["latest_actual_run"] = pick(row["latest_actual_run"], "model effort context_utc")
        agents.append(agent)
    peers = {a["id"] for a in agents}
    intervals = altium.invocation_intervals(source.get("invocations", []), peers)
    invocations = [pick(row, "peer task_id run started_at finished_at") for row in source.get("invocations", [])
                   if isinstance(row, dict) and (row.get("peer"), row.get("task_id"), str(row.get("run"))) in intervals]
    requests = {}
    for row in source.get("requests", []):
        # Use the same eligibility rules as the existing projection, including incomplete duplicates.
        if altium.response_usage([row], peers, inv_intervals=intervals):
            requests.setdefault(row["response_id"], pick(row,
                "peer_id response_id response_completed association_state started_utc ended_utc recorded_utc "
                "output_tokens estimate_usd a2a_task_id task_id invocation_run group_id model input_tokens cached_input_tokens"))
    tasks = []
    for row in source["tasks"]:
        task = pick(row, "id peer_id phase task_type task_category state created_utc started_utc completed_utc "
                        "source_peer source_task_id review_of_task_id group_id")
        task["name"] = altium.task_summary(row, row["peer_id"], row["id"])["title"]
        tasks.append(task)
    a2a = pick(source, "schema backend runtime_at active_group_id")
    a2a.update(agents=agents, tasks=tasks, requests=list(requests.values()), invocations=invocations,
               gates={key: pick(gate, "decision at review_task_id") for key, gate in source.get("gates", {}).items()})
    if "groups" in source:
        a2a["groups"] = [pick(row, "id name status created_at archived_at launched_by stages peers") for row in source["groups"]]
    for collection in COLLECTIONS:
        unique = {record_key(collection, row): row for row in a2a[collection]}
        a2a[collection] = [unique[key] for key in sorted(unique)]
    return {**pick(raw, "schema generated_utc root_session_id"),
            "machine": pick(raw.get("machine", {}), "os"),
            "phases": [pick(row, "id name state depends_on acceptance_scope") for row in raw.get("phases", [])], "a2a": a2a}


def packet_for(current, previous=None, cursor=None):
    rev = revision(current)
    packet = {"schema": SCHEMA, "revision": rev}
    if not previous or cursor != previous.get("revision") or previous["snapshot"]["root_session_id"] != current["root_session_id"]:
        return {**packet, "mode": "full", "snapshot": current}
    before = previous["snapshot"]["a2a"]
    upserts, removed = {}, {}
    for collection in COLLECTIONS:
        old = {record_key(collection, row): row for row in before[collection]}
        new = {record_key(collection, row): row for row in current["a2a"][collection]}
        upserts[collection] = [row for key, row in new.items() if old.get(key) != row]
        removed[collection] = [key for key in old if key not in new]
    return {**packet, "mode": "delta", "base": cursor,
            "meta": {**{key: value for key, value in current.items() if key != "a2a"},
                     "a2a": {key: value for key, value in current["a2a"].items() if key not in COLLECTIONS}},
            "upserts": upserts, "removed": removed}


def _apply_packet(previous, packet):
    if packet.get("schema") != SCHEMA:
        raise ValueError("invalid sync schema")
    if packet.get("mode") == "full":
        snapshot = packet["snapshot"]
    elif packet.get("mode") == "delta" and previous and packet.get("base") == previous["revision"]:
        snapshot = copy.deepcopy(packet["meta"])
        for collection in COLLECTIONS:
            rows = {record_key(collection, row): row for row in previous["snapshot"]["a2a"][collection]}
            for key in packet["removed"][collection]:
                rows.pop(key, None)
            for row in packet["upserts"][collection]:
                rows[record_key(collection, row)] = row
            snapshot["a2a"][collection] = [rows[key] for key in sorted(rows)]
    else:
        raise ValueError("sync base mismatch")
    if revision(snapshot) != packet.get("revision"):
        raise ValueError("sync checksum mismatch")
    return {"revision": packet["revision"], "snapshot": snapshot}


def apply_packet(previous, packet):
    try:
        return _apply_packet(previous, packet)
    except (KeyError, TypeError, AttributeError) as exc:
        raise ValueError("invalid sync packet") from exc


@contextmanager
def cache_lock(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.with_suffix(".lock").open("a+b") as handle:
        handle.seek(0, 2)
        if handle.tell() == 0:
            handle.write(b"0")
            handle.flush()
        handle.seek(0)
        if os.name == "nt":
            import msvcrt
            msvcrt.locking(handle.fileno(), msvcrt.LK_LOCK, 1)
        else:
            import fcntl
            fcntl.flock(handle, fcntl.LOCK_EX)
        try:
            yield
        finally:
            handle.seek(0)
            if os.name == "nt":
                msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                fcntl.flock(handle, fcntl.LOCK_UN)


def capture(workspace):
    import winreg
    telemetry = runpy.run_path(str(workspace / "tools/dashboard/a2a-telemetry.py"))
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with opener.open("http://127.0.0.1:47220/runtime/snapshot", timeout=15) as response:
        runtime = json.load(response)
    a2a = telemetry["collect"](runtime, workspace, Path.home() / ".codex/sessions")
    handoff = telemetry["read_json"](workspace / "docs/handoff.json")
    status = telemetry["read_json"](workspace / "docs/status.json")
    with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows NT\CurrentVersion") as key:
        product = winreg.QueryValueEx(key, "ProductName")[0]
    return {"schema": 1, "generated_utc": a2a["generated_utc"], "root_session_id": handoff["root_session_id"],
            "machine": {"os": product}, "phases": status.get("phases", []), "a2a": a2a}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workspace", type=Path, required=True)
    parser.add_argument("--cache", type=Path, default=Path(__file__).with_name("latest.json.gz"))
    parser.add_argument("--since")
    args = parser.parse_args()
    import altium_collector as altium
    with cache_lock(args.cache):
        args.cache.with_suffix(".tmp").unlink(missing_ok=True)
        try:
            previous = json.loads(gzip.decompress(args.cache.read_bytes())) if args.cache.exists() else None
        except (gzip.BadGzipFile, EOFError, ValueError):
            previous = None  # The source logs can rebuild a corrupt derived cache without replaying model work.
        current = compact(capture(args.workspace))
        altium.project(current)  # Reject invalid captures before replacing the last complete record set.
        packet = packet_for(current, previous, args.since)
        wire = encode_packet(packet)
        pending = args.cache.with_suffix(".tmp")
        try:
            pending.write_bytes(gzip.compress(encode({"revision": packet["revision"], "snapshot": current}), mtime=0))
            os.replace(pending, args.cache)
        finally:
            pending.unlink(missing_ok=True)
    sys.stdout.buffer.write(wire)


if __name__ == "__main__":
    main()
