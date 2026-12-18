"""Send simulated Studio requests through the engine without touching any lights."""

import unittest
from unittest.mock import Mock

import test_setup_safety as fixture


class Preview(unittest.TestCase):
    scene = fixture.SetupSafety.scene

    def setUp(self):
        fixture.SetupSafety.setUp(self)
        self.server.save_setup(self.left, fixture.group(fixture.A, n=2))
        e = self.e
        e.borrow_tree = Mock()
        e.STREAMER = Mock(current=None, error="")
        e.STREAMER.alive.return_value = True

        def play(uid=None):
            e.STREAMER.current = uid
            return []

        e.STREAMER.play.side_effect = play
        e.return_tree = Mock(side_effect=play)

    def request(self, path, session, mark=None):
        e = self.e
        h = object.__new__(e.Handler)
        h.command, h.path = "POST", "/studio/api/tree/" + path
        h.headers = {"X-Scene": "main", "X-Map-Mark": mark or e.map_mark(), "X-Preview-Session": session}
        h.body_read = bytes(8)
        h._send = Mock()
        h.studio_write()
        return h._send.call_args.args[:2]

    def test_stop_that_overtook_initial_upload(self):
        self.request("stop", "first")
        self.assertNotEqual(self.request("preview", "first")[0], 200)
        with self.assertRaises(self.e.MapChanged):
            self.request("preview", "second", mark="old")
        self.e.borrow_tree.assert_not_called()

    def test_beat_stop_and_upload_belong_to_one_preview(self):
        self.assertEqual(self.request("preview", "first")[0], 200)
        self.assertTrue(self.request("beat", "first")[1]["running"])
        self.assertEqual(self.request("preview?update=1", "first")[0], 200)
        beat = self.e.PREVIEW["beat"]
        self.assertFalse(self.request("beat", "other")[1]["running"])
        self.assertEqual(self.e.PREVIEW["beat"], beat)
        self.assertNotEqual(self.request("preview", "other")[0], 200)
        self.request("stop", "other")
        self.e.return_tree.assert_not_called()
        self.request("stop", "first")
        self.assertEqual(self.request("preview", "second")[0], 200)
        self.request("stop", "first")
        self.assertTrue(self.request("beat", "second")[1]["running"])
        self.e.return_tree.assert_called_once()
        self.e.PREVIEW["beat"] = 0
        self.e.studio_watch()
        self.assertFalse(self.request("beat", "second")[1]["running"])
        self.assertNotEqual(self.request("preview?update=1", "second")[0], 200)

    def test_late_update_cannot_take_the_lights_back(self):
        self.assertEqual(self.request("preview", "first")[0], 200)
        self.e.STREAMER.current = "playlist"
        self.assertNotEqual(self.request("preview?update=1", "first")[0], 200)
        self.request("stop", "first")
        self.e.return_tree.assert_not_called()
        self.assertEqual(self.e.STREAMER.current, "playlist")
