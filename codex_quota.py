#!/usr/bin/env python3
"""Read-only Codex weekly rate-limit quota collector and cache reader."""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import hashlib
import json
import math
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time

DEFAULT_QUOTA_FILE = Path.home() / "Library" / "Caches" / "local.zy.agent-dashboard" / "codex-weekly-quota.json"
PLAN_RE = re.compile(r"^[A-Za-z0-9._-]{1,24}$")
SESSION_KEY_RE = re.compile(r"^[0-9a-f]{16,64}$")
MODEL_RE = re.compile(r"^[a-z][a-z0-9._-]{1,63}$")
EFFORTS = {"none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"}
USAGE_KEYS = (
    "input_tokens", "cached_input_tokens", "cache_write_input_tokens",
    "output_tokens", "reasoning_output_tokens",
)
MAX_QUOTA_BYTES = 512 * 1024
DEFAULT_INTERVAL_SECONDS = 15

REMOTE_PROBE = r'''
import hashlib, json, os, pathlib, re

UUID_RE = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
USAGE_KEYS = (
    "input_tokens", "cached_input_tokens", "cache_write_input_tokens",
    "output_tokens", "reasoning_output_tokens",
)

def scan_rollout(path):
    try:
        size = path.stat().st_size
    except OSError:
        return None
    if size <= 0:
        return None
    m = UUID_RE.search(path.name)
    tid = m.group(0) if m else None
    model = effort = None
    read_only = False
    observed_at = None
    usage = None
    rate_limits = None
    rl_ts = None
    try:
        with path.open("rb") as fh:
            scanned = 0
            while scanned < 2 * 1024 * 1024:
                raw = fh.readline()
                if not raw:
                    break
                scanned += len(raw)
                if b"session_meta" not in raw and b"turn_context" not in raw:
                    continue
                try:
                    ev = json.loads(raw.decode("utf-8", errors="ignore"))
                except ValueError:
                    continue
                p = ev.get("payload") if isinstance(ev.get("payload"), dict) else {}
                if ev.get("type") == "session_meta" and isinstance(p.get("id"), str) and UUID_RE.fullmatch(p["id"]):
                    tid = p["id"]
                if ev.get("type") == "turn_context":
                    model = p.get("model") or model
                    effort = p.get("effort") or p.get("model_reasoning_effort") or effort
                    sb = p.get("sandbox_policy")
                    read_only = sb == "read-only" or (isinstance(sb, dict) and sb.get("type") == "read-only")
                    if tid and model:
                        break
            for window in (262144, 2097152, size):
                fh.seek(max(0, size - window))
                chunk = fh.read().decode("utf-8", errors="ignore").splitlines()
                if window < size and chunk:
                    chunk = chunk[1:]
                for ln in reversed(chunk):
                    if "token_count" not in ln and "rate_limits" not in ln:
                        continue
                    try:
                        ev = json.loads(ln)
                    except ValueError:
                        continue
                    p = ev.get("payload") if isinstance(ev.get("payload"), dict) else {}
                    if rate_limits is None:
                        rl = p.get("rate_limits") if isinstance(p.get("rate_limits"), dict) else ev.get("rate_limits")
                        if isinstance(rl, dict) and (isinstance(rl.get("primary"), dict) or isinstance(rl.get("secondary"), dict)):
                            rate_limits = rl
                            rl_ts = ev.get("timestamp")
                    if usage is None and ev.get("type") == "event_msg" and p.get("type") == "token_count":
                        info = p.get("info") if isinstance(p.get("info"), dict) else {}
                        tot = info.get("total_token_usage") if isinstance(info.get("total_token_usage"), dict) else {}
                        clean = {k: tot[k] for k in USAGE_KEYS if type(tot.get(k)) is int and 0 <= tot[k] < 2**53}
                        if clean and any(clean.values()):
                            usage = clean
                            observed_at = ev.get("timestamp")
                    if usage is not None and rate_limits is not None:
                        break
                if usage is not None and rate_limits is not None:
                    break
    except OSError:
        return None
    skey = hashlib.sha256(tid.encode("utf-8")).hexdigest()[:24] if tid else None
    return {
        "session_key": skey,
        "observed_at": observed_at,
        "model": model,
        "effort": effort,
        "read_only": read_only,
        "usage": usage,
        "rate_limits": rate_limits,
        "rate_limits_ts": rl_ts,
    }

codex_dir = pathlib.Path(os.environ.get("CODEX_HOME", str(pathlib.Path.home() / ".codex")))
sessions_dir = codex_dir / "sessions"
files = sorted(
    [p for p in sessions_dir.rglob("*.jsonl") if p.is_file()],
    key=lambda p: p.stat().st_mtime,
    reverse=True,
)[:24] if sessions_dir.is_dir() else []

best_rl = None
best_rl_ts = None
sessions = {}
for f in files:
    row = scan_rollout(f)
    if not row:
        continue
    if best_rl is None and row["rate_limits"] is not None:
        best_rl = row["rate_limits"]
        best_rl_ts = row["rate_limits_ts"]
    sk = row["session_key"]
    if sk and sk not in sessions and row["observed_at"] and row["usage"]:
        sessions[sk] = {
            "observed_at": row["observed_at"],
            "model": row["model"],
            "effort": row["effort"],
            "read_only": row["read_only"],
            "usage": row["usage"],
        }

out = {"sessions": sessions}
if best_rl is not None:
    out["timestamp"] = best_rl_ts
    out["rate_limits"] = best_rl
print(json.dumps(out, ensure_ascii=True))
'''


ACCOUNT_QUOTA_PROBE = r'''
import datetime, queue, subprocess, threading, time

def current_account_limits(executable):
    process = subprocess.Popen([executable, 'app-server', '--stdio'], stdin=subprocess.PIPE,
                               stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                               text=True, encoding='utf-8')
    messages = queue.Queue()
    def read():
        for line in process.stdout:
            try: messages.put(json.loads(line))
            except ValueError: pass
    threading.Thread(target=read, daemon=True).start()
    def request(request_id, method, params):
        process.stdin.write(json.dumps({'id': request_id, 'method': method, 'params': params})+'\n')
        process.stdin.flush()
        deadline = time.monotonic()+15
        while time.monotonic() < deadline:
            response = messages.get(timeout=max(.01, deadline-time.monotonic()))
            if response.get('id') == request_id:
                if 'error' in response: raise ValueError('account quota request failed')
                return response['result']
        raise TimeoutError(method)
    try:
        request(1, 'initialize', {'clientInfo': {'name': 'agent-dashboard-quota', 'version': '0.1.0'}})
        process.stdin.write(json.dumps({'method': 'initialized'})+'\n')
        process.stdin.flush()
        result = request(2, 'account/rateLimits/read', {})
        limits = (result.get('rateLimitsByLimitId') or {}).get('codex') or result.get('rateLimits')
        return limits, datetime.datetime.now(datetime.timezone.utc).isoformat()
    finally:
        process.terminate()
        try: process.wait(timeout=5)
        except subprocess.TimeoutExpired: process.kill(); process.wait()

out.pop('rate_limits', None)
out.pop('timestamp', None)
try:
    limits, observed = current_account_limits(ACCOUNT_CODEX)
    if limits:
        out['rate_limits'] = limits
        out['timestamp'] = observed
except (OSError, ValueError, TimeoutError, queue.Empty):
    pass  # No fallback to another account's rollout quota.
print(json.dumps(out, ensure_ascii=True))
'''


def session_key_of(value) -> str | None:
    if not isinstance(value, str) or not value:
        return None
    return hashlib.sha256(value.encode("utf-8")).hexdigest()[:24]


def _iso_utc(value) -> str | None:
    if isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) and value > 0:
        try:
            return datetime.fromtimestamp(float(value), tz=timezone.utc).isoformat().replace("+00:00", "Z")
        except (OSError, OverflowError, ValueError):
            return None
    if isinstance(value, str) and value.strip():
        text = value.strip()
        try:
            parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
            if parsed.tzinfo is None:
                return None
            return parsed.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")
        except ValueError:
            return None
    return None


def _finite_percent(value) -> float | None:
    if isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value):
        if 0.0 <= float(value) <= 100.0:
            return round(float(value), 1)
    return None


def _window_minutes(value) -> int | None:
    if isinstance(value, int) and not isinstance(value, bool) and 1 <= value <= 525_600:
        return value
    return None


def extract_weekly_quota(rate_limits, observed_at=None) -> dict | None:
    if not isinstance(rate_limits, dict):
        return None
    candidates = []
    for slot in ("secondary", "primary"):
        entry = rate_limits.get(slot)
        if not isinstance(entry, dict):
            continue
        used = _finite_percent(entry.get("used_percent", entry.get("usedPercent")))
        mins = _window_minutes(entry.get("window_minutes", entry.get("windowDurationMins")))
        if used is not None and mins is not None:
            candidates.append((mins, used, entry))
    if not candidates:
        return None
    weekly = [c for c in candidates if c[0] >= 10_080]
    chosen = weekly[0] if weekly else max(candidates, key=lambda item: item[0])
    mins, used, entry = chosen
    if mins < 1440:
        return None
    out = {
        "used_percent": used,
        "remaining_percent": round(max(0.0, min(100.0, 100.0 - used)), 1),
        "window_minutes": mins,
    }
    resets = _iso_utc(entry.get("resets_at", entry.get("resetsAt")))
    if resets:
        out["resets_at"] = resets
    obs = _iso_utc(observed_at)
    if obs:
        out["observed_at"] = obs
    plan = rate_limits.get("plan_type", rate_limits.get("planType"))
    if isinstance(plan, str) and PLAN_RE.fullmatch(plan.strip()):
        out["plan_type"] = plan.strip()
    return out


def sanitize_quota(entry) -> dict | None:
    if not isinstance(entry, dict):
        return None
    used = _finite_percent(entry.get("used_percent"))
    rem = _finite_percent(entry.get("remaining_percent"))
    mins = _window_minutes(entry.get("window_minutes"))
    if used is None or rem is None or mins is None:
        return None
    out = {
        "used_percent": used,
        "remaining_percent": rem,
        "window_minutes": mins,
    }
    resets = _iso_utc(entry.get("resets_at"))
    if resets:
        out["resets_at"] = resets
    obs = _iso_utc(entry.get("observed_at"))
    if obs:
        out["observed_at"] = obs
    plan = entry.get("plan_type")
    if isinstance(plan, str) and PLAN_RE.fullmatch(plan.strip()):
        out["plan_type"] = plan.strip()
    return out


def sanitize_session(entry) -> dict | None:
    if not isinstance(entry, dict):
        return None
    observed = _iso_utc(entry.get("observed_at"))
    raw_usage = entry.get("usage")
    if not observed or not isinstance(raw_usage, dict):
        return None
    usage = {k: raw_usage[k] for k in USAGE_KEYS if type(raw_usage.get(k)) is int and 0 <= raw_usage[k] < 2**53}
    if not usage or not any(usage.values()):
        return None
    out = {"observed_at": observed, "usage": usage}
    model = entry.get("model")
    if isinstance(model, str) and MODEL_RE.fullmatch(model.strip()):
        out["model"] = model.strip()
    effort = entry.get("effort")
    if isinstance(effort, str) and effort in EFFORTS:
        out["effort"] = effort
    if entry.get("read_only") is True:
        out["read_only"] = True
    return out


def sanitize_sessions(raw_sessions) -> dict[str, dict]:
    if not isinstance(raw_sessions, dict):
        return {}
    clean = {}
    for skey, entry in raw_sessions.items():
        if isinstance(skey, str) and SESSION_KEY_RE.fullmatch(skey):
            row = sanitize_session(entry)
            if row:
                clean[skey] = row
    return clean


def read_cached_quota(path: Path | None, host_key: str) -> dict | None:
    if not path or not host_key:
        return None
    try:
        if not path.is_file() or path.stat().st_size > MAX_QUOTA_BYTES:
            return None
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    hosts = data.get("hosts") if isinstance(data, dict) else None
    if not isinstance(hosts, dict):
        return None
    for key in (host_key, host_key.lower(), host_key.upper()):
        if key in hosts:
            return sanitize_quota(hosts[key])
    return None


def read_cached_sessions(path: Path | None, host_key: str) -> dict[str, dict]:
    if not path or not host_key:
        return {}
    try:
        if not path.is_file() or path.stat().st_size > MAX_QUOTA_BYTES:
            return {}
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    sessions_by_host = data.get("sessions") if isinstance(data, dict) else None
    if not isinstance(sessions_by_host, dict):
        return {}
    for key in (host_key, host_key.lower(), host_key.upper()):
        if key in sessions_by_host:
            return sanitize_sessions(sessions_by_host[key])
    return {}


def probe_ssh_target(target: dict, timeout: int = 20) -> tuple[str, dict | None, dict[str, dict]]:
    host = str(target["host"])
    ssh_args = [str(a) for a in target["ssh_args"]]
    remote_cmd = str(target["remote_cmd"])
    probe = REMOTE_PROBE
    if target.get("quota_source") == "account_api":
        executable = str(target["codex_executable"])
        probe = "ACCOUNT_CODEX = " + repr(executable) + "\n" + REMOTE_PROBE.replace(
            'print(json.dumps(out, ensure_ascii=True))', ACCOUNT_QUOTA_PROBE)
        timeout = max(timeout, 45)
    try:
        proc = subprocess.run(
            ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", *ssh_args, remote_cmd],
            input=probe,
            capture_output=True,
            text=True,
            timeout=timeout,
        )
        if proc.returncode != 0 or not proc.stdout.strip():
            return host, None, {}
        raw = json.loads(proc.stdout.strip())
        if not isinstance(raw, dict):
            return host, None, {}
        quota = extract_weekly_quota(raw.get("rate_limits"), raw.get("timestamp"))
        sessions = sanitize_sessions(raw.get("sessions"))
        return host, quota, sessions
    except (OSError, ValueError, subprocess.SubprocessError):
        return host, None, {}


def publish_quota_cache(path: Path, hosts: dict[str, dict], sessions: dict[str, dict[str, dict]] | None = None) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "updated_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "hosts": hosts,
    }
    if sessions:
        payload["sessions"] = sessions
    encoded = (json.dumps(payload, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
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


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--targets", required=True, type=Path, help="local JSON list of SSH host targets")
    parser.add_argument("--out", type=Path, default=DEFAULT_QUOTA_FILE, help="output quota cache JSON file")
    parser.add_argument("--interval", type=int, default=DEFAULT_INTERVAL_SECONDS, help="poll interval seconds")
    parser.add_argument("--once", action="store_true", help="collect once and exit")
    args = parser.parse_args()

    hosts_cache: dict[str, dict] = {}
    sessions_cache: dict[str, dict[str, dict]] = {}
    if args.out.is_file():
        try:
            doc = json.loads(args.out.read_text(encoding="utf-8"))
            prior = doc.get("hosts")
            if isinstance(prior, dict):
                for k, v in prior.items():
                    clean = sanitize_quota(v)
                    if clean:
                        hosts_cache[k] = clean
            prior_sessions = doc.get("sessions")
            if isinstance(prior_sessions, dict):
                for k, v in prior_sessions.items():
                    clean_s = sanitize_sessions(v)
                    if clean_s:
                        sessions_cache[k] = clean_s
        except (OSError, ValueError):
            pass

    while True:
        targets = json.loads(args.targets.read_text(encoding="utf-8"))
        with ThreadPoolExecutor(max_workers=max(1, min(6, len(targets)))) as ex:
            for host, quota, sessions in ex.map(probe_ssh_target, targets):
                if quota:
                    hosts_cache[host] = quota
                elif any(str(t["host"]) == host and t.get("quota_source") == "account_api" for t in targets):
                    hosts_cache.pop(host, None)
                if sessions:
                    sessions_cache[host] = sessions
        publish_quota_cache(args.out, hosts_cache, sessions_cache)
        if args.once:
            return 0 if (hosts_cache or sessions_cache) else 1
        time.sleep(max(10, args.interval))


if __name__ == "__main__":
    raise SystemExit(main())
