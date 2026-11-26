"""Focused tests for the scoped P0 collector contract."""

import json
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import Mock, patch

# The Windows embedded Python distribution omits the script directory.
sys.path.insert(0, str(Path(__file__).resolve().parent))
import runtime_collector as collector

TASK = "11111111-1111-4111-8111-111111111111"
CALLBACK = "22222222-2222-4222-8222-222222222222"
ARTIFACT = "33333333-3333-4333-8333-333333333333"
ROOT = r"C:\Users\Administrator\a2a-stacks\vasp-personal\runs"
RECEIPT = f"{ROOT}\\worker-03\\{TASK}\\1\\invocation.json"
BUNDLE = r"C:\Users\Administrator\agent-dashboard\dashboard-review.bundle"
UNSAFE = "raw-fixture-field-to-omit"
WORKFLOW = json.loads(collector.WORKFLOW.read_text(encoding="utf-8"))


def synthetic_snapshot():
    at = collector.utc_now()
    return {
        "at": at,
        "machine": {"id": "zy-windows-02", "name": UNSAFE, "os": "Windows Server 2022"},
        "run_id": "vasp-personal-initial",
        "workflow": WORKFLOW,
        "authorized_stages": ["P0", "P1", "P2", "P3"],
        "backend": "codex-cli",
        "protocolVersion": "0.3.0",
        "agents": [
            {"id": "governor", "role": "coordination", "endpoint": UNSAFE},
            {"id": "worker-03", "role": "dashboard-implementation", "session_id": UNSAFE},
        ],
        "tasks": [
            {
                "id": TASK,
                "metadata": {"owner": "worker-03", "source_peer": "governor",
                             "callback_peer": "governor", "stage": "P0",
                             "task_type": "implementation", "runs": [UNSAFE]},
                "history": [{"parts": [{"text": UNSAFE}]}],
                "status": {"state": "completed", "timestamp": at, "message": UNSAFE},
                "artifacts": [{"artifactId": ARTIFACT, "name": UNSAFE,
                               "parts": [{"text": UNSAFE}]}],
            },
            {
                "id": CALLBACK,
                "metadata": {"owner": "governor", "source_peer": "worker-03",
                             "source_task_id": TASK, "task_type": "implementation"},
                "history": [{"metadata": {"runtime": {"mode": "notification"}}, "parts": [UNSAFE]}],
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

    def test_failure_and_staleness(self):
        source = synthetic_snapshot()
        with patch.object(collector, "fetch_snapshot", return_value=source):
            good = collector.collect(WORKFLOW)
        self.assertEqual(good["status"], "live")
        for failure, expected in [
            (OSError(UNSAFE), ("unavailable", "source_unreachable")),
            (collector.InvalidSnapshot("source_http"), ("failed", "source_http")),
            (ValueError(UNSAFE), ("failed", "source_invalid")),
        ]:
            with patch.object(collector, "fetch_snapshot", side_effect=failure):
                state = collector.collect(WORKFLOW, good["snapshot"])
            self.assertEqual((state["status"], state["error"]), expected)
            self.assertEqual(state["snapshot"], good["snapshot"])
            self.assertNotIn(UNSAFE.encode(), collector.encode_state(state))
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


if __name__ == "__main__":
    unittest.main()
