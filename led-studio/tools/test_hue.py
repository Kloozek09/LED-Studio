"""Run with python led-studio/tools/test_hue.py. No network or real bridge keys."""
import io
import json
from pathlib import Path
import sys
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


if __name__ == "__main__":
    unittest.main()
