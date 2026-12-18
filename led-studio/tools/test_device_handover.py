"""Ownership changes, reconnects and stale playback, with no network access."""
from concurrent.futures import Future
import json
from pathlib import Path
import threading
import unittest
from unittest.mock import Mock, patch
from urllib.error import HTTPError

import test_setup_safety as fixture


class DeviceHandover(unittest.TestCase):
    scene = fixture.SetupSafety.scene

    def setUp(self):
        fixture.SetupSafety.setUp(self)
        self.server.save_setup(self.left, fixture.group(fixture.A, fixture.B, n=2))
        self.a, self.b = self.e.CONTROLLERS
        for c in (self.a, self.b):
            c._http = Mock(side_effect=AssertionError("Unexpected device request"))
            c.send = Mock(side_effect=AssertionError("Unexpected frame"))

    def test_reused_address_is_not_controlled_or_learned(self):
        e, c = self.e, self.a
        c.hardware = e.twinkly_identity("original")
        c._http = Mock(return_value={"mac": "other"})
        with self.assertRaises(e.ControllerError):
            c.go_live()
        self.assertTrue(c.down)
        with self.assertRaises(e.ControllerError):
            c.probe()
        self.assertTrue(c.down)
        c.down = False
        e.learn_uid(c)
        self.assertFalse(c.uid)
        self.assertTrue(c.down)
        self.assertTrue(all(r.args == ("GET", "gestalt") for r in c._http.call_args_list))

    def test_find_saved_hardware_before_learning_uid(self):
        e, c = self.e, self.a
        c.hardware = e.twinkly_identity("original")
        with patch.object(e, "setup_broadcast", return_value={fixture.C}), \
                patch.object(e, "setup_ask_each", return_value=set()), patch.object(e, "setup_neighbours", return_value=[]), \
                patch.object(e.Controller, "_http", return_value={"mac": "ORIGINAL"}):
            self.assertEqual(e.look_for(c), fixture.C)

    def test_playback_cancels_pending_camera_before_first_flash(self):
        e, c = self.e, self.a
        waiting, resume = threading.Event(), threading.Event()
        c.go_live = lambda: (waiting.set(), resume.wait(3))
        c.end_live = Mock()
        result = []
        with patch.object(e, "map_run") as flash, patch.object(e.STREAMER, "play") as play:
            job = threading.Thread(target=lambda: result.append(e.map_start([c], [(0.1, [1, 1])], 1, "flash")))
            job.start()
            try:
                self.assertTrue(waiting.wait(2))
                e.map_give_way()
            finally:
                resume.set()
                job.join(3)
            self.assertEqual(result, [[]])
            flash.assert_not_called()
            play.assert_not_called()
            c.end_live.assert_called_once()

    def test_failed_mapping_does_not_resume_over_a_new_show_during_release(self):
        e, a, b = self.e, self.a, self.b
        waiting, resume = threading.Event(), threading.Event()
        a.go_live = Mock()
        b.go_live = Mock(side_effect=e.ControllerError("offline"))
        a.end_live = lambda: (waiting.set(), resume.wait(3))
        e.STREAMER.current = "abcdef01"
        result = []
        with patch.object(e.STREAMER, "feeding", side_effect=[True, False]), patch.object(e.STREAMER, "stop"), \
                patch.object(e.STREAMER, "play") as play:
            job = threading.Thread(target=lambda: result.append(e.map_start([a, b], [(0.1, [1] * 4)], 1, "flash")))
            job.start()
            try:
                self.assertTrue(waiting.wait(2))
                with e.ACTION:
                    self.assertEqual(e.map_give_way()[0], "abcdef01")
            finally:
                resume.set()
                job.join(3)
            self.assertEqual(result, [[]])
            play.assert_not_called()
            self.assertFalse(e.MAPPING["starting"])

    def test_step_error_and_shutdown_release_the_light(self):
        e = self.e
        with patch.object(e.govee, "how_set", return_value={"on": False}), \
                patch.object(e.govee, "live_state", return_value=False), patch.object(e.govee, "live") as live, \
                patch.object(e.govee, "command", side_effect=[e.govee.GoveeError("failed"), None, None, None]):
            with self.assertRaises(e.StudioError):
                e.setup_govee_step(dict(ip=fixture.C, sections=2, k=1))
            self.assertIsNone(e.STEPPING["ip"])
            self.assertIsNone(e.STEPPING["watch"])
            e.STEPPING.update(ip=fixture.C)
            e.STREAMER.stop()
            self.assertIsNone(e.STEPPING["ip"])
            e.STEPPING.update(ip=fixture.C)
            e.shutdown()
            self.assertIsNone(e.STEPPING["ip"])
            self.assertEqual(live.call_count, 3)

    def test_step_failure_still_restores_initial_power(self):
        e = self.e
        with patch.object(e.govee, "how_set", return_value={"on": False}), patch.object(e.time, "sleep"), \
                patch.object(e.govee, "live", side_effect=e.govee.GoveeError("offline")), patch.object(e.govee, "command") as command:
            with self.assertRaises(e.StudioError):
                e.setup_govee_step(dict(ip=fixture.C, sections=2, k=1))
            command.assert_called_with(fixture.C, "turn", {"value": 0})
            self.assertIsNone(e.STEPPING["ip"])

    def test_removed_scene_never_fires_timer(self):
        e = self.e
        e.SCENE["mirror"] = Mock()
        with patch.object(e, "on_all") as commands:
            e.remember(sleep_at=1)
            e.CLOCK_THREAD = threading.Thread(target=e.clockwork, daemon=True)
            e.CLOCK_THREAD.start()
            e.stop()
            self.assertFalse(e.CLOCK_THREAD.is_alive())
            e.run_scheduled(dict(action="on", what=""))
            self.assertTrue(e.power(True))
            commands.assert_not_called()
            e.SCENE["mirror"].assert_not_called()

    def test_pair_again_after_hue_revocation(self):
        e = self.e
        e.SCENE["hue_keys"] = Mock(return_value=dict(key="old", client_key="old"))
        e.SCENE["hue_keep"] = Mock()
        with patch.object(e.hue, "_direct") as direct:
            direct.return_value.open.side_effect = HTTPError("mock", 403, "Denied", {}, None)
            self.assertTrue(e.setup_hue_areas(fixture.A)["reauthorize"])
        with patch.object(e.hue, "pair", side_effect=[None, {"key": "new"}]) as pair:
            self.assertFalse(e.setup_hue_pair(fixture.A, replace=True)["paired"])
            e.SCENE["hue_keep"].assert_not_called()
            self.assertTrue(e.setup_hue_pair(fixture.A, replace=True)["paired"])
            self.assertEqual(pair.call_count, 2)
            e.SCENE["hue_keep"].assert_called_once_with(fixture.A, {"key": "new"})

    def test_govee_home_keeps_power_after_takeover(self):
        def immediate(fn, *args):
            result = Future()
            result.set_result(fn(*args))
            return result

        e = self.e
        c = e.GoveeLight("Strip", fixture.A, 2)
        c.excluded = ()
        c.send = Mock(return_value="sent")
        e.CONTROLLERS = [c]
        e.FRAME_SIZES = [6]
        stream = e.STREAMER
        stream.thread = threading.current_thread()
        stamp = iter(range(1000))
        with patch.object(e.POOL, "submit", side_effect=immediate), \
                patch.object(e.govee, "how_set", return_value={"on": False}), patch.object(e.govee, "live"), \
                patch.object(e.govee, "live_state", return_value=False), patch.object(e.govee, "command") as command, \
                patch.object(e.time, "sleep"), patch.object(e.time, "perf_counter", side_effect=lambda: next(stamp)), \
                patch.object(e.socket, "socket"), patch.object(e, "output_frame", side_effect=lambda c, b: b):
            stream._run(dict(id="abcdef01", data=bytes(6), starts=[0], frames=1, fps=10), threading.Event(), threading.Event())
            self.assertIsNone(stream.error)
            self.assertFalse(c.live)
            self.assertFalse(c._kept_off())
            command.assert_called_once_with(fixture.A, "turn", {"value": 1})

    def test_govee_follower_is_not_reacquired_after_takeover(self):
        e = self.e
        follower = e.GoveeLight("Strip", fixture.B, 2)
        follower.uid = "fixture"
        follower.live, follower.was_on = True, False
        follower._keep_off(True)
        e.CONTROLLERS = [self.a, follower]
        self.a.mode = Mock(return_value="rt")
        checks = 0

        def tick(seconds):
            nonlocal checks
            if seconds == e.HEALTH_EVERY:
                checks += 1
                if checks > 2:  # a second health pass must not rejoin the light
                    e.SCENE["alive"] = False

        with patch.object(e.STREAMER, "feeding", return_value=True), patch.object(e.time, "sleep", side_effect=tick), \
                patch.object(e.govee, "live_state", return_value=False), patch.object(e.govee, "live") as live, \
                patch.object(e.govee, "how_set", return_value={"on": True}), patch.object(e.govee, "command") as command:
            e.health()
            follower.end_live()
            self.assertFalse(follower.live)
            self.assertFalse(follower._kept_off())
            live.assert_not_called()
            command.assert_not_called()
            e.SCENE["alive"] = True
            self.design("ABCDEF01", e.CONTROLLERS)
            self.assertEqual(e.apply_action("/api/play", {"id": "ABCDEF01", "library": True}), [])
            self.assertTrue(follower.live)
            self.assertFalse(follower.released)
            live.assert_called_once_with(fixture.B, True)

    def design(self, uid, controllers):
        e = self.e
        meta = dict(id=uid, name=uid, frames=1, fps=10, members=[e.member_key(c) for c in controllers])
        Path(e.LIBRARY, uid + ".json").write_text(json.dumps(meta))
        Path(e.LIBRARY, uid + ".bin").write_bytes(bytes(sum(e.FRAME_SIZES)))

    def test_missing_or_reordered_design_leaves_running_show_untouched(self):
        e = self.e
        stream = e.STREAMER
        self.design("abcdef01", [self.a, self.b])
        self.design("abcdef02", [self.b, self.a])
        self.assertEqual([m["id"] for m in e.library_designs()], ["abcdef01"])
        self.assertEqual(len(e.get_state(redraw_only=True)["effects"]), 2)
        stream.current = "abcdef01"
        e.remember(library=stream.current)
        before = e.recall()
        with patch.object(stream, "feeding", return_value=True), patch.object(stream, "stop") as stop:
            for uid in ("abcdef02", "abcdef03"):
                self.assertTrue(e.apply_action("/api/play", dict(id=uid, library=True)))
                self.assertTrue(e.set_playlist([uid], 30, True))
                self.assertEqual(e.recall(), before)
                self.assertEqual(stream.current, "abcdef01")
                self.assertIsNone(stream.request)
            stop.assert_not_called()
            self.assertFalse(e.play("abcdef01", library=True))
            self.assertEqual(stream.request["id"], "abcdef01")

    def test_unreadable_playlist_entry_keeps_previous_selection(self):
        e, stream = self.e, self.e.STREAMER
        stream.current = "abcdef01"
        e.remember(library=stream.current)
        before = e.recall()
        self.design("abcdef02", [self.a, self.b])
        # Members and file size fit, but loading the first animation fails.
        path = Path(e.LIBRARY, "abcdef02.json")
        meta = json.loads(path.read_text())
        del meta["fps"]
        path.write_text(json.dumps(meta))
        self.assertTrue(e.set_playlist(["abcdef02"], 30, True))
        self.assertEqual(e.recall(), before)
        self.assertEqual(stream.current, "abcdef01")
        self.assertIsNone(stream.request)

    def test_new_hue_and_govee_power_on_needs_a_design(self):
        e = self.e
        with patch.object(e, "on_all") as commands:
            for kind in ("hue", "govee"):
                e.CONTROLLERS = [Mock(kind=kind)]
                self.assertIn("effect", e.power(True)[0])
            commands.assert_not_called()


if __name__ == "__main__":
    unittest.main()
