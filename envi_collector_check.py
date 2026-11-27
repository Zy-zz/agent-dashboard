"""Verify ENVI source projection, evidence, and honest observation status."""

from copy import deepcopy

from envi_collector import MACHINE, NAME, RUN, SCHEMA, project
from runtime_collector import InvalidSnapshot, observe, utc_now

at = utc_now()
task_id = "11111111-1111-4111-8111-111111111111"
workflow = [{"id": stage, "name": stage, "phase": "ENVI", "criterion": "独立验收",
             "authorized": True, "depends": ["M0"] if stage == "M1" else []} for stage in ("M0", "M1")]
source = {
    "at": at, "source_id": f"{MACHINE}:{RUN}", "machine": {"id": MACHINE, "name": NAME, "os": "Windows"},
    "run_id": RUN, "protocol": "0.3.0", "workflow": workflow,
    "agents": [{"id": "governor", "role": "coordination", "model": "gpt-6.1-sol", "effort": "xhigh"},
               {"id": "worker-01", "role": "discovery", "model": "gpt-6.2-sol", "effort": "xhigh"}],
    "tasks": [{"id": task_id, "owner": "worker-01", "stage": "M0", "state": "working", "title": "原版取证",
               "assignment": {"text": "not public"}, "artifact_ids": []}],
    "gates": {"M0": {"decision": "unknown", "evidence": ["/private/path", "docs/../invalid.json"]},
              "M1": {"decision": "unknown"}},
    "invocations": [{"peer": "worker-01", "task_id": task_id, "started_at": at,
                     "requested_model": "gpt-6.2-sol", "requested_effort": "xhigh",
                     "reference": f"runs/worker-01/{task_id}/1/invocation.json",
                     "usage": [{"input_tokens": 15, "output_tokens": 2, "private_field": "not public"}],
                     "estimated_usd": 1}],
    "raw_log": "not public",
}
snapshot = project(source)
assert snapshot["agents"][0]["model"] == "gpt-6.1-sol"
assert snapshot["gates"]["M0"]["evidence"] == []
assert "assignment" not in snapshot["tasks"][0]
assert "not public" not in str(snapshot)
call = snapshot["invocations"][0]
assert call["usage"] == [{"input_tokens": 15, "output_tokens": 2}]
assert call["verified_model"] is None and call["verified_effort"] is None
assert "estimated_usd" not in call and "attribution" not in call
assert observe(lambda: project(source), None, SCHEMA)["status"] == "live"
assert observe(lambda: project({**source, "at": "2000-01-01T00:00:00Z"}), snapshot, SCHEMA)["error"] == "source_stale"

review = {"decision": "passed", "at": at, "evidence": ["docs/evidence/M0/review.json"]}
with_review = deepcopy(source)
with_review["invocations"][0].update(verified_model="gpt-6.2-sol", verified_effort="high")
with_review["gates"]["M0"] = review
approved = project(with_review)
assert approved["gates"]["M0"]["evidence"] == review["evidence"]
assert approved["invocations"][0]["verified_effort"] == "high"

# Finished monotonic invocations produce session_delta attribution and Flowline cost estimates.
priced_source = deepcopy(with_review)
priced_source["invocations"] = [
    {"peer": "worker-01", "task_id": task_id, "started_at": "2026-11-27T04:00:00Z", "finished_at": "2026-11-27T04:00:10Z",
     "requested_model": "gpt-6.2-sol", "requested_effort": "xhigh", "verified_model": "gpt-6.2-sol", "verified_effort": "xhigh",
     "reference": f"runs/worker-01/{task_id}/1/invocation.json",
     "usage": [{"input_tokens": 1000, "cached_input_tokens": 400, "output_tokens": 200}]},
    {"peer": "worker-01", "task_id": task_id, "started_at": "2026-11-27T04:00:20Z", "finished_at": "2026-11-27T04:00:30Z",
     "requested_model": "gpt-6.2-sol", "requested_effort": "xhigh", "verified_model": "gpt-6.2-sol", "verified_effort": "xhigh",
     "reference": f"runs/worker-01/{task_id}/2/invocation.json",
     "usage": [{"input_tokens": 1800, "cached_input_tokens": 900, "output_tokens": 500}]},
]
priced_snap = project(priced_source, ({"gpt-6.2-sol": [0.002, 0.01, 0.0005]}, 1))
assert priced_snap["invocations"][0]["attribution"]["basis"] == "new_session"
assert priced_snap["invocations"][0]["attribution"]["elapsed_ms"] == 10000
assert priced_snap["invocations"][1]["attribution"]["basis"] == "session_delta"
assert priced_snap["invocations"][1]["attribution"]["tokens"] == {"input_tokens": 800, "cached_input_tokens": 500, "output_tokens": 300}
assert abs(priced_snap["invocations"][1]["estimated_usd"] - (300 * 0.002 + 300 * 0.01 + 500 * 0.0005)) < 1e-9
assert priced_snap["pricing"]["source"] == "flowline_local_plist"

for patch in ({"run_id": "other"}, {"gates": {**source["gates"], "M1": review}},
              {"gates": {**source["gates"], "M0": {**review, "evidence": []}}}):
    try:
        project({**source, **patch})
    except InvalidSnapshot:
        pass
    else:
        raise AssertionError("invalid ENVI source must be rejected")
    invalid = observe(lambda: project({**source, **patch}), snapshot, SCHEMA)
    assert invalid["status"] == "failed" and invalid["snapshot"] is snapshot

print("PASS: ENVI scoped projection, receipt evidence, dependency gating and last observation preservation.")
