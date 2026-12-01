"""Publish the CRUCIBLE-WIN-22 Tecplot snapshot for the loopback dashboard."""

import base64
import json
import subprocess
from pathlib import Path

from envi_collector import main as run_source, project as project_source
from runtime_collector import time_value, utc_stamp

SCHEMA = "tecplot-dashboard-runtime-v1"
NAME = "CRUCIBLE-WIN-22"
MACHINE = "a2a:" + NAME.lower()
RUN = "tecplot-personal"
_completed = None


def project(raw, price_table=None, live_sessions=None):
    return project_source(raw, price_table, live_sessions, run=RUN, machine_name=NAME)


def completed_source():
    """Read the Windows watcher's verified shutdown once, then keep its history."""
    global _completed
    if _completed is not None:
        return _completed
    code = """import pathlib,json
r=pathlib.Path.home()/'a2a-stacks/tecplot-personal'
receipts=[]
for stage in ['M1','M5']:
 p=r/('stop-after-'+stage.lower()+'.json')
 if p.exists():
  d=json.loads(p.read_text('utf-8'))
  if isinstance(d,dict):receipts.append({**d,'stage':d.get('stage',stage)})
snapshot=r/'completed-dashboard.json'
if receipts and snapshot.exists():
 print(json.dumps({'receipts':receipts,'snapshot':json.loads(snapshot.read_text('utf-8'))}))
else:print('{}')
"""
    encoded = base64.b64encode(code.encode()).decode()
    command = 'python -c "import base64;exec(base64.b64decode(\'' + encoded + '\'))"'
    ssh_config = Path.home() / "ALE/outputs/tecplot-win22-migration-20261201/ssh-config"
    try:
        result = subprocess.run(["ssh", "-F", str(ssh_config), "-o", "BatchMode=yes", "-o", "ConnectTimeout=3",
                                 "tecplot-win22", command], capture_output=True, text=True, timeout=8)
        if result.returncode:
            return None
        data = json.loads(result.stdout)
        snapshot = data["snapshot"]
        project(snapshot)
        valid = []
        for receipt in data["receipts"]:
            if not isinstance(receipt, dict):
                continue
            stage = receipt.get("stage")
            gate = receipt.get("gate")
            if stage not in {"M1", "M5"} or not isinstance(gate, dict):
                continue
            saved_gate = snapshot.get("gates", {}).get(stage, {})
            stopped_at = utc_stamp(receipt.get("stopped_at"))
            review_id = gate.get("review_task_id")
            if (receipt.get("status") == "stopped" and receipt.get("source_id") == f"{MACHINE}:{RUN}"
                    and gate.get("decision") == "passed" and isinstance(review_id, str) and review_id
                    and saved_gate.get("decision") == "passed" and saved_gate.get("review_task_id") == review_id
                    and stopped_at):
                valid.append(stopped_at)
        if not valid:
            return None
        _completed = (snapshot, max(valid, key=time_value))
        return _completed
    except (OSError, ValueError, KeyError, subprocess.SubprocessError):
        return None


if __name__ == "__main__":
    raise SystemExit(run_source(run=RUN, schema=SCHEMA, port=47950, description=__doc__, completed_source=completed_source, machine_name=NAME))
