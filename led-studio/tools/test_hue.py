"""Run with python led-studio/tools/test_hue.py. No network or real bridge keys."""
import importlib.util
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import hue


class Pairing(unittest.TestCase):
    def setUp(self):
        self.ip = "127.0.0.1"
        self.opener = Mock()
        for attr, value in (("_opener", self.opener), ("HTTPS_PORT", 9443)):
            change = patch.object(hue, attr, value)
            change.start()
            self.addCleanup(change.stop)

    def test_bridge_info_without_http(self):
        self.opener.open.return_value = io.BytesIO(b'{"bridgeid":"local","name":"Garden"}')
        self.assertEqual(hue.bridge_info(self.ip)["name"], "Garden")
        self.opener.open.assert_called_once_with("https://127.0.0.1:9443/api/0/config", timeout=4)

    def test_pair_posts_directly_before_and_after_button(self):
        self.opener.open.side_effect = [
            io.BytesIO(b'[{"error":{"type":101,"description":"link button not pressed"}}]'),
            io.BytesIO(b'[{"success":{"username":"app","clientkey":"stream"}}]'),
        ]
        self.assertIsNone(hue.pair(self.ip))
        self.assertEqual(hue.pair(self.ip), {"key": "app", "client_key": "stream"})
        self.assertEqual(self.opener.open.call_count, 2)
        for args, kwargs in self.opener.open.call_args_list:
            request = args[0]
            self.assertEqual(request.full_url, "https://127.0.0.1:9443/api")
            self.assertEqual(request.get_method(), "POST")
            self.assertEqual(json.loads(request.data), {"devicetype": hue.APP_NAME, "generateclientkey": True})

    def test_no_downgrade_on_error(self):
        self.opener.open.side_effect = OSError("no TLS connection")
        with self.assertRaises(hue.HueError):
            hue.pair(self.ip)
        self.assertEqual(self.opener.open.call_count, 1)


class Ownership(unittest.TestCase):
    def setUp(self):
        self.bridge = Mock(ip="127.0.0.1")
        self.bridge.application_id.return_value = "studio"
        self.bridge.put_back.return_value = []
        self.before = {"lamp": {"on": {"on": True}}}
        sleep = patch.object(hue.time, "sleep")
        sleep.start()
        self.addCleanup(sleep.stop)

    def test_unconfirmed_status_keeps_settings_without_touching_lights(self):
        for status in [hue.HueError("unavailable"), (True, None), (True, "")]:
            with self.subTest(status=status):
                self.bridge.area_status.side_effect = [status, status]
                self.assertEqual(hue.release(self.bridge, "area", self.before), ["lamp"])
                self.bridge.stop.assert_not_called()
                self.bridge.put_back.assert_not_called()

    def test_owner_changes(self):
        self.bridge.area_status.return_value = True, "other"
        self.assertEqual(hue.release(self.bridge, "area", self.before), [])
        self.bridge.stop.assert_not_called()
        self.bridge.put_back.assert_not_called()
        self.bridge.area_status.side_effect = [(True, "studio"), (True, "other")]
        self.assertEqual(hue.release(self.bridge, "area", self.before, "studio"), [])
        self.bridge.stop.assert_called_once_with("area")
        self.bridge.put_back.assert_not_called()

    def test_transient_error_then_confirmed_owner(self):
        self.bridge.area_status.side_effect = [hue.HueError("busy"), (True, "studio"), (False, None)]
        self.assertEqual(hue.release(self.bridge, "area", self.before), [])
        self.bridge.stop.assert_called_once_with("area")
        self.bridge.put_back.assert_called_once_with(self.before)

    def test_idle_area_restores_without_stop(self):
        self.bridge.area_status.return_value = False, None
        hue.release(self.bridge, "area", self.before)
        self.bridge.stop.assert_not_called()
        self.bridge.put_back.assert_called_once_with(self.before)

    def test_stop_failure_defers_handback(self):
        self.bridge.area_status.return_value = True, "studio"
        self.bridge.stop.side_effect = hue.HueError("busy")
        self.assertEqual(hue.release(self.bridge, "area", self.before), ["lamp"])
        self.bridge.stop.assert_called_once_with("area")
        self.bridge.put_back.assert_not_called()

    def test_unknown_active_owner_blocks_start(self):
        self.bridge.area_status.return_value = True, None
        with self.assertRaises(hue.HueError):
            hue.Stream(self.bridge, "area")
        self.bridge.start.assert_not_called()

    def test_failed_handshake_does_not_stop_a_new_owner(self):
        self.bridge.area_status.side_effect = [(False, None), (True, "other")]
        self.bridge.client_key = "11"
        with patch.object(hue.dtls_psk, "Connection", side_effect=OSError()), self.assertRaises(hue.HueError):
            hue.Stream(self.bridge, "area", self.before)
        self.bridge.stop.assert_not_called()


class Recovery(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        folder = Path(temp.name)
        spec = importlib.util.spec_from_file_location("hue_scene", Path(hue.__file__).with_name("engine.py"))
        engine = self.engine = importlib.util.module_from_spec(spec)
        engine.SCENE = dict(id="test", data=temp.name, config=str(folder / "config.json"), layout=str(folder / "layout.json"))
        spec.loader.exec_module(engine)
        self.addCleanup(engine.POOL.shutdown)
        self.area = engine.HueArea("Garden", "127.0.0.1#test", 2)
        self.bridge = Mock()
        self.area._bridge = lambda: self.bridge
        self.settings = {"lamp": {"on": {"on": True}}}

    def test_deferred_retry_does_not_restart_deadline(self):
        self.area._write_kept(self.settings, left=100)
        with patch.object(self.engine.time, "time", return_value=200):
            with patch.object(hue, "release", side_effect=hue.HueError("unavailable")):
                self.area.put_back_after_a_crash()
            self.bridge.light_states.return_value = {"lamp": {}, "other": {}}
            with patch.object(hue, "Stream", side_effect=hue.HueError("busy")), self.assertRaises(self.engine.ControllerError):
                self.area.go_live()
            self.assertEqual(self.area._read_kept(), self.settings)
            self.assertEqual(self.area.left, 100)
        with patch.object(self.engine.time, "time", return_value=101 + self.area.KEPT_FOR):
            self.assertIsNone(self.area._read_kept())

    def test_first_close_error_starts_deadline(self):
        self.area.stream = Mock(before=self.settings)
        self.area.stream.close.side_effect = hue.HueError("bridge unavailable")
        with patch.object(self.engine.time, "time", return_value=300):
            self.area.end_live()
            self.assertEqual(self.area._read_kept(), self.settings)
            self.assertEqual(self.area.left, 300)

    def test_takeover_during_reconnect_cancels_retries_and_old_restoration(self):
        idle, other = (False, None), (True, "other")
        for stage in ("before start", "start refused", "handshake", "unknown owner"):
            with self.subTest(stage=stage):
                bridge = self.bridge = Mock(client_key="11")
                bridge.application_id.return_value = "studio"
                bridge.light_states.return_value = {"lamp": {"on": {"on": False}}}
                # The first poll sees an idle bridge. Ownership can change at
                # any point between that poll and opening the new connection.
                unknown = stage == "unknown owner"
                answers = [idle, (True, None) if unknown else other]
                if stage in ("start refused", "handshake"):
                    answers.insert(1, idle)
                if stage == "start refused":
                    bridge.start.side_effect = hue.HueError("busy")
                bridge.area_status.side_effect = answers
                self.area._write_kept(self.settings)
                self.area.stream = Mock(bridge=bridge, app_id="studio")
                self.assertTrue(self.area.check_stream())
                with patch.object(hue.dtls_psk, "Connection", side_effect=OSError()), self.assertRaises(self.engine.ControllerError):
                    self.area.go_live()
                self.assertEqual(self.area.check_stream(), unknown)
                self.assertEqual(self.area.released, not unknown)
                self.assertEqual(self.area._read_kept(), self.settings if unknown else None)
                if not unknown:
                    self.area.end_live()
                    self.assertFalse(self.area.down)
                bridge.stop.assert_not_called()
                bridge.put_back.assert_not_called()


if __name__ == "__main__":
    unittest.main()
