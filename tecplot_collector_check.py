"""Check Tecplot identity, gate authority and source isolation on WIN-22."""
from copy import deepcopy
from datetime import datetime, timedelta
import json
from pathlib import Path
import tempfile
from types import SimpleNamespace
from unittest.mock import patch

import tecplot_collector

from tecplot_collector import MACHINE, NAME, RUN, SCHEMA, project
from envi_collector import project as project_envi
from runtime_collector import InvalidSnapshot, observe, utc_now

at = utc_now()
task_id = "11111111-1111-4111-8111-111111111111"
review_id = "22222222-2222-4222-8222-222222222222"
unknown = {"decision": "unknown", "at": None, "evidence": []}
source = {
    "at": at, "source_id": f"{MACHINE}:{RUN}", "run_id": RUN, "protocol": "0.3.0",
    "machine": {"id": MACHINE, "name": NAME, "os": "Windows"},
    "agents": [{"id": "governor", "role": "coordination"},
               {"id": "worker-01", "role": "discovery"}],
    "workflow": [{"id": f"M{i}", "name": f"M{i}", "phase": "Tecplot", "criterion": "独立验收",
                  "authorized": i < 2, "depends": [f"M{i-1}"] if i else []} for i in range(5)],
    "gates": {f"M{i}": deepcopy(unknown) for i in range(5)},
    "tasks": [{"id": task_id, "owner": "worker-01", "stage": "M0", "state": "working",
               "artifact_ids": [], "assignment": {"text": "not public"}}],
    "invocations": [],
}
snapshot = project(source)
assert snapshot["run_id"] == RUN
assert [stage["authorized"] for stage in snapshot["workflow"]] == [True, True, False, False, False]
assert "not public" not in str(snapshot)
assert snapshot["invocations"] == []
assert observe(lambda: project(source), None, SCHEMA)["status"] == "live"

for wrong in [
    {**source, "run_id": "envi-personal"},
    {**source, "source_id": f"{MACHINE}:envi-personal"},
    {**source, "machine": {**source["machine"], "name": "OTHER"}},
]:
    try:
        project(wrong)
    except InvalidSnapshot:
        pass
    else:
        raise AssertionError("wrong project/machine identity was accepted")
try:
    project_envi(source)
except InvalidSnapshot:
    pass
else:
    raise AssertionError("ENVI collector accepted Tecplot data")

invalid = deepcopy(source)
invalid["gates"]["M1"] = {"decision": "passed", "at": at, "evidence": ["docs/review.json"]}
assert observe(lambda: project(invalid), snapshot, SCHEMA)["error"] == "source_invalid"
assert observe(lambda: project(invalid), snapshot, SCHEMA)["snapshot"] == snapshot

finished = deepcopy(source)
for stage in ["M0", "M1"]:
    finished["gates"][stage] = {"decision": "passed", "at": at, "review_task_id": review_id, "evidence": ["docs/review.json"]}
receipt = {"status": "stopped", "source_id": source["source_id"], "stage": "M1",
           "stopped_at": at, "gate": deepcopy(finished["gates"]["M1"])}
reply = {"receipts": [receipt], "snapshot": finished}
tecplot_collector._completed = None
with patch.object(tecplot_collector.subprocess, "run", return_value=SimpleNamespace(returncode=0, stdout=json.dumps(reply))) as ssh:
    completed = tecplot_collector.completed_source()
    assert completed == (finished, at)
    assert tecplot_collector.completed_source() == completed
    assert ssh.call_count == 1
    assert project(completed[0])["gates"]["M1"]["decision"] == "passed"
tecplot_collector._completed = None
reply["snapshot"] = {**finished, "source_id": f"{MACHINE}:envi-personal"}
with patch.object(tecplot_collector.subprocess, "run", return_value=SimpleNamespace(returncode=0, stdout=json.dumps(reply))):
    assert tecplot_collector.completed_source() is None
tecplot_collector._completed = None
finished_m5 = deepcopy(finished)
finished_m5["workflow"].append({"id": "M5", "name": "M5", "phase": "Tecplot", "criterion": "最终独立验收",
                                "authorized": True, "depends": ["M4"]})
for stage in finished_m5["workflow"]:
    stage["authorized"] = True
    finished_m5["gates"][stage["id"]] = {"decision": "passed", "at": at, "review_task_id": task_id,
                                           "evidence": ["docs/review-m5.json"]}
# Keep the original accepted M1 identity while the new final gate has another review.
finished_m5["gates"]["M1"] = deepcopy(finished["gates"]["M1"])
m5_receipt = {"status": "stopped", "source_id": source["source_id"], "stage": "M5",
              "stopped_at": at, "gate": deepcopy(finished_m5["gates"]["M5"])}
m5_reply = {"receipts": [{**receipt, "stopped_at": "2026-01-01T00:00:00Z"}, m5_receipt], "snapshot": finished_m5}
with patch.object(tecplot_collector.subprocess, "run", return_value=SimpleNamespace(returncode=0, stdout=json.dumps(m5_reply))):
    assert tecplot_collector.completed_source() == (finished_m5, at)
    assert project(finished_m5)["gates"]["M5"]["decision"] == "passed"
for wrong_gate in [
    {**m5_receipt, "gate": finished["gates"]["M1"]},
    {**m5_receipt, "stage": "M1"},
    {**m5_receipt, "status": "stopping"},
    {**m5_receipt, "source_id": f"{MACHINE}:envi-personal"},
]:
    tecplot_collector._completed = None
    invalid_reply = {"receipts": [wrong_gate], "snapshot": finished_m5}
    with patch.object(tecplot_collector.subprocess, "run", return_value=SimpleNamespace(returncode=0, stdout=json.dumps(invalid_reply))):
        assert tecplot_collector.completed_source() is None
tecplot_collector._completed = None
with tempfile.TemporaryDirectory() as directory:
    state_file = Path(directory) / "state.json"
    with patch("sys.argv", ["tecplot_collector.py", "--state", str(state_file), "--once"]), \
            patch("envi_collector.fetch_snapshot", side_effect=OSError("stopped")):
        result = tecplot_collector.run_source(run=RUN, schema=SCHEMA, port=47950, machine_name=NAME,
                                             completed_source=lambda: (finished, at))
    historical = json.loads(state_file.read_text())
    assert result == 1  # --once returns success only for a live source.
    assert historical["error"] == "source_stopped" and historical["status"] == "stale"
    assert historical["snapshot"]["at"] == source["at"] and historical["checked_at"] == at
    newer = {**snapshot, "at": (datetime.fromisoformat(at.replace('Z', '+00:00')) + timedelta(minutes=1)).isoformat()}
    with patch("sys.argv", ["tecplot_collector.py", "--state", str(state_file), "--once"]), \
            patch("envi_collector.fetch_snapshot", side_effect=OSError("lost after relaunch")), \
            patch("envi_collector.run_collector", side_effect=lambda parser, args, observe_state: observe_state(newer)):
        interrupted = tecplot_collector.run_source(run=RUN, schema=SCHEMA, port=47950, machine_name=NAME,
                                                  completed_source=lambda: (finished, at))
    assert interrupted["status"] == "unavailable" and interrupted["error"] == "source_unreachable"
    assert interrupted["snapshot"] == newer, 'An old accepted M1 stop must not hide a newer campaign outage.'
print("PASS: Tecplot identity, stage authorization, M1/M5 shutdown proof and history isolation.")
