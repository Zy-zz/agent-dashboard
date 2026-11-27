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

# M0 -> M1 -> M2 workflow with multi-group rotation and exact session-aware attribution.
gov_task_1 = "22222222-2222-4222-8222-222222222222"
gov_task_2 = "33333333-3333-4333-8333-333333333333"
w1_task_m2 = "44444444-4444-4444-8444-444444444444"
m2_workflow = [
    {"id": "M0", "name": "M0", "phase": "取证", "criterion": "独立验收", "authorized": True, "depends": []},
    {"id": "M1", "name": "M1", "phase": "实现", "criterion": "独立验收", "authorized": True, "depends": ["M0"]},
    {"id": "M2", "name": "M2", "phase": "扩展", "criterion": "独立验收", "authorized": True, "depends": ["M1"]},
]
m2_source = {
    **deepcopy(with_review),
    "workflow": m2_workflow,
    "gates": {
        "M0": review,
        "M1": review,
        "M2": {"decision": "unknown", "evidence": []},
    },
    "active_group_id": "group-02",
    "groups": [
        {"id": "group-01", "name": "M0-M1 初始组", "stages": ["M0", "M1"], "status": "completed",
         "created_at": "2026-11-27T04:00:00Z", "archived_at": "2026-11-27T08:00:00Z",
         "launched_by": "operator", "peers": ["worker-01"]},
        {"id": "group-02", "name": "M2 扩展组", "stages": ["M2"], "status": "active",
         "created_at": "2026-11-27T08:10:00Z", "launched_by": "governor", "peers": ["worker-01"]},
    ],
    "tasks": [
        {"id": gov_task_1, "owner": "governor", "stage": "M1", "group_id": "group-01", "state": "completed", "title": "M1 统筹", "artifact_ids": []},
        {"id": task_id, "owner": "worker-01", "stage": "M1", "group_id": "group-01", "state": "completed", "title": "M1 取证", "artifact_ids": []},
        {"id": gov_task_2, "owner": "governor", "stage": "M2", "group_id": "group-02", "state": "completed", "title": "M2 拉起新组", "artifact_ids": []},
        {"id": w1_task_m2, "owner": "worker-01", "stage": "M2", "group_id": "group-02", "state": "working", "title": "M2 原版观测", "artifact_ids": []},
    ],
    "invocations": [
        # Governor call 1 in group-01 (session aaaa...)
        {"peer": "governor", "task_id": gov_task_1, "group_id": "group-01",
         "started_at": "2026-11-27T04:00:00Z", "finished_at": "2026-11-27T04:00:10Z",
         "requested_model": "gpt-6.1-sol", "requested_effort": "xhigh", "verified_model": "gpt-6.1-sol", "verified_effort": "xhigh",
         "reference": f"runs/governor/{gov_task_1}/1/invocation.json",
         "session_key": "a" * 16, "resumed_session_key": None, "complete": True,
         "usage": [{"input_tokens": 1000, "cached_input_tokens": 200, "output_tokens": 100}]},
        # Worker-01 call in group-01 (session bbbb...)
        {"peer": "worker-01", "task_id": task_id, "group_id": "group-01",
         "started_at": "2026-11-27T04:01:00Z", "finished_at": "2026-11-27T04:01:20Z",
         "requested_model": "gpt-6.2-sol", "requested_effort": "xhigh", "verified_model": "gpt-6.2-sol", "verified_effort": "xhigh",
         "reference": f"runs/worker-01/{task_id}/1/invocation.json",
         "session_key": "b" * 16, "resumed_session_key": None, "complete": True,
         "usage": [{"input_tokens": 2000, "cached_input_tokens": 500, "output_tokens": 300}]},
        # Governor call 2 in group-02 CONTINUES session aaaa... -> must be session_delta (no double-counting!)
        {"peer": "governor", "task_id": gov_task_2, "group_id": "group-02",
         "started_at": "2026-11-27T08:10:00Z", "finished_at": "2026-11-27T08:10:15Z",
         "requested_model": "gpt-6.1-sol", "requested_effort": "xhigh", "verified_model": "gpt-6.1-sol", "verified_effort": "xhigh",
         "reference": f"runs/governor/{gov_task_2}/1/invocation.json",
         "session_key": "a" * 16, "resumed_session_key": "a" * 16, "complete": True,
         "usage": [{"input_tokens": 1600, "cached_input_tokens": 600, "output_tokens": 250}]},
        # Worker-01 call in group-02 STARTS FRESH session cccc... with HIGHER counts than group-01 -> MUST be new_session (not subtracted!)
        {"peer": "worker-01", "task_id": w1_task_m2, "group_id": "group-02",
         "started_at": "2026-11-27T08:11:00Z", "finished_at": "2026-11-27T08:11:30Z",
         "requested_model": "gpt-6.2-sol", "requested_effort": "xhigh", "verified_model": "gpt-6.2-sol", "verified_effort": "xhigh",
         "reference": f"runs/worker-01/{w1_task_m2}/1/invocation.json",
         "session_key": "c" * 16, "resumed_session_key": None, "complete": True,
         "usage": [{"input_tokens": 3500, "cached_input_tokens": 1000, "output_tokens": 600}]},
    ],
}
prices = ({"gpt-6.1-sol": [0.001, 0.005, 0.0002], "gpt-6.2-sol": [0.002, 0.01, 0.0005]}, 1)
m2_snap = project(m2_source, prices)
assert m2_snap["active_group_id"] == "group-02"
assert [g["id"] for g in m2_snap["groups"]] == ["group-01", "group-02"]
assert all("_session_key" not in c and "session_key" not in c for c in m2_snap["invocations"])
gov_g2 = next(c for c in m2_snap["invocations"] if c["task_id"] == gov_task_2)
w1_g2 = next(c for c in m2_snap["invocations"] if c["task_id"] == w1_task_m2)
assert gov_g2["attribution"]["basis"] == "session_delta"
assert gov_g2["attribution"]["tokens"] == {"input_tokens": 600, "cached_input_tokens": 400, "output_tokens": 150}
assert w1_g2["attribution"]["basis"] == "new_session"
assert w1_g2["attribution"]["tokens"] == {"input_tokens": 3500, "cached_input_tokens": 1000, "output_tokens": 600}
g1_cost = sum(c["estimated_usd"] for c in m2_snap["invocations"] if c["group_id"] == "group-01")
g2_cost = sum(c["estimated_usd"] for c in m2_snap["invocations"] if c["group_id"] == "group-02")
total_cost = sum(c["estimated_usd"] for c in m2_snap["invocations"])
assert abs((g1_cost + g2_cost) - total_cost) < 1e-12

# Live in-flight invocation (finished_at=None, usage=[]) enriched from cached rollout telemetry.
live_source = deepcopy(m2_source)
live_source["invocations"][-1] = {
    "peer": "worker-01", "task_id": w1_task_m2, "group_id": "group-02",
    "started_at": "2026-11-27T08:11:00Z", "finished_at": None,
    "requested_model": "gpt-6.2-sol", "requested_effort": "xhigh",
    "verified_model": None, "verified_effort": None,
    "reference": f"runs/worker-01/{w1_task_m2}/1/invocation.json",
    "session_key": "c" * 16, "resumed_session_key": None, "complete": False,
    "usage": [],
}
live_sessions = {
    "c" * 16: {
        "observed_at": "2026-11-27T08:11:25Z",
        "model": "gpt-6.2-sol", "effort": "xhigh",
        "usage": {"input_tokens": 3500, "cached_input_tokens": 1000, "output_tokens": 500},
    }
}
live_snap = project(live_source, prices, live_sessions)
w1_live = next(c for c in live_snap["invocations"] if c["task_id"] == w1_task_m2)
assert w1_live["observed_at"] == "2026-11-27T08:11:25Z"
assert w1_live["verified_model"] == "gpt-6.2-sol"
assert w1_live["attribution"]["basis"] == "live_session"
assert w1_live["attribution"]["elapsed_ms"] == 25000
assert w1_live["attribution"]["tokens"]["output_tokens"] == 500
assert abs(w1_live["estimated_usd"] - (2500 * 0.002 + 500 * 0.01 + 1000 * 0.0005)) < 1e-9

# Timed-out first turn (complete=False, usage=[]) followed by resumed live turn in same session:
# recovers full cumulative session tokens AND accumulates elapsed time cleanly with zero double-count.
w1_retry_task = "55555555-5555-4555-8555-555555555555"
timeout_source = deepcopy(live_source)
timeout_source["tasks"].append(
    {"id": w1_retry_task, "owner": "worker-01", "stage": "M2", "group_id": "group-02", "state": "working", "title": "M2 重试", "artifact_ids": []}
)
timeout_source["invocations"][-1] = {
    "peer": "worker-01", "task_id": w1_task_m2, "group_id": "group-02",
    "started_at": "2026-11-27T08:11:00Z", "finished_at": "2026-11-27T08:12:00Z",
    "requested_model": "gpt-6.2-sol", "requested_effort": "xhigh",
    "verified_model": "gpt-6.2-sol", "verified_effort": "xhigh",
    "reference": f"runs/worker-01/{w1_task_m2}/1/invocation.json",
    "session_key": "c" * 16, "resumed_session_key": None, "complete": False,
    "usage": [],
}
timeout_source["invocations"].append({
    "peer": "worker-01", "task_id": w1_retry_task, "group_id": "group-02",
    "started_at": "2026-11-27T08:13:00Z", "finished_at": None,
    "requested_model": "gpt-6.2-sol", "requested_effort": "xhigh",
    "verified_model": None, "verified_effort": None,
    "reference": f"runs/worker-01/{w1_retry_task}/1/invocation.json",
    "session_key": "c" * 16, "resumed_session_key": "c" * 16, "complete": False,
    "usage": [],
})
timeout_snap = project(timeout_source, prices, {
    "c" * 16: {
        "observed_at": "2026-11-27T08:13:20Z",
        "model": "gpt-6.2-sol", "effort": "xhigh",
        "usage": {"input_tokens": 3500, "cached_input_tokens": 1000, "output_tokens": 800},
    }
})
timed_out = next(c for c in timeout_snap["invocations"] if c["task_id"] == w1_task_m2)
retried = next(c for c in timeout_snap["invocations"] if c["task_id"] == w1_retry_task)
assert "attribution" not in timed_out
assert retried["attribution"]["basis"] == "live_session"
assert retried["attribution"]["elapsed_ms"] == 80000  # 60s from timed-out turn + 20s from live retry
assert retried["attribution"]["tokens"]["output_tokens"] == 800
assert retried["estimated_usd"] is not None

# M2 cannot pass if M1 is not passed.
bad_m2 = deepcopy(m2_source)
bad_m2["gates"]["M1"] = {"decision": "unknown", "evidence": []}
bad_m2["gates"]["M2"] = review
try:
    project(bad_m2)
except InvalidSnapshot:
    pass
else:
    raise AssertionError("M2 passed without M1 passed must be rejected")

print("PASS: ENVI scoped projection, multi-group session-aware attribution, dependency gating and last observation preservation.")
