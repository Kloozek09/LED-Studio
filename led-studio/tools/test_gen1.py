"""Twinkly setup, session, layout and frame regression tests. No network or actual configuration."""
import base64
import importlib.util
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch
from urllib.error import HTTPError

STUDIO = Path(__file__).resolve().parents[1]
TOKEN = base64.b64encode(b"12345678").decode()


class Gen1(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name)
        spec = importlib.util.spec_from_file_location("gen1_scene", STUDIO / "engine.py")
        e = self.e = importlib.util.module_from_spec(spec)
        e.SCENE = dict(id="tree", name=lambda: "Tree", data=str(root), used_by=lambda ip: None,
                       config=str(root / "config.json"), layout=str(root / "layout.json"))
        with patch.object(sys, "path", [str(STUDIO), *sys.path]):
            spec.loader.exec_module(e)
        self.addCleanup(e.POOL.shutdown)
        e.OPENER = self
        self.clock = 1000.0
        e.time = Mock(wraps=e.time, monotonic=lambda: self.clock, sleep=self.advance)
        self.ip = "127.0.0.2"
        self.calls = []
        self.info = dict(device_name="Tree", product_code="PT600W01P09", hardware_version=9,
                         fw_family="D", number_of_led=210, led_profile="RGB")
        self.answers = {"gestalt": self.info, "fw/version": {"version": "2.3.8"},
                        "login": {"authentication_token": TOKEN}, "verify": {}, "led/mode": {"mode": "rt"},
                        "led/layout/full": 404, "led/out/brightness": {"value": 80}, "summary": {}, "movies": {},
                        "led/config": {"strings": [{"first_led_id": i, "length": 70} for i in (0, 70, 140)]}}

    def advance(self, seconds):
        self.clock += seconds

    def open(self, req, timeout):
        path = req.selector.split("/xled/v1/")[1]
        self.calls.append((path, self.clock))
        expected = None if path in ("gestalt", "fw/version", "login") else TOKEN
        self.assertEqual(req.get_header("X-auth-token"), expected)
        answer = self.answers[path]
        if isinstance(answer, list):
            answer = answer.pop(0)
        if isinstance(answer, int):
            raise HTTPError(req.full_url, answer, "test reply", {}, None)
        return io.BytesIO(json.dumps({"code": 1000, **answer}).encode())

    def read(self):
        return self.e.setup_read([self.ip])

    def saved(self):
        self.e.setup_save(self.read())
        return self.e.CONTROLLERS[0]

    def paths(self):
        return [p for p, _ in self.calls]

    def test_first_setup_and_reload(self):
        data = self.read()
        self.assertTrue(data["report"][0]["placeholder"])
        self.assertEqual(data["layout"]["strings"], [[0, 70], [70, 70], [140, 70]])
        self.assertEqual(len(data["layout"]["coords"]), 630)
        self.e.setup_save(data)
        current = self.e.CONTROLLERS[0]
        current.go_live()
        self.assertEqual(self.paths().count("login"), 1)
        current.status(True)
        self.assertFalse({"movies", "summary"} & set(self.paths()))
        for (_, prev), (path, now) in zip(self.calls, self.calls[1:]):
            self.assertGreaterEqual(now - prev, 0.14999, path)
        config = Path(self.e.CONFIG_PATH).read_text()
        self.assertNotIn(TOKEN, config)
        restored = self.e.controllers_in(json.loads(config))[0]
        self.assertEqual((restored.gen1, restored.rt_version, restored.token), (True, 2, None))

    def test_legacy_save_and_resave(self):
        self.answers["fw/version"] = {"version": "1.9.0"}
        self.info.pop("fw_family")
        self.info["led_profile"] = "RGBW"
        data = self.read()
        self.e.setup_save(data)
        self.assertTrue(self.e.CONTROLLERS[0].gen1)
        # Joining another device to a scene reuses the original controller without wizard metadata.
        entry = data["controllers"][0]
        entry.pop("gen1")
        entry.pop("rt_version")
        self.e.setup_save(data)
        device = self.e.CONTROLLERS[0]
        self.assertEqual((device.gen1, device.rt_version, device.bytes_per_led), (True, 1, 4))

    def test_auth_or_permission_error_never_becomes_a_map(self):
        for path, status in (("login", 403), ("verify", 401), ("led/mode", 403), ("led/layout/full", 403),
                             ("led/layout/full", 401), ("led/layout/full", 500), ("led/layout/full", {"code": 1101})):
            with self.subTest(path=path, status=status), patch.dict(self.answers, {path: status}):
                self.e.SETUP_SIGNINS.clear()
                self.calls.clear()
                with self.assertRaises(self.e.StudioError):
                    self.read()
                self.assertNotIn("led/config", self.paths())
                if path != "led/layout/full":
                    self.assertNotIn("led/layout/full", self.paths())

    def test_failed_session_renewal_during_layout_is_not_a_missing_map(self):
        self.answers["led/layout/full"] = 401
        self.answers["verify"] = [{}, 404]
        with self.assertRaisesRegex(self.e.StudioError, "verify"):
            self.read()
        self.assertNotIn("led/config", self.paths())

    def test_partial_maps_are_errors(self):
        for points in ([], [{"x": 1}], [{}] * 210, [{"y": "NaN"}] * 210):
            self.answers["led/layout/full"] = {"coordinates": points}
            with self.assertRaises(self.e.StudioError):
                self.read()

    def test_refresh_never_replaces_existing_map(self):
        self.answers["led/layout/full"] = {"source": "3d", "coordinates": [{"x": i / 210} for i in range(210)]}
        self.saved()
        original = Path(self.e.LAYOUT).read_bytes()
        self.answers["led/layout/full"] = 404
        for read in (self.e.map_refresh, self.e.studio_read_layout, self.read):
            with self.assertRaises(self.e.StudioError):
                read()
            self.assertEqual(Path(self.e.LAYOUT).read_bytes(), original)

    def test_known_protocol_survives_discovery(self):
        self.answers["fw/version"] = {"version": "1.9"}
        device = self.saved()
        for reply in (404, {}, {"version": "invalid"}):
            self.answers["fw/version"] = reply
            self.assertEqual(self.e.setup_describe(self.ip)["rtVersion"], 1)
        self.answers["fw/version"] = {"version": "2.3.8"}
        self.assertEqual(self.e.setup_describe(self.ip)["rtVersion"], 2)
        self.assertEqual(device.rt_version, 1)

    def test_generation_and_firmware_boundaries(self):
        e = self.e
        self.assertTrue(e.is_gen1_gestalt({"hardware_version": "9"}))
        self.assertFalse(e.is_gen1_gestalt({"hardware_version": 0}))
        self.assertFalse(e.is_gen1_gestalt({"hardware_version": 100}))
        self.assertEqual(e.twinkly_rt_version(self.info, "1.99.99"), 1)
        self.assertEqual(e.twinkly_rt_version(self.info, "2.0"), 2)
        modern = {"fw_family": "F", "hardware_version": 9}
        self.assertEqual(e.twinkly_rt_version(modern, "2.4.6"), 2)
        self.assertEqual(e.twinkly_rt_version(modern, "2.4.14"), 3)
        for product in ("TWPRO500WRLP", "TWPLUSCTRL23", "TWPLUSCTRLPLC21"):
            g = {"product_code": product, "hardware_version": 9}
            self.assertFalse(e.is_gen1_gestalt(g))
            self.assertEqual(e.twinkly_rt_version(g, "1.9.0"), 3)

    def test_v1_count_limit(self):
        self.answers["fw/version"] = {"version": "1.9"}
        self.info["number_of_led"] = 256
        with self.assertRaisesRegex(self.e.StudioError, "255"):
            self.read()
        c = self.e.Controller("Tree", self.ip, 256, rt_version=1, gen1=True)
        c.token = TOKEN
        sock = Mock()
        with self.assertRaises(self.e.ControllerError):
            c.send(sock, bytes(256 * 3))
        sock.sendto.assert_not_called()

    def test_mixed_scene_and_exclusions(self):
        e = self.e
        entries = [dict(ip="127.0.0.%d" % (i + 2), name="Strand", leds=count, bytes=width,
                        gen1=gen1, rt_version=ver, excluded=[[50, 74]])
                   for i, (count, width, gen1, ver) in enumerate(
                       ((255, 3, True, 1), (210, 3, True, 2), (210, 3, False, 2), (500, 4, False, 3)))]
        e.CONTROLLERS = [e.make_controller(entry) for entry in entries]
        for c in e.CONTROLLERS:
            c.token = TOKEN
            sock = Mock()
            width = c.bytes_per_led
            c.send(sock, e.output_frame(c, b"\xff" * (c.leds * width)))
            packets = [call.args[0] for call in sock.sendto.call_args_list]
            for i, p in enumerate(packets):
                self.assertEqual(p[:9], bytes([c.rt_version]) + b"12345678")
                if c.rt_version == 3:
                    self.assertEqual(p[9:12], bytes([0, 0, i]))
                    self.assertLessEqual(len(p), 912)
                else:
                    self.assertEqual(p[9], c.leds if c.rt_version == 1 else 0)
            body = b"".join(p[12 if c.rt_version == 3 else 10:] for p in packets)
            self.assertEqual(body, b"\xff" * (49 * width) + bytes(25 * width) + b"\xff" * ((c.leds - 74) * width))

    def test_cache_expiry_controls_and_flash(self):
        device = self.saved()
        self.calls.clear()
        device.status(True)
        device.status(True)
        self.assertEqual(self.paths(), ["led/mode", "led/out/brightness"])
        self.advance(5)
        device.status(True)
        self.assertEqual(len(self.calls), 4)
        device.set_brightness(10)
        self.answers["led/out/brightness"] = {"value": 10}
        self.assertEqual(device.status(True)["brightness"]["value"], 10)
        self.e.MAPPING.update(kind="flash", thread=Mock(is_alive=lambda: True), controllers=(device,))
        device._status_cache = None
        self.calls.clear()
        self.assertEqual(device.status(True)["mode"]["mode"], "rt")
        device.check()
        self.assertEqual(self.calls, [])

    def test_gen1_expired_session(self):
        device = self.saved()
        self.calls.clear()
        self.answers["led/mode"] = [401, {"mode": "rt"}]
        device.go_live()
        self.assertEqual(self.paths(), ["led/mode", "login", "verify", "led/mode"])
        self.advance(601)
        self.calls.clear()
        self.answers["led/mode"] = {"mode": "rt"}
        device.go_live()
        self.assertEqual(self.paths(), ["login", "verify", "led/mode"])

    def test_ordinary_gen2_uses_real_map_only(self):
        self.info.update(fw_family="F", hardware_version=200, product_code="TWS600STP", led_profile="RGBW")
        self.answers["fw/version"] = {"version": "2.8.0"}
        with self.assertRaisesRegex(self.e.StudioError, "404|no stored map"):
            self.read()
        self.answers["led/layout/full"] = {"coordinates": [{"x": 0}] * 210}
        device = self.saved()
        self.assertEqual((device.rt_version, device.bytes_per_led), (3, 4))
        entry = self.e.CONFIG["controllers"][0]
        self.assertNotIn("gen1", entry)
        self.assertNotIn("rt_version", entry)


if __name__ == "__main__":
    unittest.main()
