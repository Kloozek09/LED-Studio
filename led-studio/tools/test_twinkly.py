"""Run with python led-studio/tools/test_twinkly.py. No sockets or real scene files."""
import base64
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import secrets
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch
from urllib.error import HTTPError


class TwinklyTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        folder = Path(__file__).resolve().parents[1]
        tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(tmp.cleanup)
        spec = importlib.util.spec_from_file_location("test_scene", folder / "engine.py")
        scene = cls.scene = importlib.util.module_from_spec(spec)
        scene.SCENE = dict(data=tmp.name, config=str(Path(tmp.name) / "config.json"),
                           layout=str(Path(tmp.name) / "layout.json"), name=lambda: "Test",
                           used_by=lambda ip: None)
        sys.path.insert(0, str(folder))
        try:
            spec.loader.exec_module(scene)
        finally:
            sys.path.pop(0)
        cls.addClassCleanup(scene.POOL.shutdown)
        cls.addClassCleanup(scene.logbook.STATE.update, scene.logbook.STATE.copy())
        scene.logbook.STATE["detail"] = True

    def setUp(self):
        self.scene.SETUP_SIGNINS.clear()
        self.device = self.scene.setup_controller("127.0.0.2")
        self.scene.OPENER = self
        self.connection = Mock()
        self.scene.HTTPConnection = self.connection
        self.calls, self.log, self.private = [], [], []
        self.scene.SCENE["log"] = lambda line, *args: self.log.append(line)
        self.fail = {}
        self.session = None

    def open(self, req, timeout):
        path = req.selector.split("/xled/v1/")[1]
        self.calls.append(path)
        header = req.get_header("X-auth-token")
        reply = {"code": 1000}
        if path in ("login", "gestalt"):
            self.assertIsNone(header)
        else:
            self.assertIsNotNone(self.session)
            self.assertEqual(header, self.session)
        if path == "gestalt":
            reply.update(number_of_led=1, product_code="TWPRO500WRLP")
        elif path == "login":
            self.assertFalse(self.device.ready())
            challenge = json.loads(req.data)["challenge"]
            self.assertEqual(len(base64.b64decode(challenge)), 32)
            self.session = base64.b64encode(secrets.token_bytes(8)).decode()
            self.response = secrets.token_hex(20)
            self.private.extend([challenge, self.session, self.response])
            reply.update(authentication_token=self.session, **{"challenge-response": self.response})
        elif path == "verify":
            self.assertFalse(self.device.ready())
            if req.data == b"":
                self.assertEqual(req.get_header("Content-type"), "application/json")
            else:
                self.assertEqual(json.loads(req.data)["challenge-response"], self.response)
                if self.fail.get("jsonVerify"):
                    raise HTTPError(req.full_url, 401, "refused", {}, None)
        elif path == "led/layout/full":
            reply["coordinates"] = [{"x": 1}]
        failure = self.fail.get(path)
        if isinstance(failure, int):
            raise HTTPError(req.full_url, failure, "refused", {}, None)
        if failure:
            reply.update(failure)
        return io.BytesIO(json.dumps(reply).encode())

    def tearDown(self):
        for value in self.private:
            self.assertNotIn(value, "\n".join(self.log))

    def read(self):
        return self.scene.setup_read([self.device.ip])

    def test_login_refusal_does_not_attempt_map(self):
        self.fail["login"] = 401
        with self.assertRaisesRegex(self.scene.StudioError, "login .*401"):
            self.read()
        self.assertEqual(self.calls, ["gestalt", "login"])
        self.assertFalse(self.device.ready())

    def test_rejected_verify_then_retry(self):
        for failure in (401, {"code": 1101}):
            with self.subTest(failure=failure):
                self.device.token = None
                self.fail["verify"] = failure
                self.calls.clear()
                with self.assertRaisesRegex(self.scene.StudioError, "verify"):
                    self.read()
                self.assertEqual(self.calls, ["gestalt", "login", "verify"])
                self.assertFalse(self.device.ready())
                self.fail.clear()
                self.assertEqual(self.read()["layout"]["ledCount"], 1)
                self.assertTrue(self.device.ready())

    def test_invalid_login_data(self):
        for invalid in (None, "", "a", "bad\r\nheader", "YQ=="):
            with self.subTest(invalid=invalid):
                self.fail["login"] = {"authentication_token": invalid}
                with self.assertRaisesRegex(self.scene.StudioError, "login"):
                    self.read()
                self.assertFalse(self.device.ready())
        self.assertNotIn("verify", self.calls)

    def test_reuse_session_without_sending_it_to_gestalt(self):
        self.read()
        self.calls.clear()
        self.read()
        self.assertEqual(self.calls, ["gestalt", "summary", "led/layout/full", "led/config"])

    def test_failed_renewal_during_map_read(self):
        self.read()
        self.calls.clear()
        self.fail.update({"led/layout/full": 401, "verify": 403})
        with self.assertRaisesRegex(self.scene.StudioError, "verify .*403"):
            self.read()
        self.assertEqual(self.calls, ["gestalt", "summary", "led/layout/full", "login", "verify"])
        self.assertFalse(self.device.ready())

    def test_retry_once_then_drop_rejected_session(self):
        self.fail["summary"] = 401
        with self.assertRaisesRegex(self.scene.ControllerError, "summary .*401"):
            self.device.call("GET", "summary")
        self.assertEqual(self.calls, ["login", "verify", "summary"] * 2)
        self.assertFalse(self.device.ready())
        self.assertEqual(self.read()["layout"]["ledCount"], 1)

    def test_failed_live_renewal_stops_frames_until_verified(self):
        self.device.go_live()
        self.assertTrue(self.device.ready())
        self.fail["verify"] = 401
        with self.assertRaises(self.scene.SignInError):
            self.device.go_live()
        self.assertFalse(self.device.ready())
        self.device.send(None, bytes(4))  # no socket should be used
        self.fail.clear()
        self.device.live_mode()
        self.assertTrue(self.device.ready())

    def test_v2_opening_message(self):
        data = self.scene.secure.twinkly_start()
        self.assertEqual(len(data), 566)
        self.assertEqual(data[:2], b"\x0a\x08")
        self.assertEqual(data[10:13], b"\x12\xa6\x02")
        self.assertEqual(data[307:310], b"\x1a\x80\x02")
        public = data[13:307]
        self.assertEqual(public[:33], bytes.fromhex("30820122300d06092a864886f70d01010105000382010f003082010a0282010100"))
        self.assertEqual(public[-5:], bytes.fromhex("0203010001"))
        n = int.from_bytes(public[33:289], "big")
        signed = pow(int.from_bytes(data[310:], "big"), 65537, n).to_bytes(256, "big")
        digest = hashlib.sha256(data[2:10]).digest()
        self.assertEqual(signed, b"\x00\x01" + b"\xff"*202 + b"\x00" +
                         bytes.fromhex("3031300d060960864801650304020105000420") + digest)

    def test_temporary_signing_key_is_separate_from_https(self):
        secure = self.scene.secure
        with tempfile.TemporaryDirectory() as folder, patch.object(secure, "addresses", return_value=[]), \
                patch.object(secure, "main_address", return_value=None):
            self.assertTrue(secure.context(folder)[2])
            files = {p: p.read_bytes() for p in Path(folder).iterdir()}
            first, second = secure.twinkly_start(), secure.twinkly_start()
            self.assertNotEqual(first[13:307], second[13:307])
            self.assertFalse(secure.context(folder)[2])
            self.assertEqual(files, {p: p.read_bytes() for p in Path(folder).iterdir()})

    def test_reply_shape_excludes_values_and_rejects_truncation(self):
        shape = self.scene.pro_reply_shape
        self.assertEqual(shape(b"\x08\x7f\x12\x06secret\x1a\x80\x01" + bytes(128)), ", byte field lengths 2=6, 3=128")
        for raw in (b"", b"\x12\x06abc", b"\x12\x80", b"\xff"*40, b"\x12\x00"*17, b"\x00\x00"):
            self.assertEqual(shape(raw), "")

    def test_no_v2_on_discovery_working_sessions_or_other_products(self):
        self.fail["login"] = 401
        self.scene.setup_describe(self.device.ip)
        with self.assertRaises(self.scene.StudioError):
            self.read()                              # no wizard test requested
        for product in ("TWPLUSCTRL23", "TWPLUSCTRLPLC21", "TWS600STP"):
            self.fail["gestalt"] = {"product_code": product}
            with self.assertRaises(self.scene.StudioError):
                self.scene.setup_read([self.device.ip], test_pro=True)
        self.fail.clear()
        self.fail["gestalt"] = {"compatibility_mode": "disabled"}
        self.assertEqual(self.scene.setup_read([self.device.ip], test_pro=True)["layout"]["ledCount"], 1)
        self.connection.assert_not_called()

    def test_pro_accepts_only_empty_verify(self):
        self.fail["jsonVerify"] = True
        result = self.scene.setup_read([self.device.ip], test_pro=True)
        self.assertEqual(self.calls, ["gestalt", "login", "verify", "login", "verify",
                                     "summary", "led/layout/full", "led/config"])
        self.assertNotEqual(self.private[0], self.private[3])
        self.assertTrue(self.device.ready())
        self.connection.assert_not_called()
        controllers, _, _ = self.scene.setup_parts(result)
        self.assertTrue(controllers[0]["emptyVerify"])
        self.device = self.scene.make_controller(controllers[0])
        self.assertFalse(self.device.ready())
        self.calls.clear()
        self.device.go_live()
        self.assertEqual(self.calls, ["login", "verify", "led/mode"])

    def test_other_models_keep_normal_verification(self):
        self.fail = {"jsonVerify": True, "gestalt": {"product_code": "TWPLUSCTRL23"}}
        with self.assertRaisesRegex(self.scene.StudioError, "verify .*401"):
            self.scene.setup_read([self.device.ip], test_pro=True)
        self.assertEqual(self.calls, ["gestalt", "login", "verify"])
        self.assertFalse(self.device.ready())
        self.connection.assert_not_called()

    def test_no_v2_on_existing_scene_group_or_unrelated_error(self):
        self.fail["login"] = 401
        with patch.dict(self.scene.SCENE, used_by=lambda ip: "Already set up"):
            with self.assertRaises(self.scene.StudioError):
                self.scene.setup_read([self.device.ip], test_pro=True)
        with self.assertRaises(self.scene.StudioError):
            self.scene.setup_read([self.device.ip, "127.0.0.3"], test_pro=True)
        self.fail["login"] = 500
        with self.assertRaises(self.scene.StudioError):
            self.scene.setup_read([self.device.ip], test_pro=True)
        self.connection.assert_not_called()

    def test_v2_reply_cannot_be_used_as_a_session(self):
        conn = self.connection.return_value
        self.private.extend(["test-body", "private-reply", "private-type"])
        for step, refusal, result in [("login", 401, 200), ("verify", 403, 401), ("login", 401, 404)]:
            with self.subTest(step=step, result=result):
                conn.reset_mock()
                self.fail = {step: refusal, "gestalt": {"compatibility_mode": "disabled"}}
                fw = io.BytesIO(b'{"version":"2.9.0"}')
                fw.status = 200
                answer = io.BytesIO(b"private-reply")
                answer.status, answer.headers = result, Mock()
                answer.headers.get_content_type.return_value = "private-type"
                conn.getresponse.side_effect = [fw, answer]
                with patch.object(self.scene.secure, "twinkly_start", return_value=b"test-body"):
                    with self.assertRaisesRegex(self.scene.StudioError, "%s .*%d.*v2 .*HTTP %d" % (step, refusal, result)):
                        self.scene.setup_read([self.device.ip], test_pro=True)
                self.assertEqual(conn.request.call_count, 2)
                conn.request.assert_called_with("POST", "/xled/v2/security/handshake/start", b"test-body",
                                                {"Content-Type": "application/x-protobuf"})
                self.assertFalse(self.device.ready())
                self.assertNotIn("led/layout/full", self.calls)
                self.assertTrue(any("firmware 2.9.0, Compatibility Mode disabled" in s for s in self.log))

    def test_v2_timeout_preserves_original_error(self):
        self.fail["login"] = 401
        self.private.append("sensitive details")
        conn = self.connection.return_value
        conn.getresponse.side_effect = TimeoutError("sensitive details")
        with patch.object(self.scene.secure, "twinkly_start", return_value=b"test"):
            with self.assertRaisesRegex(self.scene.StudioError, "login .*401.*v2 .*did not complete"):
                self.scene.setup_read([self.device.ip], test_pro=True)
        self.assertEqual(conn.request.call_count, 2)
        self.assertFalse(self.device.ready())


if __name__ == "__main__":
    unittest.main()
