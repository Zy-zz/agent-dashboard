#!/usr/bin/env python3
"""Read-only Codex weekly rate-limit quota collector and cache reader."""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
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
MAX_QUOTA_BYTES = 128 * 1024
DEFAULT_INTERVAL_SECONDS = 60

REMOTE_PROBE = r'''
import json, os, pathlib

codex_dir = pathlib.Path(os.environ.get("CODEX_HOME", str(pathlib.Path.home() / ".codex")))
sessions_dir = codex_dir / "sessions"
files = sorted(
    [p for p in sessions_dir.rglob("*.jsonl") if p.is_file()],
    key=lambda p: p.stat().st_mtime,
    reverse=True,
)[:12] if sessions_dir.is_dir() else []

found = None
for f in files:
    try:
        lines = f.read_text(encoding="utf-8", errors="ignore").splitlines()
    except OSError:
        continue
    for line in reversed(lines):
        if "rate_limits" not in line:
            continue
        try:
            ev = json.loads(line)
        except ValueError:
            continue
        payload = ev.get("payload") if isinstance(ev.get("payload"), dict) else {}
        rl = payload.get("rate_limits") if isinstance(payload.get("rate_limits"), dict) else ev.get("rate_limits")
        if isinstance(rl, dict) and (isinstance(rl.get("primary"), dict) or isinstance(rl.get("secondary"), dict)):
            found = {"timestamp": ev.get("timestamp"), "rate_limits": rl}
            break
    if found:
        break

print(json.dumps(found or {}, ensure_ascii=True))
'''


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
        used = _finite_percent(entry.get("used_percent"))
        mins = _window_minutes(entry.get("window_minutes"))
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
    resets = _iso_utc(entry.get("resets_at"))
    if resets:
        out["resets_at"] = resets
    obs = _iso_utc(observed_at)
    if obs:
        out["observed_at"] = obs
    plan = rate_limits.get("plan_type")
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


def probe_ssh_target(target: dict, timeout: int = 20) -> tuple[str, dict | None]:
    host = str(target["host"])
    ssh_args = [str(a) for a in target["ssh_args"]]
    remote_cmd = str(target["remote_cmd"])
    try:
        proc = subprocess.run(
            ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", *ssh_args, remote_cmd],
            input=REMOTE_PROBE,
            capture_output=True,
            text=True,
            timeout=timeout,
        )
        if proc.returncode != 0 or not proc.stdout.strip():
            return host, None
        raw = json.loads(proc.stdout.strip())
        if not isinstance(raw, dict):
            return host, None
        return host, extract_weekly_quota(raw.get("rate_limits"), raw.get("timestamp"))
    except (OSError, ValueError, subprocess.SubprocessError):
        return host, None


def publish_quota_cache(path: Path, hosts: dict[str, dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "updated_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "hosts": hosts,
    }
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
    if args.out.is_file():
        try:
            prior = json.loads(args.out.read_text(encoding="utf-8")).get("hosts")
            if isinstance(prior, dict):
                for k, v in prior.items():
                    clean = sanitize_quota(v)
                    if clean:
                        hosts_cache[k] = clean
        except (OSError, ValueError):
            pass

    while True:
        targets = json.loads(args.targets.read_text(encoding="utf-8"))
        with ThreadPoolExecutor(max_workers=max(1, min(6, len(targets)))) as ex:
            for host, quota in ex.map(probe_ssh_target, targets):
                if quota:
                    hosts_cache[host] = quota
        publish_quota_cache(args.out, hosts_cache)
        if args.once:
            return 0 if hosts_cache else 1
        time.sleep(max(15, args.interval))


if __name__ == "__main__":
    raise SystemExit(main())
