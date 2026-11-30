"""Publish the VASP governor's allowlisted runtime state for the loopback dashboard."""

import argparse
import http.client
import json
import math
import os
import plistlib
import re
import stat
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path
from xml.parsers.expat import ExpatError

from codex_quota import DEFAULT_QUOTA_FILE, read_cached_quota, read_cached_sessions, session_key_of

SCHEMA = "vasp-dashboard-runtime-v1"
POLL_SECONDS = 5
STALE_SECONDS = 30
MAX_RESPONSE = 64 * 1024 * 1024
MAX_STATE = 8 * 1024 * 1024
MAX_PRICE_BYTES = 4 * 1024 * 1024
WORKFLOW = Path(__file__).with_name("src") / "workflow.json"
STAGES = tuple(f"P{i}" for i in range(13))
ROLES = {
    "coordination", "discovery", "scientific-implementation",
    "dashboard-implementation", "independent-review",
}
MODEL = r"[a-z][a-z0-9._-]{1,63}"
TYPES = {"implementation", "validation", "coordination", "review", "model-proof"}
STATES = {"submitted", "working", "completed", "failed", "canceled", "input-required", "rejected"}
GROUP_ID = r"[a-z0-9][a-z0-9-]{0,39}"
GROUP_STATUSES = {"active", "completed", "archived"}
USAGE = (
    "input_tokens", "cached_input_tokens", "cache_write_input_tokens",
    "output_tokens", "reasoning_output_tokens",
)


ASSIGNMENT_LIMIT = 16_000
ASSIGNMENT_SCAN_LIMIT = 64000
ASSIGNMENT_BUDGET = 384 * 1024
HIDDEN = "[已隐藏]"
INTERNAL_BLOCK = re.compile(
    r"(?is)<(system|developer|environment_context|environment|config|auth|stderr|logs?)\b[^>]*>"
    r".*?(?:</\1\s*>|\Z)"
)
INTERNAL_FENCE = re.compile(r"(?ims)^[ \t]*\x60{3}(?:env|dotenv|config|auth|stderr|logs?)\b[^\n]*\n.*?(?:^[ \t]*\x60{3}[ \t]*(?=\n|\Z)|\Z)")
SENSITIVE_LINE = re.compile(r"(?im)^([ \t]*(?:proxy-authorization|authorization|(?:set-)?cookie|stderr)\s*:[ \t]*)[^\n]+")
PRIVATE_KEY = re.compile(r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|\Z)", re.IGNORECASE)
CREDENTIAL = r"(?:[a-z0-9_-]*[-_])?(?:pass(?:word|wd|phrase)?|token|secret|api[-_]?key|private[-_]?key|credential|authorization|cookie)"
CREDENTIAL_VALUE = r"""(?:"(?:\\[^\n]|[^"\\\n])*(?:"|(?=\n|\Z))|'(?:\\[^\n]|[^'\\\n])*(?:'|(?=\n|\Z))|\x60[^\x60\n]*(?:\x60|(?=\n|\Z))|[^\s,;}\]]+)"""
CREDENTIAL_PAIR = re.compile(r"(?i)((?<![a-z0-9_-])" + CREDENTIAL + r"""["']?[ \t]*[:=][ \t]*)""" + CREDENTIAL_VALUE)
CREDENTIAL_FLAG = re.compile(r"(?i)((?<![a-z0-9_-])--" + CREDENTIAL + r"[ \t]+)" + CREDENTIAL_VALUE)
AUTH_VALUE = re.compile(r"\b(?:Bearer|Basic)[ \t]+[A-Za-z0-9_+/=.-]{4,}", re.IGNORECASE)
URL_USERINFO = re.compile(r"(?i)(\b[a-z][a-z0-9+.-]*://)[^/\s:@]+:[^/\s@]+@")
KNOWN_SECRET = re.compile(
    r"\b(?:sk-(?:proj-|ant-)?[A-Za-z0-9_-]{10,}|gh[pousr]_[A-Za-z0-9_]{10,}|"
    r"github_pat_[A-Za-z0-9_]{10,}|xox[baprs]-[A-Za-z0-9-]{10,}|"
    r"(?:AKIA|ASIA)[A-Z0-9]{16}|AIza[A-Za-z0-9_-]{30,}|"
    r"eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)"
)

INTERNAL_KEYS = {"environment", "environment_context", "config", "auth", "messages",
                 "history", "system", "developer", "argv", "stderr", "stdout"}
STRUCTURED_FENCE = re.compile(r"(?ims)^[ \t]*\x60{3}(?:json|ya?ml)\b[^\n]*\n(.*?)^[ \t]*\x60{3}[ \t]*(?=\n|\Z)")
INTERNAL_KEY_LINE = re.compile(r"(?im)^[ \t]*[\"']?(?:environment(?:_context)?|config|auth|messages|history|system|developer|argv|stderr|stdout)[\"']?[ \t]*:")

CONTROL_TEXT = re.compile(r"[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069\ud800-\udfff]")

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


def project_groups(raw_groups, raw_active, peers):
    if raw_groups is None:
        if raw_active is not None:
            raise InvalidSnapshot("invalid active_group_id")
        return None, None
    if not isinstance(raw_groups, list) or not raw_groups:
        raise InvalidSnapshot("invalid groups")
    groups, group_ids = [], set()
    for item in map(object_fields, raw_groups):
        gid = match(item.get("id"), GROUP_ID)
        name = display_text(item.get("name"), 72)
        status = choice(item.get("status"), GROUP_STATUSES)
        created_at = utc_stamp(item.get("created_at"))
        archived_at = utc_stamp(item.get("archived_at")) if item.get("archived_at") is not None else None
        launched_by = choice(item.get("launched_by"), peers | {"operator"})
        stages = [s for s in entries(item.get("stages")) if choice(s, STAGES)]
        group_peers = [p for p in entries(item.get("peers")) if choice(p, peers)]
        if not (gid and gid not in group_ids and name and status and created_at and launched_by and stages and group_peers):
            raise InvalidSnapshot("invalid group entry")
        if item.get("archived_at") is not None and archived_at is None:
            raise InvalidSnapshot("invalid group archived_at")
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
        raise InvalidSnapshot("invalid active_group_id")
    return groups, active_group_id


def infer_group_id(stamp_str, groups):
    if not groups or not stamp_str:
        return None
    target = time_value(utc_stamp(stamp_str))
    if target is None:
        return None
    ordered = sorted(
        groups,
        key=lambda g: time_value(g["created_at"]) or datetime.min.replace(tzinfo=timezone.utc),
    )
    for g in ordered:
        start = time_value(g["created_at"])
        end = time_value(g.get("archived_at"))
        if start and (end is None and target >= start or end is not None and start <= target <= end):
            return g["id"]
    for g in ordered:
        end = time_value(g.get("archived_at"))
        if end is not None and target <= end:
            return g["id"]
    return ordered[-1]["id"]



def dispatch_message(raw, meta):
    """Project a verified creation message at the first history position."""
    task_id = match(raw.get("id"), UUID)
    context = match(raw.get("contextId"), UUID)
    if (raw.get("kind") != "task" or not task_id or not context
            or not match(meta.get("owner"), PEER) or not match(meta.get("source_peer"), rf"{PEER}|operator")
            or meta.get("execution_backend") != "codex-cli"):
        return None, None

    history = entries(raw.get("history"))
    message = object_fields(history[0]) if history else {}
    if (message.get("kind") != "message" or message.get("role") != "user"
            or message.get("taskId") != task_id or message.get("contextId") != context
            or not match(message.get("messageId"), UUID)):
        return None, None

    metadata = message.get("metadata", {})
    control = metadata.get("runtime", {}) if isinstance(metadata, dict) else None
    if not isinstance(control, dict):
        return None, None
    mode = control.get("mode", "task")
    if (mode not in ("task", "notification")
            or (mode == "notification" and meta.get("owner") != "governor")
            or control.get("gate_decision")
            or control.get("stage") != meta.get("stage")
            or control.get("task_type", "implementation") != meta.get("task_type")
            or control.get("review_of_task_id") != meta.get("review_of_task_id")):
        return None, None

    parts = entries(message.get("parts"))
    if not parts or not all(
        isinstance(part, dict)
        and ((part.get("kind") == "text" and isinstance(part.get("text"), str))
             or (part.get("kind") == "data" and isinstance(part.get("data"), dict)))
        for part in parts
    ):
        return None, None
    if mode == "notification":
        return "callback", None
    return None, dispatch_text(parts)


def internal_payload(text):
    compact = text.lstrip()
    if not compact.startswith(("{", "[")):
        return False
    try:
        document = json.loads(compact)
    except (ValueError, RecursionError):
        return False
    pending = [document]
    while pending:
        row = pending.pop()
        if isinstance(row, dict):
            if INTERNAL_KEYS.intersection(row) or row.get("role") in ("system", "developer"):
                return True
            pending.extend(row.values())
        elif isinstance(row, list):
            pending.extend(row)
    return False


def dispatch_text(parts):
    text_parts = []
    size = 0
    for part in map(object_fields, entries(parts)):
        if part.get("kind") != "text":
            continue
        text = part.get("text")
        if not isinstance(text, str):
            return None
        size += len(text) + (1 if text_parts else 0)
        if size > ASSIGNMENT_SCAN_LIMIT:
            return None
        text_parts.append(text)
    text = "\n".join(text_parts).replace("\r\n", "\n").replace("\r", "\n")
    if not text.strip():
        return None
    # The runtime's composed launch input is not a dispatch, even if pasted into one.
    if (('"a2a_task_id"' in text and '"new_messages"' in text) or text.lstrip().startswith("A2A task update:")
            or internal_payload(text)):
        return None

    safe = STRUCTURED_FENCE.sub(
        lambda block: HIDDEN if internal_payload(block[1]) or INTERNAL_KEY_LINE.search(block[1]) else block[0], text)
    changed = safe != text
    text = safe
    rules = (
        (INTERNAL_BLOCK, HIDDEN), (INTERNAL_FENCE, HIDDEN), (PRIVATE_KEY, HIDDEN),
        (SENSITIVE_LINE, r"\1" + HIDDEN), (CREDENTIAL_PAIR, r"\1" + HIDDEN),
        (CREDENTIAL_FLAG, r"\1" + HIDDEN), (URL_USERINFO, r"\1" + HIDDEN + "@"),
        (AUTH_VALUE, HIDDEN), (KNOWN_SECRET, HIDDEN), (CONTROL_TEXT, HIDDEN),
    )
    for pattern, replacement in rules:
        text, count = pattern.subn(replacement, text)
        changed = changed or bool(count)
    return {"text": text[:ASSIGNMENT_LIMIT], "redacted": changed, "truncated": len(text) > ASSIGNMENT_LIMIT}


def task_summary(raw, group_ids=None, groups=None):
    meta = object_fields(raw.get("metadata"))
    status = object_fields(raw.get("status"))
    origin, assignment = dispatch_message(raw, meta)
    artifacts = (match(object_fields(item).get("artifactId"), UUID) for item in entries(raw.get("artifacts")))
    labels = {key: text for key, limit in DISPLAY_LIMITS.items()
              if (text := display_text(meta.get(key), limit)) is not None}
    created_at = utc_stamp(meta.get("created_at"))
    updated_at = utc_stamp(status.get("timestamp"))
    group_id = choice(meta.get("group_id"), group_ids) if group_ids is not None else None
    if group_id is None and groups:
        group_id = infer_group_id(created_at or updated_at, groups)
    return {
        **labels,
        **({"assignment": assignment} if assignment else {}),
        **({"group_id": group_id} if group_id else {}),
        "id": match(raw.get("id"), UUID),
        "owner": match(meta.get("owner"), PEER),
        "stage": choice(meta.get("stage"), STAGES),
        "type": origin or choice(meta.get("task_type"), TYPES),
        "state": choice(status.get("state"), STATES) or "unknown",
        "created_at": created_at,
        "updated_at": updated_at,
        "source_peer": match(meta.get("source_peer"), rf"{PEER}|operator"),
        "source_task_id": match(meta.get("source_task_id"), UUID),
        "review_of_task_id": match(meta.get("review_of_task_id"), UUID),
        "callback_peer": match(meta.get("callback_peer"), PEER),
        "artifact_ids": list(dict.fromkeys(item for item in artifacts if item))[:32],
    }


def invocation_summary(raw, task_groups=None, group_ids=None, groups=None):
    peer = match(raw.get("peer"), PEER)
    task = match(raw.get("task_id"), UUID)
    started = utc_stamp(raw.get("started_at"))
    path = raw.get("path")
    receipt = re.fullmatch(RECEIPT, path) if isinstance(path, str) else None
    if not (peer and task and started and raw.get("backend") == "codex-cli"
            and receipt and receipt.groups() == (peer, task)):
        return None

    efforts = {"none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"}
    proof = object_fields(raw.get("proof"))
    context = object_fields(proof.get("turn_context"))
    verified = proof.get("verified_model_effort") is True
    samples = entries(raw.get("usage"))
    event = object_fields(samples[-1]) if samples else {}
    known = {key: event[key] for key in USAGE
             if type(event.get(key)) is int and 0 <= event[key] <= 2**53 - 1}
    group_id = choice(raw.get("group_id"), group_ids) if group_ids is not None else None
    if group_id is None and isinstance(task_groups, dict):
        group_id = task_groups.get(task)
    if group_id is None and groups:
        group_id = infer_group_id(started, groups)
    return {
        "peer": peer,
        "task_id": task,
        **({"group_id": group_id} if group_id else {}),
        "started_at": started,
        "finished_at": utc_stamp(raw.get("finished_at")),
        "requested_model": match(raw.get("requested_model"), MODEL),
        "requested_effort": choice(raw.get("requested_effort"), efforts),
        "verified_model": match(context.get("model"), MODEL) if verified else None,
        "verified_effort": choice(context.get("effort") or context.get("model_reasoning_effort"), efforts) if verified else None,
        "read_only_verified": proof.get("verified_read_only") is True,
        "reference": path,
        "usage": [known] if known else [],
    }



def invocation_attribution(receipts, task_owners, declared, live_sessions=None,
                           task_groups=None, group_ids=None, groups=None):
    """Use one copy per verified receipt path and the previous call of that peer as a baseline."""
    by_path = {}
    conflicts = set()
    for raw in map(object_fields, receipts):
        call = invocation_summary(raw, task_groups=task_groups, group_ids=group_ids, groups=groups)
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
    latest_by_session = {}
    for call, session, *_ in calls:
        if session:
            session_owners.setdefault(session, set()).add(call["peer"])
            latest_by_session[(call["peer"], session)] = call["reference"]
    missing_peers = {peer for reference, peer in declared.items() if reference not in by_path}
    previous = {}
    seen_sessions = set()
    live_map = live_sessions if isinstance(live_sessions, dict) else {}
    result = []
    for item in calls:
        call, session, resumed, fresh, complete = item
        prior = previous.get(call["peer"])
        if complete or call["finished_at"]:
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
        elif (not complete and not call["finished_at"] and session and call["reference"] not in conflicts
              and len(session_owners[session]) == 1 and live_map
              and latest_by_session.get((call["peer"], session)) == call["reference"]):
            live = live_map.get(session_key_of(session))
            if isinstance(live, dict):
                obs_at = utc_stamp(live.get("observed_at"))
                obs_dt, start_dt = time_value(obs_at), time_value(call["started_at"])
                live_raw = object_fields(live.get("usage"))
                live_counts = bounded_subsets({
                    k: live_raw[k] for k in USAGE if type(live_raw.get(k)) is int and 0 <= live_raw[k] < 2**53
                })
                if obs_at and obs_dt and start_dt and obs_dt > start_dt and live_counts and any(live_counts.values()):
                    call["observed_at"] = obs_at
                    call["usage"] = [live_counts]
                    if not call["verified_model"] and match(live.get("model"), MODEL):
                        call["verified_model"] = live["model"]
                    if not call["verified_effort"] and choice(live.get("effort"), {"none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"}):
                        call["verified_effort"] = live["effort"]
                    if live.get("read_only") is True:
                        call["read_only_verified"] = True
                    if new_session:
                        call["attribution"] = attributed_call("live_session", live_counts, call, end_stamp=obs_at)
                    elif (resumed == session and call["peer"] not in missing_peers and prior
                          and prior[1] == session and comparable(prior[0], call)):
                        baseline = scope_counts(prior, conflicts)
                        if baseline:
                            delta = {key: value - baseline[key] for key, value in live_counts.items() if key in baseline}
                            if delta and all(value >= 0 for value in delta.values()):
                                delta = bounded_subsets(delta)
                                if delta and any(delta.values()):
                                    call["attribution"] = attributed_call(
                                        "live_delta", delta, call, prior[0]["reference"], end_stamp=obs_at
                                    )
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


def attributed_call(basis, counts, call, baseline=None, end_stamp=None):
    start = time_value(call["started_at"])
    finish = time_value(end_stamp or call.get("finished_at") or call.get("observed_at"))
    elapsed = round((finish - start).total_seconds() * 1000) if finish else 0
    return {
        "basis": basis,
        "tokens": counts,
        "elapsed_ms": elapsed if elapsed > 0 else None,
        "baseline_reference": baseline,
    }


def read_flowline_prices(path):
    if path is None:
        return None
    try:
        if not path.is_file():
            return None
        with path.open("rb") as handle:
            metadata = os.fstat(handle.fileno())
            if not stat.S_ISREG(metadata.st_mode) or metadata.st_size > MAX_PRICE_BYTES:
                return None
            content = handle.read(MAX_PRICE_BYTES + 1)
        if len(content) > MAX_PRICE_BYTES:
            return None
        document = plistlib.loads(content)
    except (OSError, ValueError, OverflowError, RecursionError, plistlib.InvalidFileException, ExpatError):
        return None
    if not isinstance(document, dict):
        return None
    table = document.get("rates")
    if not isinstance(table, dict):
        return None
    rates = {
        model: [float(rate) for rate in row] for model, row in table.items()
        if match(model, MODEL) and len(model) <= 64 and isinstance(row, list) and len(row) == 3
        and all(type(rate) in (int, float) and 0 <= rate <= sys.float_info.max for rate in row)
    }
    updated = document.get("updated")
    catalog_time = round(updated * 1000) if type(updated) in (int, float) and 0 <= updated <= 8_640_000_000_000 else None
    return rates, catalog_time


def project_estimates(calls, price_table):
    rates, catalog_time = price_table
    used = {}
    for call in calls:
        model = call["verified_model"]
        row = rates.get(model)
        tokens = call.get("attribution", {}).get("tokens", {})
        input_tokens = tokens.get("input_tokens")
        output_tokens = tokens.get("output_tokens")
        cached_tokens = tokens.get("cached_input_tokens")
        if row is None or None in (input_tokens, output_tokens, cached_tokens) or cached_tokens > input_tokens:
            continue
        input_rate, output_rate, cached_rate = row
        estimate = (input_tokens - cached_tokens) * input_rate + output_tokens * output_rate + cached_tokens * cached_rate
        if math.isfinite(estimate):
            call["estimated_usd"] = estimate
            used[model] = row
    return {"source": "flowline_local_plist", "catalog_updated_ms": catalog_time, "rates": used}


def project(snapshot, workflow, live_sessions=None):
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

    groups, active_group_id = project_groups(raw.get("groups"), raw.get("active_group_id"), peers)
    group_ids = {group["id"] for group in groups} if groups is not None else None

    tasks = [task_summary(task, group_ids=group_ids, groups=groups) for task in map(object_fields, raw["tasks"])]
    budget = ASSIGNMENT_BUDGET
    for task in sorted(tasks, key=lambda task: task["created_at"] or "", reverse=True):
        if "assignment" in task:
            size = len(json_bytes(task["assignment"]))
            if size > budget:
                del task["assignment"]
            else:
                budget -= size
    task_owners = {task["id"]: task["owner"] for task in tasks}
    if len(task_owners) != len(tasks) or any(not task["id"] or task["owner"] not in peers for task in tasks):
        raise InvalidSnapshot("invalid task list")
    task_groups = {task["id"]: task["group_id"] for task in tasks if "group_id" in task}
    declared = {}
    for item in map(object_fields, raw["tasks"]):
        task_id = item.get("id")
        meta = object_fields(item.get("metadata"))
        for path in entries(meta.get("runs")):
            reference = path + r"\invocation.json" if isinstance(path, str) else ""
            parsed = re.fullmatch(RECEIPT, reference)
            if parsed and parsed.groups() == (task_owners.get(task_id), task_id):
                declared[reference] = task_owners[task_id]
    invocations = invocation_attribution(
        raw["invocations"], task_owners, declared, live_sessions=live_sessions,
        task_groups=task_groups, group_ids=group_ids, groups=groups,
    )
    result = {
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
    if groups is not None:
        result["groups"] = groups
    if active_group_id is not None:
        result["active_group_id"] = active_group_id
    return result


def fetch_snapshot(port=47820, path="/runtime/snapshot", timeout=4, headers=None, *, max_response=MAX_RESPONSE):
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=timeout)
    try:
        req_headers = {"Accept": "application/json"}
        if headers:
            req_headers.update(headers)
        connection.request("GET", path, headers=req_headers)
        response = connection.getresponse()
        if response.status != 200:
            raise InvalidSnapshot("source_http")
        content = response.read(max_response + 1)
        if len(content) > max_response:
            raise InvalidSnapshot("source_too_large")
        return json.loads(content.decode("utf-8"))
    finally:
        connection.close()


def observe(load_snapshot, previous, schema=SCHEMA, stale_seconds=STALE_SECONDS):
    try:
        snapshot = load_snapshot()
    except OSError:
        status, error, snapshot = "unavailable", "source_unreachable", previous
    except InvalidSnapshot as exc:
        error = str(exc) if str(exc) in {"source_http", "source_too_large"} else "source_invalid"
        status, snapshot = "failed", previous
    except (ValueError, http.client.HTTPException, RecursionError):
        status, error, snapshot = "failed", "source_invalid", previous
    else:
        status, error = "live", None
        observed = datetime.fromisoformat(snapshot["at"].replace("Z", "+00:00"))
        age = (datetime.now(timezone.utc) - observed).total_seconds()
        if age > stale_seconds:
            status, error = "stale", "source_stale"
        elif age < -STALE_SECONDS:
            status, error = "stale", "source_clock"
    return {"schema": schema, "status": status, "error": error, "checked_at": utc_now(), "snapshot": snapshot}


def collect(workflow, previous=None, flowline_prices=None, codex_quota_file=None):
    def _load():
        raw = fetch_snapshot()
        host = object_fields(raw.get("machine")).get("id") if isinstance(raw, dict) else None
        live_sessions = read_cached_sessions(codex_quota_file, host) if host else {}
        return project(raw, workflow, live_sessions=live_sessions)

    state = observe(_load, previous)
    snapshot = state["snapshot"]
    if snapshot is not None:
        price_table = read_flowline_prices(flowline_prices)
        if price_table is not None or "pricing" in snapshot:
            snapshot = {key: value for key, value in snapshot.items() if key != "pricing"}
            calls = [{key: value for key, value in call.items() if key != "estimated_usd"} for call in snapshot["invocations"]]
            snapshot["invocations"] = calls
            if price_table is not None:
                snapshot["pricing"] = project_estimates(calls, price_table)
        quota = read_cached_quota(codex_quota_file, snapshot["machine"]["name"])
        if quota is not None or "codex_weekly" in snapshot:
            snapshot = {key: value for key, value in snapshot.items() if key != "codex_weekly"}
            if quota is not None:
                snapshot["codex_weekly"] = quota
    return {**state, "snapshot": snapshot}


def json_bytes(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8")


def publish(path, state):
    encoded = json_bytes(state) + b"\n"
    if len(encoded) > MAX_STATE:
        state = {**state, "status": "failed", "error": "state_too_large", "snapshot": None}
        encoded = json_bytes(state) + b"\n"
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


def run_collector(parser, args, observe_state):
    last_snapshot = None
    try:
        while True:
            state = publish(args.state, observe_state(last_snapshot))
            last_snapshot = state["snapshot"]
            if args.once:
                return 0 if state["status"] == "live" else 1
            time.sleep(POLL_SECONDS)
    except KeyboardInterrupt:
        return 0
    except OSError:
        parser.exit(1, "Could not publish the runtime state file.\n")


def collector_parser(description):
    parser = argparse.ArgumentParser(description=description)
    parser.add_argument("--state", required=True, type=Path, help="local JSON file shared with the dashboard")
    parser.add_argument("--once", action="store_true", help="publish one observation and exit")
    return parser


def main():
    parser = collector_parser(__doc__)
    parser.add_argument("--flowline-prices", type=Path, metavar="FILE", help="read-only local Flowline price plist")
    parser.add_argument("--codex-quota", type=Path, default=DEFAULT_QUOTA_FILE, metavar="FILE", help="optional Codex weekly quota cache JSON")
    args = parser.parse_args()
    workflow = json.loads(WORKFLOW.read_text(encoding="utf-8"))
    return run_collector(parser, args, lambda previous: collect(workflow, previous, args.flowline_prices, args.codex_quota))


if __name__ == "__main__":
    raise SystemExit(main())
