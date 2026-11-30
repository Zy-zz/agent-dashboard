"""Account quota must not inherit another account's rollout or stale cache."""
import io
import json
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

import codex_quota as quota


class AccountQuotaCheck(unittest.TestCase):
    def test_account_api_replaces_old_rollout_value_and_preserves_zero_usage(self):
        replies = [
            {"id": 1, "result": {}},
            {"id": 2, "result": {"rateLimits": {"planType": "pro", "primary": {
                "usedPercent": 0, "windowDurationMins": 10080, "resetsAt": 1796618532}}}},
        ]
        process = Mock(stdin=io.StringIO(), stdout=io.StringIO("".join(json.dumps(row)+"\n" for row in replies)))
        old = {"primary": {"used_percent": 96, "window_minutes": 10080}, "plan_type": "prolite"}
        output = io.StringIO()
        with patch("subprocess.Popen", return_value=process), patch("sys.stdout", output):
            exec(quota.ACCOUNT_QUOTA_PROBE, {"json": json, "out": {"rate_limits": old, "sessions": {}},
                                             "ACCOUNT_CODEX": "fixture-codex"})
        response = json.loads(output.getvalue())
        value = quota.extract_weekly_quota(response["rate_limits"], response["timestamp"])
        self.assertEqual((value["remaining_percent"], value["plan_type"]), (100, "pro"))
        self.assertTrue(process.terminate.called)

    def test_api_failure_never_falls_back_to_rollout_or_cached_old_account(self):
        output = io.StringIO()
        with patch("subprocess.Popen", side_effect=OSError("fixture failure")), patch("sys.stdout", output):
            exec(quota.ACCOUNT_QUOTA_PROBE, {"json": json, "out": {"rate_limits": {"old": True}, "sessions": {}},
                                             "ACCOUNT_CODEX": "fixture-codex"})
        self.assertNotIn("rate_limits", json.loads(output.getvalue()))
        with tempfile.TemporaryDirectory() as folder:
            targets, cache = Path(folder)/"targets.json", Path(folder)/"quota.json"
            targets.write_text(json.dumps([{"host": "fixture", "quota_source": "account_api"}]))
            quota.publish_quota_cache(cache, {"fixture": {"used_percent": 96, "remaining_percent": 4,
                                                        "window_minutes": 10080}})
            with patch("sys.argv", ["codex_quota.py", "--targets", str(targets), "--out", str(cache), "--once"]), \
                    patch.object(quota, "probe_ssh_target", return_value=("fixture", None, {})):
                quota.main()
            self.assertIsNone(quota.read_cached_quota(cache, "fixture"))


if __name__ == "__main__":
    unittest.main()
