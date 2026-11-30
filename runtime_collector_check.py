"""Focused tests for the VASP and Altium collector contracts."""

import json
import os
import plistlib
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import Mock, patch

# The Windows embedded Python distribution omits the script directory.
sys.path.insert(0, str(Path(__file__).resolve().parent))
import runtime_collector as collector
import altium_collector as altium

TASK = "11111111-1111-4111-8111-111111111111"
CALLBACK = "22222222-2222-4222-8222-222222222222"
ARTIFACT = "33333333-3333-4333-8333-333333333333"
ROOT = r"C:\Users\Administrator\a2a-stacks\vasp-personal\runs"
RECEIPT = f"{ROOT}\\worker-03\\{TASK}\\1\\invocation.json"
BUNDLE = r"C:\Users\Administrator\agent-dashboard\dashboard-review.bundle"
UNSAFE = "raw-fixture-field-to-omit"
WORKFLOW = json.loads(collector.WORKFLOW.read_text(encoding="utf-8"))


DISPATCH = r"Check the workspace in C:\fixture\private folder."
CONTEXT = "44444444-4444-4444-8444-444444444444"
MESSAGE = "55555555-5555-4555-8555-555555555555"


def inbound(task_id, mode, text, **control):
    return {"kind": "message", "role": "user", "taskId": task_id, "contextId": CONTEXT,
            "messageId": MESSAGE, "metadata": {"runtime": {"mode": mode, **control}},
            "parts": [{"kind": "text", "text": text}, {"kind": "data", "data": {"ignored": UNSAFE}}]}


def synthetic_snapshot():
    at = collector.utc_now()
    return {
        "at": at,
        "machine": {"id": "zy-windows-02", "name": UNSAFE, "os": "Windows Server 2022"},
        "run_id": "vasp-personal-initial",
        "workflow": WORKFLOW,
        "authorized_stages": [f"P{i}" for i in range(13)],
        "backend": "codex-cli",
        "protocolVersion": "0.3.0",
        "agents": [
            {"id": "governor", "role": "coordination", "endpoint": UNSAFE},
            {"id": "worker-03", "role": "dashboard-implementation", "session_id": UNSAFE},
        ],
        "tasks": [
            {
                "kind": "task", "id": TASK, "contextId": CONTEXT,
                "metadata": {"owner": "worker-03", "source_peer": "governor", "execution_backend": "codex-cli",
                             "callback_peer": "governor", "stage": "P0",
                             "task_type": "implementation", "runs": [UNSAFE]},
                "history": [inbound(TASK, "task", DISPATCH, stage="P0", task_type="implementation")],
                "status": {"state": "completed", "timestamp": at, "message": UNSAFE},
                "artifacts": [{"artifactId": ARTIFACT, "name": UNSAFE,
                               "parts": [{"text": UNSAFE}]}],
            },
            {
                "kind": "task", "id": CALLBACK, "contextId": CONTEXT,
                "metadata": {"owner": "governor", "source_peer": "worker-03", "execution_backend": "codex-cli",
                             "source_task_id": TASK, "task_type": "implementation"},
                "history": [inbound(CALLBACK, "notification", "A2A task update: " + UNSAFE)],
                "status": {"state": "working", "timestamp": at},
            },
        ],
        "gates": {
            "P0": {"decision": "passed", "at": at, "review_task_id": CALLBACK, "evidence": [
                BUNDLE, RECEIPT, UNSAFE, fr"{ROOT}\worker-03\{TASK}\1\prompt.txt",
                r"C:\Users\Administrator\agent-dashboard\..\tokens.json",
            ]},
        },
        "invocations": [
            {"path": RECEIPT, "peer": "worker-03", "task_id": TASK, "backend": "codex-cli",
             "started_at": at, "requested_model": "gpt-6.2-sol", "requested_effort": "max",
             "proof": {"verified_model_effort": True, "verified_read_only": True,
                       "turn_context": {"model": "gpt-6.2-sol", "effort": "max", "cwd": UNSAFE}},
             "argv": [UNSAFE], "usage": [{"input_tokens": 14, "cached_input_tokens": 0,
                                        "output_tokens": 3, "extra": UNSAFE,
                                        "cost": 17, "tps": 42, "reasoning_output_tokens": True}]},
            {"path": f"{ROOT}\\worker-01\\{TASK}\\1\\invocation.json",
             "peer": "worker-03", "task_id": TASK, "backend": "codex-cli", "started_at": at},
        ],
        "usage": [UNSAFE],
        "authorization": UNSAFE,
    }


class CollectorCheck(unittest.TestCase):
    def test_altium_projection_and_independent_outage(self):
        at = collector.utc_now()
        source = {
            "schema": 1, "generated_utc": at, "root_session_id": CONTEXT,
            "machine": {"hostname": UNSAFE, "os": "Windows Server 2022 Datacenter"},
            "phases": [{"id": "P8", "name": "双入口", "state": "accepted_bounded"},
                       {"id": "P9", "name": "工作站界面", "state": "repair_in_progress",
                        "depends_on": ["P8", "P19"], "acceptance_scope": "检查工作站"}],
            "a2a": {"schema": 1, "backend": "codex-cli", "runtime_at": at.replace("Z", "1Z"),
                    "agents": [{"id": "governor", "model": "gpt-6.1-sol", "effort": "max"},
                               {"id": "worker-03", "endpoint": UNSAFE, "model": "gpt-6.1-sol",
                                "latest_actual_run": {"model": "gpt-6.2-sol", "effort": "max", "context_utc": at},
                                "response_count": 3, "timed_responses": 0, "tps": 0,
                                "priced_responses": 2, "priced_subtotal_usd": 1.25}],
                    "tasks": [{"id": TASK, "phase": "P9", "peer_id": "worker-03", "task_type": "review",
                               "name": "P9 独立复验：" + UNSAFE, "state": "completed"},
                              {"id": CALLBACK, "peer_id": "governor", "task_category": "callback",
                               "source_peer": "worker-03", "source_task_id": TASK, "name": UNSAFE}],
                    "gates": {"P9": {"decision": "failed", "at": at, "review_task_id": TASK, "evidence": [UNSAFE]}},
                    "invocations": [UNSAFE]},
        }
        response = {"peer_id": "worker-03", "response_id": "resp_fixture", "response_completed": True,
                    "association_state": "unique_invocation_interval", "recorded_utc": at,
                    "estimate_usd": 0.25, "output_tokens": 8, "rollout_path": UNSAFE}
        source["a2a"]["requests"] = [response, response, {**response, "peer_id": "other"},
                                      {**response, "response_id": "resp_incomplete", "response_completed": False}]
        state = collector.observe(lambda: altium.project(source), None, altium.SCHEMA)
        self.assertEqual(state["status"], "live")
        self.assertEqual(state["schema"], altium.SCHEMA)
        snapshot = state["snapshot"]
        self.assertEqual(snapshot["at"], at)
        self.assertEqual(snapshot["machine"]["name"], "zy-windows-01")
        self.assertEqual(snapshot["tasks"][0]["title"], "P9 独立复验")
        self.assertEqual(snapshot["tasks"][0]["callback_peer"], "governor")
        self.assertFalse(snapshot["agents"][0]["model_observed"])
        worker = snapshot["agents"][1]
        self.assertTrue(worker["model_observed"])
        self.assertEqual(worker["model"], "gpt-6.2-sol")
        self.assertIsNone(worker["tps"])
        self.assertEqual(worker["cost_usd"], 1.25)
        self.assertEqual(snapshot["phases"][1]["depends"], ["P8"])
        self.assertEqual(snapshot["gates"]["P9"]["decision"], "failed")
        self.assertEqual(snapshot["gates"]["P9"]["evidence"], [])
        self.assertEqual(snapshot["responses"], [{"peer": "worker-03", "at": at, "usd": 0.25}])
        unpriced_source = {
            **source,
            "a2a": {
                **source["a2a"],
                "requests": [{**response, "response_id": "resp_unpriced", "estimate_usd": None,
                              "model": "gpt-6.2-sol", "input_tokens": 1000, "cached_input_tokens": 400,
                              "output_tokens": 200}],
            },
        }
        priced_fallback = altium.project(unpriced_source, ({"gpt-6.2-sol": [0.002, 0.01, 0.0005]}, 1))
        self.assertAlmostEqual(priced_fallback["responses"][0]["usd"], 600 * 0.002 + 200 * 0.01 + 400 * 0.0005)
        start = (datetime.now(timezone.utc) - timedelta(seconds=10)).isoformat().replace("+00:00", "Z")
        inv_timed_source = {
            **source,
            "a2a": {
                **source["a2a"],
                "invocations": [{"peer": "worker-03", "task_id": TASK, "run": "1", "started_at": start, "finished_at": at}],
                "requests": [
                    {**response, "response_id": "r1", "a2a_task_id": TASK, "invocation_run": "1", "output_tokens": 120},
                    {**response, "response_id": "r2", "a2a_task_id": TASK, "invocation_run": "1", "output_tokens": 80},
                ],
            },
        }
        inv_proj = altium.project(inv_timed_source)
        w3 = next(a for a in inv_proj["agents"] if a["id"] == "worker-03")
        self.assertEqual(w3["timed_responses"], 2)
        self.assertAlmostEqual(w3["tps"], 20.0, places=1)
        timed = altium.response_usage([{**response, "started_utc": start, "ended_utc": at}], {"worker-03": True})
        self.assertEqual(timed[0]["start"], start)
        self.assertEqual(timed[0]["output_tokens"], 8)
        self.assertNotIn(UNSAFE, json.dumps(snapshot))
        outage = collector.observe(Mock(side_effect=ConnectionError), snapshot, altium.SCHEMA)
        self.assertEqual((outage["status"], outage["snapshot"]), ("unavailable", snapshot))
        for seconds, expected in [(45, "live"), (90, "live"), (179, "live"), (181, "stale")]:
            older = (datetime.now(timezone.utc) - timedelta(seconds=seconds)).isoformat().replace("+00:00", "Z")
            self.assertEqual(collector.observe(lambda: {**snapshot, "at": older}, None, altium.SCHEMA,
                                               altium.STALE_SECONDS)["status"], expected)

    def test_explicit_projection(self):
        source = synthetic_snapshot()
        snapshot = collector.project(source, WORKFLOW)
        encoded = json.dumps(snapshot)
        for marker in (UNSAFE, '"authorization"', '"history"', '"argv"', '"message"',
                       'prompt.txt', 'tokens.json', '"cost"', '"tps"'):
            self.assertNotIn(marker, encoded)
        self.assertEqual(snapshot["machine"]["id"], "a2a:zy-windows-02")
        self.assertEqual(snapshot["source_id"], "a2a:zy-windows-02:vasp-personal-initial")
        self.assertEqual(snapshot["at"], source["at"])
        self.assertEqual(snapshot["tasks"][0]["state"], "completed")
        self.assertEqual(snapshot["tasks"][0]["artifact_ids"], [ARTIFACT])
        self.assertEqual(snapshot["tasks"][1]["type"], "callback")
        self.assertEqual(snapshot["gates"]["P0"]["evidence"], [BUNDLE, RECEIPT])
        self.assertEqual(snapshot["gates"]["P12"]["decision"], "unknown")
        self.assertEqual(len(snapshot["invocations"]), 1)
        receipt = snapshot["invocations"][0]
        self.assertEqual((receipt["verified_model"], receipt["verified_effort"]), ("gpt-6.2-sol", "max"))
        self.assertEqual(receipt["usage"], [{"input_tokens": 14, "cached_input_tokens": 0, "output_tokens": 3}])
        source["invocations"][0]["proof"]["verified_model_effort"] = False
        receipt = collector.project(source, WORKFLOW)["invocations"][0]
        self.assertIsNone(receipt["verified_model"])
        self.assertEqual(receipt["requested_model"], "gpt-6.2-sol")


    def test_original_dispatch_and_callback_provenance(self):
        source = synthetic_snapshot()
        raw = source["tasks"][0]
        original = raw["history"][0]
        control = original["metadata"]["runtime"]
        labels = {"title": "Verify creation", "summary": "Check dispatch and callback."}
        raw["metadata"].update(labels)
        control.update(labels)
        raw["history"].extend([
            {**original, "metadata": {"runtime": {"mode": "note"}}, "parts": [{"kind": "text", "text": UNSAFE}]},
            {**original, "parts": [{"kind": "text", "text": UNSAFE}]},
        ])
        for explicit_mode in (True, False):
            with self.subTest(explicit_mode=explicit_mode):
                if not explicit_mode:
                    del control["mode"]
                tasks = collector.project(source, WORKFLOW)["tasks"]
                self.assertEqual(tasks[0]["assignment"], {"text": DISPATCH, "redacted": False, "truncated": False})
                self.assertEqual({key: tasks[0][key] for key in labels}, labels)
                self.assertEqual(tasks[1]["type"], "callback")
                self.assertEqual(tasks[1]["source_task_id"], tasks[0]["id"])
                self.assertEqual(tasks[1]["source_peer"], tasks[0]["owner"])
                self.assertEqual(tasks[1]["owner"], tasks[0]["callback_peer"])
                self.assertNotIn("assignment", tasks[1])
                self.assertNotIn(UNSAFE, json.dumps(tasks))

    def test_only_position_zero_can_supply_a_dispatch(self):
        source = synthetic_snapshot()
        raw = source["tasks"][0]
        original = raw["history"][0]
        control = original["metadata"]["runtime"]
        bad_entries = {
            "non_message": None,
            "non_user": {**original, "role": "developer"},
            "wrong_task": {**original, "taskId": CALLBACK},
            "wrong_context": {**original, "contextId": CALLBACK},
            "missing_message_id": {key: value for key, value in original.items() if key != "messageId"},
            "malformed_parts": {**original, "parts": [original["parts"][0], {"kind": "data", "data": []}]},
            "malformed_metadata": {**original, "metadata": []},
            "malformed_runtime": {**original, "metadata": {"runtime": None}},
            "note": {**original, "metadata": {"runtime": {**control, "mode": "note"}}},
            "unsupported_mode": {**original, "metadata": {"runtime": {**control, "mode": "unsupported"}}},
            "null_mode": {**original, "metadata": {"runtime": {**control, "mode": None}}},
            "gate_decision": {**original, "metadata": {"runtime": {**control, "gate_decision": {"decision": "passed"}}}},
            "wrong_stage": {**original, "metadata": {"runtime": {**control, "stage": "P1"}}},
        }
        for case, first in bad_entries.items():
            with self.subTest(case=case):
                raw["history"] = [first, original]
                self.assertNotIn("assignment", collector.project(source, WORKFLOW)["tasks"][0])

        raw["history"] = []
        self.assertNotIn("assignment", collector.project(source, WORKFLOW)["tasks"][0])

        raw = source["tasks"][1]
        notification = raw["history"][0]
        raw["history"] = [{**notification, "messageId": None}, notification]
        task = collector.project(source, WORKFLOW)["tasks"][1]
        self.assertNotEqual(task["type"], "callback")
        self.assertNotIn("assignment", task)

    def test_dispatch_redaction_and_bounds(self):
        tokens = ("fixture-plaintext-value", "fixture-quoted-value", "fixture-suffix",
                  "fixture-bearer-value", "fixture-env-value", "fixture-json-value", "fixture-key-body")
        text = (DISPATCH + '\nAuthorization: Bearer ' + tokens[3] +
                '\nOPENAI_API_KEY=' + tokens[0] + '\n--password "' + tokens[1] + r'\"' + tokens[2] + '"' +
                '\n<environment_context>' + tokens[4] + '</environment_context>' +
                '\n' + chr(96)*3 + 'json\n{"config": {"enabled": "' + tokens[5] + '"}}\n' + chr(96)*3 +
                '\n-----BEGIN PRIVATE KEY-----\n' + tokens[6] + '\n-----END PRIVATE KEY-----')
        assignment = collector.dispatch_text([{"kind": "text", "text": text}])
        self.assertTrue(assignment["redacted"])
        self.assertFalse(assignment["truncated"])
        self.assertIn(DISPATCH, assignment["text"])
        for token in tokens:
            self.assertNotIn(token, assignment["text"])
        for text in ['{"a2a_task_id":"fixture","new_messages":[]}', 'A2A task update: fixture',
                     '{"payload":[{"environment":{"key":"fixture"}}]}', '{"role":"developer","content":"fixture"}']:
            self.assertIsNone(collector.dispatch_text([{"kind": "text", "text": text}]))
        limit = collector.ASSIGNMENT_LIMIT
        at_limit = "\U0001f9ea" * (limit - 1) + "文"
        self.assertEqual(len(at_limit), 16_000)
        self.assertEqual(collector.dispatch_text([{"kind": "text", "text": at_limit}]),
                         {"text": at_limit, "redacted": False, "truncated": False})
        self.assertEqual(collector.dispatch_text([{"kind": "text", "text": at_limit + "文"}]),
                         {"text": at_limit, "redacted": False, "truncated": True})
        self.assertTrue(collector.dispatch_text([{"kind": "text", "text": "text \ud800"}])["redacted"])
        self.assertIsNone(collector.dispatch_text([{"kind": "text", "text": "a"*(collector.ASSIGNMENT_SCAN_LIMIT+1)}]))

    def test_assignment_budget_uses_serialized_utf8_bytes(self):
        source = synthetic_snapshot()
        source["tasks"][0]["history"][0]["parts"][0]["text"] = '"\n' + "\U0001f9ea" * 12_000
        assignment = collector.project(source, WORKFLOW)["tasks"][0]["assignment"]
        byte_count = len(json.dumps(assignment, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
        self.assertGreater(byte_count, len(assignment["text"]))
        with patch.object(collector, "ASSIGNMENT_BUDGET", byte_count):
            self.assertEqual(collector.project(source, WORKFLOW)["tasks"][0]["assignment"], assignment)
        with patch.object(collector, "ASSIGNMENT_BUDGET", byte_count-1):
            self.assertNotIn("assignment", collector.project(source, WORKFLOW)["tasks"][0])

    def test_optional_task_labels(self):
        source = synthetic_snapshot()
        meta = source["tasks"][0]["metadata"]
        self.assertNotIn("title", collector.project(source, WORKFLOW)["tasks"][0])
        meta.update(title=" 稳定总流程 ", summary="核对 P0 回调。")
        task = collector.project(source, WORKFLOW)["tasks"][0]
        self.assertEqual((task["title"], task["summary"]), ("稳定总流程", "核对 P0 回调。"))
        for bad in ("<x>", "line\nbreak", "private key example", r"C:\fixture.txt", "a" * 73, []):
            meta["title"] = bad
            self.assertNotIn("title", collector.project(source, WORKFLOW)["tasks"][0])

    def test_call_attribution_and_resume(self):
        source = synthetic_snapshot()
        thread = "44444444-4444-4444-8444-444444444444"
        first = {
            **source["invocations"][0], "thread_id": thread, "resumed_session_id": None,
            "started_at": "2026-11-26T09:00:00Z", "finished_at": "2026-11-26T09:00:10Z",
            "terminal_event": "turn.completed", "exit_code": 0,
            "usage": [{"input_tokens": 14, "cached_input_tokens": 4, "output_tokens": 3}],
        }
        second = {
            **first, "resumed_session_id": thread,
            "path": first["path"].replace("\\1\\", "\\2\\"),
            "started_at": "2026-11-26T09:01:00Z", "finished_at": "2026-11-26T09:01:04Z",
            "usage": [{"input_tokens": 15, "output_tokens": 3},
                      {"input_tokens": 34, "cached_input_tokens": 12, "output_tokens": 7, "reasoning_output_tokens": 2}],
        }
        source["invocations"] = [second, first, dict(second)]
        calls = collector.project(source, WORKFLOW)["invocations"]
        self.assertEqual(len(calls), 2)
        self.assertEqual(calls[0]["attribution"]["basis"], "new_session")
        self.assertEqual(calls[1]["attribution"], {
            "basis": "session_delta", "tokens": {"input_tokens": 20, "cached_input_tokens": 8, "output_tokens": 4},
            "elapsed_ms": 4000, "baseline_reference": RECEIPT,
        })
        self.assertNotIn(thread, json.dumps(calls))

        source["invocations"] = [first, {**second, "finished_at": None}]
        missing_time = collector.project(source, WORKFLOW)["invocations"][1]
        self.assertEqual(missing_time["attribution"]["tokens"]["output_tokens"], 4)
        self.assertIsNone(missing_time["attribution"]["elapsed_ms"])

        source["tasks"][0]["metadata"]["runs"] = [first["path"].rsplit("\\", 1)[0],
                                                  second["path"].replace("\\2\\", "\\3\\").rsplit("\\", 1)[0]]
        source["invocations"] = [first, second]
        self.assertNotIn("attribution", collector.project(source, WORKFLOW)["invocations"][-1])
        source["tasks"][0]["metadata"]["runs"] = []

        invalid_baselines = [
            [{k: v for k, v in first.items() if k != "resumed_session_id"}],
            [second],
            [{**first, "terminal_event": "turn.failed"}, second],
            [{**first, "finished_at": "2026-11-26T09:01:01Z"}, second],
            [first, {**second, "usage": [{"input_tokens": 13, "output_tokens": 7}]}],
            [first, {**second, "usage": [{"input_tokens": 0, "output_tokens": 0}]}],
            [first, second, {**second, "usage": [{"input_tokens": 99, "output_tokens": 9}]}],
        ]
        for rows in invalid_baselines:
            source["invocations"] = rows
            self.assertNotIn("attribution", collector.project(source, WORKFLOW)["invocations"][-1])

    def test_source_identity_and_workflow(self):
        source = synthetic_snapshot()
        source["backend"] = "mock-protocol-only"
        with self.assertRaises(collector.InvalidSnapshot):
            collector.project(source, WORKFLOW)
        source = synthetic_snapshot()
        source["workflow"] = [*WORKFLOW[:-1]]
        with self.assertRaises(collector.InvalidSnapshot):
            collector.project(source, WORKFLOW)

        source = synthetic_snapshot()
        self.assertEqual(collector.project(source, WORKFLOW)["at"], source["at"])
        legacy_workflow = [
            {**stage, "authorized": False} if stage["id"] in {"P8", "P9", "P10", "P11", "P12"} else stage
            for stage in WORKFLOW
        ]
        legacy_authorized = source["authorized_stages"][:8]
        for overrides in (
            {"workflow": legacy_workflow},
            {"authorized_stages": legacy_authorized},
            {"workflow": legacy_workflow, "authorized_stages": legacy_authorized},
        ):
            with self.subTest(stale_fields=tuple(overrides)):
                with self.assertRaises(collector.InvalidSnapshot):
                    collector.project({**source, **overrides}, WORKFLOW)

    def test_flowline_local_price_refresh_and_coverage(self):
        source = synthetic_snapshot()
        thread = "66666666-6666-4666-8666-666666666666"
        first = {
            **source["invocations"][0], "thread_id": thread, "resumed_session_id": None,
            "requested_model": "gpt-6.2",
            "started_at": "2026-11-26T09:00:00Z", "finished_at": "2026-11-26T09:00:03Z",
            "terminal_event": "turn.completed", "exit_code": 0,
            "usage": [{"input_tokens": 14, "cached_input_tokens": 4, "output_tokens": 3}],
        }
        second = {
            **first, "resumed_session_id": thread, "path": first["path"].replace("\\1\\", "\\2\\"),
            "started_at": "2026-11-26T09:01:00Z", "finished_at": "2026-11-26T09:01:03Z",
            "usage": [{"input_tokens": 34, "cached_input_tokens": 12,
                       "output_tokens": 7, "reasoning_output_tokens": 2}],
        }
        source["invocations"] = [second, first, dict(second)]
        rates = [0.000002, 0.000010, 0.0000001]
        updated = 1_795_657_473.497391
        model = "gpt-6.2-sol"
        with tempfile.TemporaryDirectory(dir=Path(__file__).resolve().parent) as directory:
            path = Path(directory) / "fixture-prices.plist"
            with patch.object(collector, "fetch_snapshot", return_value=source):
                self.assertNotIn("pricing", collector.collect(WORKFLOW, flowline_prices=path)["snapshot"])
                path.write_bytes(plistlib.dumps({"updated": updated, "rates": {model: rates, "gpt-6.2": [1, 1, 1]}},
                                                fmt=plistlib.FMT_BINARY))
                os.utime(path, (updated - 300, updated - 300))
                priced = collector.collect(WORKFLOW, flowline_prices=path)
                self.assertEqual(priced["status"], "live")
                snapshot = priced["snapshot"]
                self.assertEqual(snapshot["pricing"], {
                    "source": "flowline_local_plist", "catalog_updated_ms": 1_795_657_473_497,
                    "rates": {model: rates},
                })
                calls = snapshot["invocations"]
                self.assertEqual(len(calls), 2)
                self.assertAlmostEqual(calls[0]["estimated_usd"], 0.0000504, places=12)
                self.assertAlmostEqual(calls[1]["estimated_usd"], 0.0000648, places=12)
                self.assertEqual(calls[1]["attribution"]["basis"], "session_delta")
                self.assertNotIn(str(path), json.dumps(snapshot))

                changed_rates = {model: [0.000004, rates[1], rates[2]]}
                replacement = path.with_name("replacement.plist")
                replacement.write_bytes(plistlib.dumps({"updated": updated + 60, "rates": changed_rates}))
                replacement.replace(path)
                changed = collector.collect(WORKFLOW, flowline_prices=path)["snapshot"]
                self.assertEqual(changed["pricing"]["catalog_updated_ms"], 1_795_657_533_497)
                self.assertAlmostEqual(changed["invocations"][0]["estimated_usd"], 0.0000704, places=12)
                self.assertAlmostEqual(changed["invocations"][1]["estimated_usd"], 0.0000888, places=12)
                for stamp in ({}, {"updated": True}, {"updated": "invalid"}, {"updated": float("nan")}, {"updated": -1}):
                    with self.subTest(metadata=stamp):
                        path.write_bytes(plistlib.dumps({**stamp, "rates": changed_rates}, fmt=plistlib.FMT_BINARY))
                        no_time = collector.collect(WORKFLOW, flowline_prices=path)["snapshot"]
                        self.assertIsNone(no_time["pricing"]["catalog_updated_ms"])
                        self.assertAlmostEqual(no_time["invocations"][0]["estimated_usd"], 0.0000704, places=12)
                source["invocations"] = [first, {**second, "usage": [{"input_tokens": 34, "output_tokens": 7}]}]
                partial = collector.collect(WORKFLOW, flowline_prices=path)["snapshot"]["invocations"]
                self.assertIn("estimated_usd", partial[0])
                self.assertNotIn("estimated_usd", partial[1])
                source["invocations"] = [{**first, "proof": {}}]
                unknown = collector.collect(WORKFLOW, flowline_prices=path)["snapshot"]
                self.assertNotIn("estimated_usd", unknown["invocations"][0])
                self.assertEqual(unknown["pricing"]["rates"], {})

                source["invocations"] = [first]
                for row in ([float("nan"), 1, 1], [1, float("inf"), 1], [1, 1, -1], [1, 1, True], [1, 1]):
                    with self.subTest(invalid=row):
                        path.write_bytes(plistlib.dumps({"updated": updated, "rates": {model: row}}, fmt=plistlib.FMT_BINARY))
                        unusable = collector.collect(WORKFLOW, flowline_prices=path)
                        self.assertEqual(unusable["status"], "live")
                        self.assertNotIn("estimated_usd", unusable["snapshot"]["invocations"][0])
                for wrong_table in ({"prices": {model: rates}}, {"rates": [rates]}):
                    path.write_bytes(plistlib.dumps({"updated": updated, **wrong_table}))
                    wrong_shape = collector.collect(WORKFLOW, flowline_prices=path)
                    self.assertEqual(wrong_shape["status"], "live")
                    self.assertNotIn("pricing", wrong_shape["snapshot"])
                path.write_bytes(b"invalid fixture plist")
                malformed = collector.collect(WORKFLOW, flowline_prices=path)
                self.assertEqual(malformed["status"], "live")
                self.assertNotIn("pricing", malformed["snapshot"])
                path.unlink()
                missing = collector.collect(WORKFLOW, flowline_prices=path)
                self.assertEqual(missing["status"], "live")
                self.assertNotIn("estimated_usd", missing["snapshot"]["invocations"][0])
                with patch.object(collector, "fetch_snapshot", side_effect=OSError("fixture outage")):
                    stale = collector.collect(WORKFLOW, priced["snapshot"], path)
                    self.assertEqual(stale["status"], "unavailable")
                    self.assertEqual(stale["snapshot"]["at"], priced["snapshot"]["at"])
                    self.assertNotIn("pricing", stale["snapshot"])
                    self.assertNotIn("estimated_usd", stale["snapshot"]["invocations"][0])

    def test_failure_and_staleness(self):
        source = synthetic_snapshot()
        with patch.object(collector, "fetch_snapshot", return_value=source):
            good = collector.collect(WORKFLOW)
        self.assertEqual(good["status"], "live")
        for failure, expected in [
            (OSError(UNSAFE), ("unavailable", "source_unreachable")),
            (collector.InvalidSnapshot("source_http"), ("failed", "source_http")),
            (collector.InvalidSnapshot("source_too_large"), ("failed", "source_too_large")),
            (ValueError(UNSAFE), ("failed", "source_invalid")),
        ]:
            with patch.object(collector, "fetch_snapshot", side_effect=failure):
                state = collector.collect(WORKFLOW, good["snapshot"])
            self.assertEqual((state["status"], state["error"]), expected)
            self.assertEqual(state["snapshot"], good["snapshot"])
            self.assertNotIn(UNSAFE.encode(), collector.json_bytes(state))
        for seconds, error in [(-60, "source_stale"), (60, "source_clock")]:
            then = datetime.now(timezone.utc) + timedelta(seconds=seconds)
            source["at"] = then.isoformat().replace("+00:00", "Z")
            with patch.object(collector, "fetch_snapshot", return_value=source):
                state = collector.collect(WORKFLOW)
            self.assertEqual((state["status"], state["error"]), ("stale", error))
            self.assertEqual(state["snapshot"]["at"], source["at"])

    def test_fixed_http_request(self):
        connection = Mock()
        response = connection.getresponse.return_value
        response.status = 200
        response.read.return_value = b'{"response": "fixture"}'
        with patch.object(collector.http.client, "HTTPConnection", return_value=connection) as http:
            self.assertEqual(collector.fetch_snapshot(), {"response": "fixture"})
            http.assert_called_once_with("127.0.0.1", 47820, timeout=4)
            connection.request.assert_called_once_with("GET", "/runtime/snapshot", headers={"Accept": "application/json"})
            response.read.assert_called_once_with(collector.MAX_RESPONSE + 1)
            response.status = 302
            with self.assertRaisesRegex(collector.InvalidSnapshot, "source_http"):
                collector.fetch_snapshot()
        self.assertEqual(connection.close.call_count, 2)

    def test_http_response_size_boundary(self):
        payload = b'{"snapshot":"fixture"}'
        connection = Mock()
        response = connection.getresponse.return_value
        response.status = 200
        response.read.side_effect = lambda limit: payload[:limit]
        with patch.object(collector.http.client, "HTTPConnection", return_value=connection):
            self.assertEqual(collector.fetch_snapshot(max_response=len(payload)), {"snapshot": "fixture"})
            with self.assertRaisesRegex(collector.InvalidSnapshot, "source_too_large"):
                collector.fetch_snapshot(max_response=len(payload)-1)
        self.assertEqual(connection.close.call_count, 2)

    def test_vasp_multi_group_projection(self):
        source = synthetic_snapshot()
        t_g1 = "2026-11-26T10:00:00Z"
        t_g2 = "2026-11-27T05:00:00Z"
        t_g3 = "2026-11-29T02:00:00Z"
        explicit_task = "66666666-6666-4666-8666-666666666666"
        legacy_g2_task = "77777777-7777-4777-8777-777777777777"
        thread_g2 = "88888888-8888-4888-8888-888888888888"
        thread_g3 = "99999999-9999-4999-8999-999999999999"
        source["active_group_id"] = "group-03"
        source["groups"] = [
            {
                "id": "group-01", "name": "P0-P4 初始组", "stages": ["P0", "P1", "P2", "P3", "P4"],
                "status": "archived", "created_at": "2026-11-26T09:41:56Z", "archived_at": "2026-11-26T22:50:32Z",
                "launched_by": "operator", "peers": ["governor", "worker-03"],
            },
            {
                "id": "group-02", "name": "P5-P7 批次组", "stages": ["P5", "P6", "P7"],
                "status": "archived", "created_at": "2026-11-26T22:53:07Z", "archived_at": "2026-11-29T01:52:56Z",
                "launched_by": "operator", "peers": ["governor", "worker-03"],
            },
            {
                "id": "group-03", "name": "P7收尾与P8-P12续作组", "stages": ["P7", "P8", "P9", "P10", "P11", "P12"],
                "status": "active", "created_at": "2026-11-29T01:52:56Z",
                "launched_by": "operator", "peers": ["governor", "worker-03"],
            },
        ]
        source["tasks"][0]["metadata"]["created_at"] = t_g1
        source["tasks"][0]["status"]["timestamp"] = t_g1
        source["tasks"][1]["metadata"]["created_at"] = t_g1
        source["tasks"][1]["status"]["timestamp"] = t_g1
        source["tasks"].append({
            "kind": "task", "id": legacy_g2_task, "contextId": CONTEXT,
            "metadata": {"owner": "worker-03", "source_peer": "governor", "execution_backend": "codex-cli",
                         "stage": "P5", "task_type": "implementation", "created_at": t_g2, "runs": []},
            "history": [inbound(legacy_g2_task, "task", DISPATCH, stage="P5", task_type="implementation")],
            "status": {"state": "completed", "timestamp": t_g2},
        })
        source["tasks"].append({
            "kind": "task", "id": explicit_task, "contextId": CONTEXT,
            "metadata": {"owner": "worker-03", "source_peer": "governor", "execution_backend": "codex-cli",
                         "stage": "P7", "task_type": "implementation", "created_at": t_g3,
                         "group_id": "group-03", "runs": []},
            "history": [inbound(explicit_task, "task", DISPATCH, stage="P7", task_type="implementation")],
            "status": {"state": "working", "timestamp": t_g3},
        })
        rec_g2 = f"{ROOT}\\worker-03\\{legacy_g2_task}\\1\\invocation.json"
        rec_g3 = f"{ROOT}\\worker-03\\{explicit_task}\\1\\invocation.json"
        source["invocations"] = [
            {"path": RECEIPT, "peer": "worker-03", "task_id": TASK, "backend": "codex-cli",
             "started_at": t_g1, "finished_at": "2026-11-26T10:01:00Z", "terminal_event": "turn.completed",
             "exit_code": 0, "thread_id": thread_g2, "resumed_session_id": None,
             "requested_model": "gpt-6.2-sol", "requested_effort": "max",
             "usage": [{"input_tokens": 10, "cached_input_tokens": 2, "output_tokens": 3}]},
            {"path": rec_g2, "peer": "worker-03", "task_id": legacy_g2_task, "backend": "codex-cli",
             "started_at": t_g2, "finished_at": "2026-11-27T05:01:00Z", "terminal_event": "turn.completed",
             "exit_code": 0, "thread_id": thread_g2, "resumed_session_id": thread_g2,
             "requested_model": "gpt-6.2-sol", "requested_effort": "max",
             "usage": [{"input_tokens": 20, "cached_input_tokens": 4, "output_tokens": 5}]},
            {"path": rec_g3, "peer": "worker-03", "task_id": explicit_task, "backend": "codex-cli",
             "group_id": "group-03", "started_at": t_g3, "finished_at": "2026-11-29T02:01:00Z",
             "terminal_event": "turn.completed", "exit_code": 0, "thread_id": thread_g3, "resumed_session_id": None,
             "requested_model": "gpt-6.2-sol", "requested_effort": "max",
             "usage": [{"input_tokens": 15, "cached_input_tokens": 0, "output_tokens": 6}]},
        ]
        projected = collector.project(source, WORKFLOW)
        self.assertEqual(projected["active_group_id"], "group-03")
        self.assertEqual([g["id"] for g in projected["groups"]], ["group-01", "group-02", "group-03"])
        by_task = {t["id"]: t for t in projected["tasks"]}
        self.assertEqual(by_task[TASK]["group_id"], "group-01")
        self.assertEqual(by_task[legacy_g2_task]["group_id"], "group-02")
        self.assertEqual(by_task[explicit_task]["group_id"], "group-03")
        by_call = {c["task_id"]: c for c in projected["invocations"]}
        self.assertEqual(by_call[TASK]["group_id"], "group-01")
        self.assertEqual(by_call[legacy_g2_task]["group_id"], "group-02")
        self.assertEqual(by_call[explicit_task]["group_id"], "group-03")

    def test_atomic_publication(self):
        with patch.object(collector, "fetch_snapshot", return_value=synthetic_snapshot()):
            live = collector.collect(WORKFLOW)
        with tempfile.TemporaryDirectory(dir=Path(__file__).resolve().parent) as directory:
            target = Path(directory) / "runtime-state.json"
            collector.publish(target, live)
            self.assertEqual(json.loads(target.read_bytes()), live)
            unavailable = {**live, "status": "unavailable", "error": "source_unreachable"}
            collector.publish(target, unavailable)
            self.assertEqual(json.loads(target.read_bytes()), unavailable)
            self.assertEqual(list(Path(directory).iterdir()), [target])

    def test_codex_weekly_quota_extraction_and_cache(self):
        import codex_quota
        prolite = codex_quota.extract_weekly_quota({
            "primary": {"used_percent": 57.0, "window_minutes": 10080, "resets_at": 1796223454},
            "secondary": None,
            "plan_type": "prolite",
        }, "2026-11-27T06:16:08.151Z")
        self.assertEqual(prolite["used_percent"], 57.0)
        self.assertEqual(prolite["remaining_percent"], 43.0)
        self.assertEqual(prolite["window_minutes"], 10080)
        self.assertEqual(prolite["plan_type"], "prolite")
        self.assertTrue(prolite["resets_at"].endswith("Z"))

        dual = codex_quota.extract_weekly_quota({
            "primary": {"used_percent": 80.0, "window_minutes": 300, "resets_at": 1796000000},
            "secondary": {"used_percent": 14.0, "window_minutes": 10080, "resets_at": 1796287184},
            "plan_type": "plus",
        })
        self.assertEqual(dual["remaining_percent"], 86.0)
        self.assertEqual(dual["window_minutes"], 10080)

        with tempfile.TemporaryDirectory(dir=Path(__file__).resolve().parent) as directory:
            qfile = Path(directory) / "quota.json"
            codex_quota.publish_quota_cache(qfile, {"zy-windows-02": dual})
            with patch.object(collector, "fetch_snapshot", return_value=synthetic_snapshot()):
                state = collector.collect(WORKFLOW, codex_quota_file=qfile)
            self.assertEqual(state["snapshot"]["codex_weekly"]["remaining_percent"], 86.0)

    def test_altium_multi_group_projection(self):
        import altium_collector as ac
        t1 = "11111111-1111-4111-8111-111111111111"
        t2 = "22222222-2222-4222-8222-222222222222"
        root = "33333333-3333-4333-8333-333333333333"
        raw = {
            "schema": 1,
            "generated_utc": "2026-11-27T09:45:00Z",
            "root_session_id": root,
            "machine": {"os": "Windows Server 2022"},
            "phases": [{"id": "P9", "name": "Visual Parity", "state": "repair_in_progress"}],
            "a2a": {
                "schema": 1,
                "runtime_at": "2026-11-27T09:45:00Z",
                "backend": "codex-cli",
                "active_group_id": "group-02",
                "groups": [
                    {
                        "id": "group-01", "name": "P9 Initial", "stages": ["P9"], "status": "completed",
                        "created_at": "2026-11-26T05:00:00Z", "archived_at": "2026-11-27T09:40:00Z",
                        "launched_by": "operator", "peers": ["worker-01"],
                    },
                    {
                        "id": "group-02", "name": "P9 GUI functional QA / 6.1 high", "stages": ["P9"], "status": "active",
                        "created_at": "2026-11-27T09:40:00Z",
                        "launched_by": "governor", "peers": ["worker-01"],
                    },
                ],
                "agents": [
                    {"id": "governor", "role": "coordination", "response_count": 1, "timed_responses": 1, "priced_responses": 1, "tps": 20.0, "priced_subtotal_usd": 1.25},
                    {"id": "worker-01", "role": "implementation", "response_count": 2, "timed_responses": 2, "priced_responses": 2, "tps": 30.0, "priced_subtotal_usd": 3.5},
                ],
                "tasks": [
                    {"id": t1, "peer_id": "worker-01", "phase": "P9", "group_id": "group-01", "task_category": "implementation", "state": "completed", "created_utc": "2026-11-26T06:00:00Z", "completed_utc": "2026-11-26T06:10:00Z"},
                    {"id": t2, "peer_id": "worker-01", "phase": "P9", "group_id": "group-02", "task_category": "implementation", "state": "working", "created_utc": "2026-11-27T09:41:00Z"},
                ],
                "requests": [
                    {"response_id": "resp_g1", "peer_id": "worker-01", "a2a_task_id": t1, "group_id": "group-01", "response_completed": True, "association_state": "unique_invocation_interval", "started_utc": "2026-11-26T06:01:00Z", "ended_utc": "2026-11-26T06:02:00Z", "output_tokens": 1200, "estimate_usd": 2.0},
                    {"response_id": "resp_g2", "peer_id": "worker-01", "a2a_task_id": t2, "response_completed": True, "association_state": "unique_invocation_interval", "started_utc": "2026-11-27T09:42:00Z", "ended_utc": "2026-11-27T09:43:00Z", "output_tokens": 1800, "estimate_usd": 1.5},
                    {"response_id": "resp_gov", "peer_id": "governor", "group_id": "group-02", "response_completed": True, "association_state": "unique_invocation_interval", "started_utc": "2026-11-27T09:40:10Z", "ended_utc": "2026-11-27T09:40:40Z", "output_tokens": 600, "estimate_usd": 1.25},
                ],
                "gates": {"P9": {"decision": "unknown"}},
                "invocations": [],
            },
        }
        snap = ac.project(raw)
        self.assertEqual(snap["active_group_id"], "group-02")
        self.assertEqual([g["id"] for g in snap["groups"]], ["group-01", "group-02"])
        self.assertEqual([g["name"] for g in snap["groups"]], ["P9 Initial", "group-02"])
        by_task = {t["id"]: t["group_id"] for t in snap["tasks"]}
        self.assertEqual(by_task, {t1: "group-01", t2: "group-02"})
        by_group = {}
        for r in snap["responses"]:
            by_group[r["group_id"]] = by_group.get(r["group_id"], 0.0) + r["usd"]
        self.assertAlmostEqual(by_group["group-01"], 2.0)
        self.assertAlmostEqual(by_group["group-02"], 2.75)
        self.assertAlmostEqual(sum(by_group.values()), sum(a["cost_usd"] for a in snap["agents"]))

    def test_altium_inflight_group_tps(self):
        import altium_collector as ac
        t1 = "11111111-1111-4111-8111-111111111111"
        t2 = "22222222-2222-4222-8222-222222222222"
        root = "33333333-3333-4333-8333-333333333333"
        raw = {
            "schema": 1,
            "generated_utc": "2026-11-27T09:43:00Z",
            "root_session_id": root,
            "machine": {"os": "Windows Server 2022"},
            "phases": [{"id": "P9", "name": "Visual Parity", "state": "repair_in_progress"}],
            "a2a": {
                "schema": 1,
                "runtime_at": "2026-11-27T09:43:00Z",
                "backend": "codex-cli",
                "active_group_id": "group-02",
                "groups": [
                    {
                        "id": "group-01", "name": "P9 Initial", "stages": ["P9"], "status": "completed",
                        "created_at": "2026-11-26T05:00:00Z", "archived_at": "2026-11-27T09:40:00Z",
                        "launched_by": "operator", "peers": ["worker-01"],
                    },
                    {
                        "id": "group-02", "name": "P9 REA", "stages": ["P9"], "status": "active",
                        "created_at": "2026-11-27T09:40:00Z",
                        "launched_by": "governor", "peers": ["worker-01"],
                    },
                ],
                "agents": [
                    {"id": "governor", "role": "coordination", "response_count": 1, "timed_responses": 1, "priced_responses": 1, "tps": 20.0, "priced_subtotal_usd": 1.0},
                    {"id": "worker-01", "role": "implementation", "response_count": 5, "timed_responses": 1, "priced_responses": 5, "tps": 10.0, "priced_subtotal_usd": 5.0},
                ],
                "tasks": [
                    {"id": t1, "peer_id": "worker-01", "phase": "P9", "group_id": "group-01", "task_category": "implementation", "state": "completed", "created_utc": "2026-11-26T06:00:00Z", "completed_utc": "2026-11-26T06:01:00Z"},
                    {"id": t2, "peer_id": "worker-01", "phase": "P9", "group_id": "group-02", "task_category": "implementation", "state": "working", "created_utc": "2026-11-27T09:41:00Z"},
                ],
                "invocations": [
                    {"peer": "worker-01", "task_id": t1, "run": 1, "started_at": "2026-11-26T06:00:00Z", "finished_at": "2026-11-26T06:01:00Z"},
                    {"peer": "worker-01", "task_id": t2, "run": 1, "started_at": "2026-11-27T09:41:00.000Z", "finished_at": None},
                ],
                "requests": [
                    {"response_id": "resp_g1", "peer_id": "worker-01", "a2a_task_id": t1, "invocation_run": 1, "group_id": "group-01", "response_completed": True, "association_state": "unique_invocation_interval", "recorded_utc": "2026-11-26T06:00:30Z", "output_tokens": 600, "estimate_usd": 1.0},
                    {"response_id": "resp_g2_a", "peer_id": "worker-01", "a2a_task_id": t2, "invocation_run": 1, "group_id": "group-02", "response_completed": True, "association_state": "unique_invocation_interval", "recorded_utc": "2026-11-27T09:41:10.000Z", "output_tokens": 500, "estimate_usd": 1.0},
                    {"response_id": "resp_g2_b", "peer_id": "worker-01", "a2a_task_id": t2, "invocation_run": 1, "group_id": "group-02", "response_completed": True, "association_state": "unique_invocation_interval", "recorded_utc": "2026-11-27T09:41:10.000Z", "output_tokens": 300, "estimate_usd": 1.0},
                    {"response_id": "resp_g2_c", "peer_id": "worker-01", "a2a_task_id": t2, "invocation_run": 1, "group_id": "group-02", "response_completed": True, "association_state": "unique_invocation_interval", "recorded_utc": "2026-11-27T09:41:20.250100Z", "output_tokens": 400, "estimate_usd": 1.0},
                    {"response_id": "resp_g2_d", "peer_id": "worker-01", "a2a_task_id": t2, "invocation_run": 1, "group_id": "group-02", "response_completed": True, "association_state": "unique_invocation_interval", "recorded_utc": "2026-11-27T09:41:20.250900Z", "output_tokens": 800, "estimate_usd": 1.0},
                    {"response_id": "resp_gov", "peer_id": "governor", "group_id": "group-02", "response_completed": True, "association_state": "unique_invocation_interval", "started_utc": "2026-11-27T09:40:10Z", "ended_utc": "2026-11-27T09:40:40Z", "output_tokens": 600, "estimate_usd": 1.0},
                ],
                "gates": {"P9": {"decision": "unknown"}},
            },
        }
        snap = ac.project(raw)
        g2_w1 = [r for r in snap["responses"] if r["peer"] == "worker-01" and r["group_id"] == "group-02"]
        self.assertEqual(len(g2_w1), 4)
        for sample in g2_w1:
            self.assertIn("start", sample)
            self.assertIn("output_tokens", sample)
            self.assertGreater(ac.stamp_ms(sample["at"]), ac.stamp_ms(sample["start"]))
        tps_g2, timed_g2 = ac.coalesced_tps(g2_w1)
        self.assertEqual(timed_g2, 4)
        self.assertAlmostEqual(tps_g2, 2000 / 20.2509, places=2)
        w1 = next(a for a in snap["agents"] if a["id"] == "worker-01")
        self.assertEqual(w1["timed_responses"], 5)
        self.assertAlmostEqual(w1["tps"], 2600 / (60.0 + 20.2509), places=2)
        by_group = {}
        for r in snap["responses"]:
            by_group[r["group_id"]] = by_group.get(r["group_id"], 0.0) + r["usd"]
        self.assertAlmostEqual(sum(by_group.values()), sum(a["cost_usd"] for a in snap["agents"]))


if __name__ == "__main__":
    unittest.main()
