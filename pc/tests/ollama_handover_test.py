"""The hub hands the Ollama server it started over to Ollama's own app (pc/hub.py).

Stand-ins replace the server process and Windows' task list, so no real Ollama is started or stopped:

    python pc/tests/ollama_handover_test.py
"""
import subprocess
import sys
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import hub  # noqa: E402


class FakeServer:
    """Stands in for the `ollama serve` process the hub starts."""

    def __init__(self):
        self.pid, self.stopped, self.terminated = 4242, False, False

    def poll(self):
        return 0 if self.stopped else None

    def terminate(self):
        self.stopped = self.terminated = True

    def kill(self):
        self.stopped = True

    def wait(self, timeout=None):
        if not self.stopped:
            raise subprocess.TimeoutExpired("ollama", timeout)
        return 0


class HandOverTests(unittest.TestCase):
    def setUp(self):
        self.app_running, self.logged, self.taskkills = False, [], []
        self.server = FakeServer()
        for name, value in (("log", self.logged.append), ("ollama_app_running", lambda: self.app_running),
                            ("ollama_process", None), ("ollama_launched", 0.0), ("OLLAMA_WATCH", .01)):
            patcher = patch.object(hub, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def taskkill(self, args, **_kwargs):
        self.taskkills.append(args)
        self.server.stopped = True  # taskkill /T /F ends the server and its runner
        return subprocess.CompletedProcess(args, 0, "", "")

    def test_nothing_to_hand_over_when_the_hub_started_no_server(self):
        self.app_running = True
        self.assertFalse(hub.hand_over_to_ollama_app())

    def test_the_hubs_server_keeps_running_until_the_app_appears(self):
        hub.ollama_process = self.server
        self.assertFalse(hub.hand_over_to_ollama_app())
        self.assertFalse(self.server.stopped)
        self.assertIs(hub.ollama_process, self.server)

    def test_on_windows_the_whole_server_tree_is_stopped_when_the_app_appears(self):
        hub.ollama_process, self.app_running = self.server, True
        with patch.object(hub, "WINDOWS", True), patch.object(hub.subprocess, "run", self.taskkill):
            self.assertTrue(hub.hand_over_to_ollama_app())
        self.assertEqual(self.taskkills, [["taskkill", "/PID", "4242", "/T", "/F"]])
        self.assertIsNone(hub.ollama_process)
        self.assertIn("the app's takes over", self.logged[-1])

    def test_elsewhere_the_server_is_terminated(self):
        hub.ollama_process, self.app_running = self.server, True
        with patch.object(hub, "WINDOWS", False):
            self.assertTrue(hub.hand_over_to_ollama_app())
        self.assertTrue(self.server.terminated)

    def test_a_server_that_stopped_by_itself_is_forgotten(self):
        hub.ollama_process, self.app_running = self.server, True
        self.server.stopped = True
        self.assertFalse(hub.hand_over_to_ollama_app())
        self.assertIsNone(hub.ollama_process)

    def test_started_at_login_then_handed_over_once_the_updated_app_returns(self):
        # 9 Dec 2026: Ollama's app was updating itself after login, so the hub started its own server.
        with patch.object(hub, "WINDOWS", True), patch.object(hub.subprocess, "run", self.taskkill), \
                patch.object(hub, "ollama_command", lambda: ["ollama", "serve"]), \
                patch.object(hub.subprocess, "Popen", lambda *a, **k: self.server):
            self.assertTrue(hub.start_ollama())
            self.assertIs(hub.ollama_process, self.server)
            watcher, = [t for t in threading.enumerate() if t.name == "ollama-watch"]
            time.sleep(.05)
            self.assertFalse(self.server.stopped)  # no app yet: the hub's server serves the phone
            self.app_running = True  # the updated app starts
            watcher.join(2)
        self.assertFalse(watcher.is_alive())
        self.assertTrue(self.server.stopped)
        self.assertIsNone(hub.ollama_process)
        self.assertEqual(len(self.taskkills), 1)
        self.assertIn("the app's takes over", self.logged[-1])


if __name__ == "__main__":
    unittest.main()
