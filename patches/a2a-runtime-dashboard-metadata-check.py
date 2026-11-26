"""Apply the optional task-display patch to an isolated copy and smoke the real A2A input paths."""

import argparse
import importlib.util
import queue
import subprocess
import tempfile
import threading
from pathlib import Path


def load_local_runtime(path):
    spec = importlib.util.spec_from_file_location("isolated_a2a_runtime", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def check_contract(source, patch, checkout):
    original = source.read_bytes()
    with tempfile.TemporaryDirectory(prefix="dashboard-metadata-check-", dir=checkout) as scratch:
        prefix = Path(scratch)
        copy = prefix / "a2a_runtime.py"
        copy.write_bytes(original)

        def git(*args):
            subprocess.run(["git", "-C", scratch, "-c", "core.autocrlf=false", *args], check=True, capture_output=True, text=True)

        git("init", "-q")
        git("apply", "--check", str(patch))
        git("apply", str(patch))
        a2a = load_local_runtime(copy)
        runtime = a2a.Runtime.__new__(a2a.Runtime)
        governor = {"id": "governor", "role": "coordination", "endpoint": "fixture-loopback"}
        runtime.lock = threading.RLock()
        runtime.root = prefix
        runtime.cfg = {"peers": [governor]}
        runtime.sessions = {}
        runtime.mock = False
        runtime.tasks = {}
        runtime.gates = {stage: {"decision": "unknown"} for stage in a2a.STAGES}
        runtime.queues = {"governor": queue.Queue()}
        runtime.save = lambda task: None
        runtime.log = lambda *args, **kwargs: None

        def rpc(cfg, sender, target, method, params, source_task):
            assert target == "governor"
            return runtime.dispatch(governor, sender, source_task, method, params)

        a2a.rpc = rpc
        schema = next(tool["inputSchema"] for tool in a2a.TOOLS if tool["name"] == "send_task")
        assert schema["required"] == ["peer", "text"]
        assert schema["properties"]["title"]["maxLength"] == 72
        assert schema["properties"]["summary"]["maxLength"] == 200
        call = {"peer": "governor", "text": "fixture-only task"}
        legacy = a2a.call_tool({}, "operator", None, "send_task", call)
        assert "title" not in legacy["metadata"] and "summary" not in legacy["metadata"]
        named = a2a.call_tool({}, "operator", None, "send_task", {
            **call, "title": " 完善总流程看板 ", "summary": "检查调用与回调。",
        })
        assert named["metadata"]["title"] == "完善总流程看板"
        snapshot = runtime.snapshot()
        assert snapshot["tasks"][-1]["metadata"]["summary"] == "检查调用与回调。"
        assert named["status"]["state"] == "submitted"

        for bad in ["<fixture>", "line\nbreak", "a" * 73, "private key example", r"C:\fixture.txt", 1]:
            for direct in (False, True):
                try:
                    if direct:
                        msg = a2a.message("fixture-only task", metadata={"runtime": {"title": bad}})
                        runtime.dispatch(governor, "operator", None, "message/send", {"message": msg})
                    else:
                        a2a.call_tool({}, "operator", None, "send_task", {**call, "title": bad})
                except a2a.RpcError as error:
                    assert error.code == -32602
                    assert str(error) == "Dashboard title must be safe single-line text up to 72 characters"
                else:
                    raise AssertionError("unsafe dashboard metadata accepted")
        assert len(runtime.tasks) == 2
        git("apply", "--reverse", "--check", str(patch))
        git("apply", "--reverse", str(patch))
        assert copy.read_bytes() == original
    assert source.read_bytes() == original


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    args = parser.parse_args()
    directory = Path(__file__).resolve().parent
    check_contract(args.source.resolve(strict=True), directory / "a2a-runtime-dashboard-metadata.patch", directory.parent)
    print("PASS: isolated patch apply/reverse, A2A bridge schema and dispatch, legacy task, safe metadata rejection")


if __name__ == "__main__":
    main()
