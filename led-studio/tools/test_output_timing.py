"""Physical frame accounting and model limits, with a fake clock and no network."""
import base64
import importlib.util
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch


class Socket:
    def __init__(self, fail_at=None):
        self.packets, self.fail_at = [], fail_at

    def sendto(self, packet, address):
        if len(self.packets) == self.fail_at:
            raise OSError("test link down")
        self.packets.append((packet, address))
        return len(packet)


class OutputTiming(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        studio = Path(__file__).resolve().parents[1]
        tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(tmp.cleanup)
        spec = importlib.util.spec_from_file_location("test_output", studio / "engine.py")
        scene = cls.e = importlib.util.module_from_spec(spec)
        scene.SCENE = dict(data=tmp.name, config=str(Path(tmp.name) / "config.json"),
                           layout=str(Path(tmp.name) / "layout.json"), name=lambda: "Test")
        with patch.object(sys, "path", [str(studio), *sys.path]):
            spec.loader.exec_module(scene)
        cls.addClassCleanup(scene.POOL.shutdown)

    def test_twinkly_full_frame_and_partial_send(self):
        for version, count in [(1, 200), (2, 600), (3, 600)]:
            with self.subTest(version=version):
                light = self.e.Controller("String", "127.0.0.2", count, 4, rt_version=version)
                block = bytes([10, 20, 30, 40]) * count
                sock = Socket()
                self.assertEqual(light.send(sock, block), "skipped")
                self.assertFalse(sock.packets)
                light.token = base64.b64encode(bytes(8))
                self.assertEqual(light.send(sock, block), "sent")
                self.assertEqual(len(sock.packets), 3 if version == 3 else 1)
                header = 12 if version == 3 else 10
                self.assertEqual(b"".join(p[header:] for p, _ in sock.packets), block)
                failed = Socket(fail_at=1 if version == 3 else 0)
                self.assertEqual(light.send(failed, block), "error")
                self.assertEqual(len(failed.packets), failed.fail_at)

    def test_twinkly_next_frame_restarts_at_fragment_zero(self):
        light = self.e.Controller("String", "127.0.0.2", 600, 3)
        light.token = base64.b64encode(bytes(8))
        sock = Socket(fail_at=1)
        self.assertEqual(light.send(sock, bytes(1800)), "error")
        sock.fail_at = None
        frame = bytes([10, 20, 30]) * 600
        self.assertEqual(light.send(sock, frame), "sent")
        self.assertEqual([packet[11] for packet, _ in sock.packets], [0, 0, 1])
        self.assertEqual(b"".join(p[12:] for p, _ in sock.packets[1:]), frame)

    def test_hue_disconnect_marks_stream_for_recovery(self):
        area = self.e.HueArea("Area", "127.0.0.2#area", 1)
        area.level = 0.5
        block = bytes([10, 20, 30])
        self.assertEqual(area.send(None, block), "skipped")
        stream = area.stream = Mock()
        self.assertEqual(area.send(None, block), "sent")
        stream.send.assert_called_once_with([(0, 5, 10, 15)])
        stream.send.side_effect = OSError("test link down")
        self.assertEqual(area.send(None, block), "error")
        self.assertIs(area.broken, stream)
        self.assertTrue(area.down)
        self.assertEqual(area.send(None, block), "skipped")

    def test_govee_reports_existing_model_limits(self):
        for model, gap in [("H7076", 0.083), ("", 0.045)]:
            with self.subTest(model=model), patch.object(self.e, "time") as clock:
                light = self.e.GoveeLight("Light", "127.0.0.2", 36, model)
                sock, block = Socket(), bytes(108)
                self.assertEqual(light.send(sock, block), "skipped")
                light.live, light.level = True, 1
                clock.monotonic.side_effect = [1, 1 + gap - 0.001, 1 + gap + 0.001, 2]
                self.assertEqual(light.send(sock, block), "sent")
                self.assertEqual(light.send(sock, block), "limited")
                self.assertEqual(light.send(sock, block), "sent")
                self.assertEqual(len(sock.packets), 2)
                self.assertEqual(light.send(Socket(fail_at=0), block), "error")


if __name__ == "__main__":
    unittest.main()
