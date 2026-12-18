"""Real feed handoffs and delayed recovery, with isolated storage and controller I/O."""
from pathlib import Path
import threading
import time
import unittest
from unittest.mock import Mock, call, patch

import test_publishing as publishing
import test_setup_safety as fixture


class PlaybackOwnership(unittest.TestCase):
    scene = fixture.SetupSafety.scene
    data = publishing.Publishing.data
    request = publishing.Publishing.request

    def setUp(self):
        publishing.Publishing.setUp(self)
        e = self.e
        self.stream = e.STREAMER
        self.addCleanup(self.stream.stop)
        self.assertEqual(self.request("/api/publish", self.data(), mark=self.mark)[0], 200)
        self.light = e.CONTROLLERS[0]
        self.mock_twinkly(self.light)
        self.skip = 0
        e.time = Mock(wraps=time, perf_counter=lambda: time.perf_counter() + self.skip)
        e.socket = Mock()

    @staticmethod
    def mock_twinkly(c):
        c.go_live = Mock()
        c.ready = Mock(return_value=True)
        c.send = Mock(return_value="sent")
        c.end_live = Mock()
        c.set_mode = Mock()
        c.mode = c.live_mode = Mock(return_value="rt")

    def during_handoff(self):
        # Jump past the first ownership poll once the feed is actually running.
        sent, entered, release = threading.Event(), threading.Event(), threading.Event()
        self.addCleanup(release.set)
        self.light.live_mode.return_value = "movie"
        self.light.send.side_effect = lambda *_: sent.set() or "sent"
        self.light.end_live.side_effect = lambda: entered.set() or release.wait(4)
        self.assertFalse(self.stream.play(self.uid, [self.uid], save={"library": self.uid}))
        self.assertTrue(sent.wait(2))
        self.skip = 6
        self.assertTrue(entered.wait(2))
        self.assertTrue(self.stream.alive())
        self.assertFalse(self.stream.feeding())
        self.assertFalse(self.e.recall()["playing"])
        self.assertIsNone(self.stream.current)
        self.assertIsNone(self.stream.playlist)
        return release

    def test_redraw_during_handback_only_changes_the_recording(self):
        e = self.e
        self.assertTrue(e.redraw_claim({"id": self.uid, "by": "desktop"})["ok"])
        release = self.during_handoff()
        old = self.output.read_bytes()
        status, _ = self.request("/studio/api/remote/publish", self.data(value=25), mark=self.mark, by="desktop")
        self.assertEqual(status, 200)
        self.assertNotEqual(self.output.read_bytes(), old)
        release.set()
        self.stream.thread.join(2)
        self.assertFalse(self.stream.alive())
        self.light.go_live.assert_called_once()

    def test_redraw_with_no_longer_refreshable_frames_does_not_restart(self):
        e = self.e
        self.assertFalse(self.stream.play(self.uid))
        self.assertTrue(e.redraw_claim({"id": self.uid, "by": "desktop"})["ok"])
        with patch.object(self.stream, "refresh_frames", return_value=False):
            status, _ = self.request("/studio/api/remote/publish", self.data(value=25), mark=self.mark, by="desktop")
            self.assertEqual(status, 200)
        self.light.go_live.assert_called_once()

    def test_shutdown_keeps_an_observed_takeover_stopped(self):
        e = self.e
        release = self.during_handoff()
        stopping = threading.Thread(target=e.shutdown)
        stopping.start()
        self.assertTrue(self.stream.stop_flag.wait(2))
        release.set()
        stopping.join(2)
        self.assertFalse(stopping.is_alive())
        self.assertFalse(e.recall()["playing"])
        e.SCENE["alive"] = True
        e.STREAMER = e.Streamer()
        with patch.object(e.STREAMER, "play") as play, patch.object(e.time, "sleep"):
            e.resume()
            play.assert_not_called()

    def test_explicit_play_during_handback_can_start_a_fresh_feed(self):
        release = self.during_handoff()
        self.light.live_mode.return_value = "rt"
        ready = threading.Event()
        run = self.stream._run

        def fresh(*args):
            ready.set()
            run(*args)

        self.stream._run = fresh
        replies = []
        play = threading.Thread(target=lambda: replies.append(self.stream.play(self.uid, save={"library": self.uid})))
        play.start()
        self.assertTrue(ready.wait(2))
        release.set()
        play.join(2)
        self.assertEqual(replies, [[]])
        self.assertEqual(self.light.go_live.call_count, 2)
        self.assertTrue(self.stream.feeding())
        self.assertTrue(self.e.recall()["playing"])

    def preview(self):
        self.assertFalse(self.stream.play(self.uid))
        self.e.studio_preview(bytes(8), 12, self.mark, session="sample")
        self.assertEqual(self.stream.current, self.e.PREVIEW_ID)

    def test_damaged_recording_cannot_trap_a_preview_or_find_ends(self):
        e = self.e
        self.preview()
        original = self.output.read_bytes()
        self.output.write_bytes(b"x")
        reply = e.studio_stop(session="sample")
        self.assertFalse(reply["running"])
        self.assertIn("unavailable", reply["error"])
        self.assertFalse(self.stream.alive())
        self.light.set_mode.assert_called_once_with("off")

        self.output.write_bytes(original)
        self.assertFalse(self.stream.play(self.uid))
        e.TREE[0].update(color=e.END_COLORS[0], strands=[(0, 1), (1, 1)])
        self.assertFalse(e.find_ends(True))
        self.output.write_bytes(b"x")
        self.assertTrue(e.find_ends(False))
        self.assertFalse(self.stream.alive())

    def test_watchdog_releases_preview_if_recording_disappeared(self):
        self.preview()
        self.output.rename(self.output.with_suffix('.unavailable'))
        self.e.PREVIEW["beat"] = 0
        self.e.studio_watch()
        self.assertFalse(self.stream.alive())
        self.light.set_mode.assert_called_once_with("off")

    def test_preview_still_restores_a_valid_recording(self):
        self.preview()
        self.assertEqual(self.e.studio_stop(session="sample"), {"running": False, "error": ""})
        self.assertEqual(self.stream.current, self.uid)
        self.assertTrue(self.stream.feeding())
        self.light.set_mode.assert_not_called()

    def test_busy_hue_area_does_not_block_twinkly_retries_or_takeover(self):
        e = self.e
        area = e.HueArea("Area", fixture.C + "#area", 2)
        area._bridge = Mock()
        area._bridge.return_value.light_states.return_value = {}
        area.live_mode = Mock(return_value="movie")
        other = self.other.CONTROLLERS[0]
        self.mock_twinkly(other)
        other.go_live.side_effect = e.ControllerError("refused")
        e.CONTROLLERS = [area, self.light, other]
        e.FRAME_SIZES = [6, 6, 6]
        design = dict(id=self.uid, data=bytes(18), frames=1, fps=12, starts=[0, 6, 12])
        sent = threading.Event()
        self.light.send.side_effect = lambda *_: sent.set() or "sent"
        with patch.object(self.stream, "load", return_value=design), \
                patch.object(e.hue, "Stream", side_effect=e.hue.HueAreaInUse()) as connect:
            self.assertFalse(self.stream.play(self.uid))
            self.assertTrue(sent.wait(2))
            self.assertTrue(area.released)
            self.assertEqual(self.stream.live_errors[other], "entry")
            other.go_live.side_effect = None
            ticks = iter([True, False])
            with patch.dict(e.SCENE, alive=True), patch.object(e.time, "sleep", side_effect=lambda _: e.SCENE.update(alive=next(ticks))):
                e.health()
            self.assertNotIn(other, self.stream.live_errors)
            self.assertEqual(other.go_live.call_count, 2)
            self.light.live_mode.return_value = "movie"
            self.skip = 6
            self.stream.thread.join(2)
            self.assertFalse(self.stream.alive())
            self.assertIsNone(self.stream.error)
            connect.assert_called_once()
            area.live_mode.assert_not_called()


class GoveeRecovery(unittest.TestCase):
    scene = fixture.SetupSafety.scene

    def setUp(self):
        fixture.SetupSafety.setUp(self)
        e = self.e
        e.time = Mock(wraps=time, sleep=Mock())
        e.govee = Mock(GoveeError=e.govee.GoveeError)
        e.govee.how_set.return_value = {"on": False}
        self.lamp = e.GoveeLight("Lamp", fixture.C, 2)
        e.CONTROLLERS = [self.lamp]
        self.mark = Path(self.lamp._kept())

    def test_owner_changed_before_stop_and_before_the_next_poll(self):
        api = self.e.govee
        self.lamp.go_live()
        self.assertTrue(self.mark.exists())
        api.live_state.return_value = False
        self.lamp.end_live()
        self.lamp.end_live()
        self.assertTrue(self.lamp.released)
        self.assertFalse(self.lamp.ready())
        self.assertFalse(self.mark.exists())
        api.live.assert_called_once_with(fixture.C, True)
        api.command.assert_called_once_with(fixture.C, "turn", {"value": 1})

    def test_normal_release_and_unknown_live_status_still_restore_power(self):
        api = self.e.govee
        for state in (True, None):
            api.reset_mock()
            self.lamp.go_live()
            api.live_state.side_effect = [state, False]
            self.lamp.end_live()
            self.assertFalse(self.mark.exists())
            self.assertEqual(api.live.call_args_list, [call(fixture.C, True), call(fixture.C, False)])
            self.assertEqual(api.command.call_args_list,
                             [call(fixture.C, "turn", {"value": v}) for v in (1, 0)])

    def restart(self, damaged=False):
        # Run the actual startup worker without launching timers or discovery.
        e = self.e
        uid = e.design_id("Last")
        e.remember(playing=True, library=uid)
        if damaged:
            Path(e.LIBRARY, uid + ".bin").write_bytes(b"x")
        self.lamp._keep_off(True)
        tasks = {}
        with patch.object(e, "threading", Thread=lambda target, daemon: Mock(start=lambda: tasks.update({target.__name__: target}))), \
                patch.object(e, "tidy_renamed"), patch.object(e, "tidy_deleted"), patch.object(e, "adopt_marks"):
            e.start()
        tasks["carry_on"]()

    def test_missing_or_damaged_recording_recovers_unclaimed_light(self):
        api = self.e.govee
        for damaged in (False, True):
            api.reset_mock()
            api.live_state.return_value = True
            self.restart(damaged)
            self.assertFalse(self.mark.exists())
            api.live.assert_called_once_with(fixture.C, False)
            api.command.assert_called_once_with(fixture.C, "turn", {"value": 0})

    def test_deferred_recovery_leaves_the_new_owner_alone(self):
        api = self.e.govee
        api.live_state.return_value = False
        self.restart()
        self.assertFalse(self.mark.exists())
        self.assertTrue(self.lamp.released)
        api.live.assert_not_called()
        api.command.assert_not_called()

    def test_unreadable_playlist_does_not_block_deferred_recovery(self):
        self.e.remember(playlist={"on": True, "list": "night1", "ids": []})
        self.e.govee.live_state.return_value = True
        with patch.dict(self.e.SCENE, playlist=Mock(side_effect=OSError)):
            self.restart()
        self.assertFalse(self.mark.exists())
        self.e.govee.command.assert_called_once_with(fixture.C, "turn", {"value": 0})

    def test_new_show_keeps_its_live_session_and_its_return_marker(self):
        api = self.e.govee
        with patch.object(self.e, "resume", side_effect=self.lamp.go_live):
            self.restart()
        self.assertTrue(self.mark.exists())
        self.assertTrue(self.lamp.live)
        api.live.assert_called_once_with(fixture.C, True)
        api.command.assert_called_once_with(fixture.C, "turn", {"value": 1})


if __name__ == "__main__":
    unittest.main()
