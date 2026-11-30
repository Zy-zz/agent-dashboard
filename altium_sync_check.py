"""Lossless projection and cursor recovery tests for the compact SSH transport."""
import copy
import gzip
import io
import json
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import altium_collector as altium
import altium_sync as sync
from altium_sync import apply_packet, compact, decode_packet, encode, encode_packet, packet_for, revision

AT = "2026-11-30T08:00:00Z"
TASK = "11111111-1111-4111-8111-111111111111"


def fixture():
    request = {"peer_id": "worker-01", "response_id": "resp_1", "response_completed": True,
               "association_state": "unique_invocation_interval", "recorded_utc": AT,
               "output_tokens": 8, "estimate_usd": .25, "a2a_task_id": TASK, "invocation_run": "1",
               "group_id": "group-01", "unused": "private-source-detail"}
    return {"schema": 1, "root_session_id": TASK, "generated_utc": AT, "machine": {"os": "Windows"},
            "phases": [{"id": "P9", "name": "工作站界面", "state": "repair_in_progress"}],
            "requests": [request] * 10, "timeline": ["private-source-detail"],
            "a2a": {"schema": 1, "backend": "codex-cli", "runtime_at": AT,
                    "agents": [{"id": "governor"}, {"id": "worker-01", "model": "gpt-6.1-sol", "effort": "high"}],
                    "tasks": [{"id": TASK, "peer_id": "worker-01", "phase": "P9", "state": "working",
                               "name": "校验显示：" + "private-source-detail" * 10, "unused": "private-source-detail"}],
                    "invocations": [{"peer": "worker-01", "task_id": TASK, "run": "1",
                                     "started_at": "2026-11-30T07:59:50Z", "finished_at": AT}],
                    "requests": [{**request, "recorded_utc": None, "invocation_run": "invalid"}, request, request],
                    "gates": {"P9": {"decision": "failed", "at": AT, "review_task_id": TASK,
                                     "evidence": ["private-source-detail"]}}}}


class SyncCheck(unittest.TestCase):
    def test_only_the_latest_full_cache_survives_repeated_updates(self):
        with tempfile.TemporaryDirectory() as folder:
            cache = Path(folder) / "latest.json.gz"
            state = None
            for task_state in ["working", "completed"]:
                raw = fixture()
                raw["a2a"]["tasks"][0]["state"] = task_state
                output = io.BytesIO()
                argv = ["altium_sync.py", "--workspace", folder, "--cache", str(cache)]
                if state:
                    argv.extend(["--since", state["revision"]])
                with patch("sys.argv", argv), patch.object(sync, "capture", return_value=raw), \
                        patch("sys.stdout", SimpleNamespace(buffer=output)):
                    sync.main()
                state = apply_packet(state, decode_packet(output.getvalue()))
            self.assertEqual(sorted(p.name for p in Path(folder).iterdir()), ["latest.json.gz", "latest.json.lock"])
            saved = json.loads(gzip.decompress(cache.read_bytes()))
            self.assertEqual(saved, state)
            self.assertEqual(saved["snapshot"]["a2a"]["tasks"][0]["state"], "completed")

    def test_compact_removes_duplicate_views_and_preserves_projection(self):
        raw = fixture()
        small = compact(raw)
        self.assertNotIn("private-source-detail", encode(small).decode())
        self.assertNotIn("requests", small)
        self.assertEqual(len(small["a2a"]["requests"]), 1)
        self.assertEqual(altium.project(small), altium.project(raw))
        self.assertLess(len(encode(small)), len(encode(raw)))
        packet = packet_for(small)
        self.assertEqual(decode_packet(encode_packet(packet)), packet)
        for corrupt in [b'not-gzip', encode_packet(packet)[:-5]]:
            with self.assertRaises(ValueError):
                decode_packet(corrupt)

    def test_delta_reconciles_changes_deletions_and_resync_without_replay(self):
        first = compact(fixture())
        state = apply_packet(None, packet_for(first))
        changed = copy.deepcopy(first)
        changed["a2a"]["tasks"][0]["state"] = "completed"
        changed["a2a"]["requests"] = [{**changed["a2a"]["requests"][0], "response_id": "resp_2"}]
        packet = packet_for(changed, state, state["revision"])
        self.assertEqual(packet["mode"], "delta")
        self.assertEqual(packet["removed"]["requests"], ["resp_1"])
        merged = apply_packet(state, packet)
        self.assertEqual(merged["snapshot"], changed)
        self.assertEqual(altium.project(merged["snapshot"]), altium.project(changed))
        with self.assertRaisesRegex(ValueError, "base mismatch"):
            apply_packet(merged, packet)
        resync = packet_for(changed, merged, state["revision"])
        self.assertEqual(resync["mode"], "full")
        self.assertEqual(apply_packet(state, resync), merged)
        no_changes = packet_for(changed, merged, merged["revision"])
        self.assertTrue(all(not rows for rows in no_changes["upserts"].values()))
        self.assertEqual(apply_packet(merged, no_changes), merged)
        corrupt = copy.deepcopy(packet)
        corrupt["revision"] = "0" * 64
        with self.assertRaisesRegex(ValueError, "checksum mismatch"):
            apply_packet(state, corrupt)
        for invalid in [None, [], {"schema": "altium-sync-v1", "mode": "full"}]:
            with self.assertRaises(ValueError):
                apply_packet(state, invalid)


if __name__ == "__main__":
    unittest.main()
