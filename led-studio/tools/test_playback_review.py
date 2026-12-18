"""Delayed commands, mixed groups and hardware handback. No lights or network."""
import json
from pathlib import Path
import threading
import unittest
from unittest.mock import Mock, call, patch

import test_mixed_playback as mixed
import test_publishing as fixtures


class PlaybackReview(unittest.TestCase):
    scene = fixtures.Publishing.scene
    setUp = fixtures.Publishing.setUp
    request = fixtures.Publishing.request

    def test_delayed_playlist_cannot_outlive_stop_or_group_membership(self):
        s, e = self.server, self.other
        Path(e.LIBRARY, self.uid + ".bin").write_bytes(bytes(6))
        for newer in ("power", "leave", "rejoin"):
            with self.subTest(newer=newer):
                s.SYNC.update(main=1, other=1)
                pending, release, done, off = (threading.Event() for _ in range(4))

                def delayed(which):
                    pending.set()
                    release.wait(3)
                    return dict(ids=[self.uid], seconds=20)

                apply = e.apply_action

                def run(path, body, **kw):
                    try:
                        return apply(path, body, **kw)
                    finally:
                        if path == "/api/playlist":
                            done.set()

                with patch.object(e, "named_playlist", side_effect=delayed), patch.object(e, "apply_action", side_effect=run), \
                        patch.object(e, "library_designs", return_value=[{"id": self.uid}]), \
                        patch.object(e.STREAMER, "play", return_value=[]) as play, \
                        patch.object(e.CONTROLLERS[0], "set_mode", side_effect=lambda mode: off.set()):
                    s.mirror(self.left, "/api/playlist", {"list": "show01", "on": True})
                    try:
                        self.assertTrue(pending.wait(2))
                        if newer == "power":
                            s.mirror(self.left, "/api/power", {"on": False})
                            self.assertTrue(off.wait(2))
                        else:
                            s.set_sync("other", 0)
                            if newer == "rejoin":
                                s.set_sync("other", 1)
                    finally:
                        release.set()
                    self.assertTrue(done.wait(2))
                    play.assert_not_called()

    def test_deleted_playlist_cannot_cancel_a_queued_group_stop(self):
        s = self.server
        s.SYNC.update(main=1, other=1)
        pending = []

        def queue(target, args, daemon):
            return Mock(start=lambda: pending.append(lambda: target(*args)))

        with patch.object(s.threading, "Thread", side_effect=queue), patch.object(s, "playlist_named", return_value=None):
            local = s.mirror(self.left, "/api/power", {"on": False})
            self.assertEqual(len(pending), 1)
            self.assertIn("not there", s.play_on(dict(group=1, list="missing", on=True)))
            self.assertTrue(local())
        with patch.object(self.other.CONTROLLERS[0], "set_mode") as off:
            pending[0]()
            off.assert_called_once_with("off")

    def test_mobile_queued_stop_survives_failed_selection_but_not_a_valid_start(self):
        s, e = self.server, self.other
        s.SYNC.update(main=1, other=1)
        s.KEPT.update(ready=True, lists=[dict(id="show01", name="Show", effects=["Test"], ids=[self.uid], seconds=30, category=None)])
        pending = []

        def queue(target, args, daemon):
            return Mock(start=lambda: pending.append(lambda: target(*args)))

        for available in (False, True):
            if available:
                for engine in (self.e, e):
                    meta = dict(name="Test", id=self.uid, frames=1, fps=12)
                    Path(engine.LIBRARY, self.uid + ".json").write_text(json.dumps(meta))
                    Path(engine.LIBRARY, self.uid + ".bin").write_bytes(bytes(6))
            for path, body in (("/api/play", dict(id=self.uid, library=True)),
                               ("/api/playlist", dict(ids=[self.uid], seconds=30, on=True)),
                               ("/api/playlist", dict(list="show01", on=True))):
                with self.subTest(available=available, path=path, body=body), \
                        patch.object(s.threading, "Thread", side_effect=queue), \
                        patch.object(self.e, "on_all", return_value=({}, [])), patch.object(e, "on_all", return_value=({}, [])), \
                        patch.object(self.e.STREAMER, "feeding", return_value=True), \
                        patch.object(e.STREAMER, "feeding", return_value=True), patch.object(e.STREAMER, "stop") as stop:
                    self.assertEqual(self.request("/api/power", b'{"on":false}')[0], 200)
                    self.assertEqual(self.request(path, json.dumps(body).encode())[0], 200)
                    while pending:
                        pending.pop()()   # follower attempts the newer selection before the delayed stop
                    self.assertEqual(stop.call_count, 0 if available else 1)
                    if available:
                        self.assertEqual(e.STREAMER.current, self.uid)

    def test_successful_start_does_not_retire_a_newer_stop(self):
        s, e = self.server, self.other
        s.SYNC.update(main=1, other=1)
        pending = []

        def queue(target, args, daemon):
            return Mock(start=lambda: pending.append(lambda: target(*args)))

        def starting(*args, **kwargs):
            s.mirror(self.left, "/api/power", {"on": False})
            return []

        with patch.object(s.threading, "Thread", side_effect=queue), patch.object(e, "on_all", return_value=({}, [])), \
                patch.object(e.STREAMER, "play", side_effect=starting), patch.object(e.STREAMER, "stop") as stop:
            s.mirror(self.left, "/api/power", {"on": False})
            s.mirror(self.left, "/api/play", {"id": self.uid, "library": True})
            pending.pop()()
            self.assertEqual(len(pending), 2)
            pending[0]()
            stop.assert_not_called()
            pending[1]()
            stop.assert_called_once()

    def test_newer_group_stop_cancels_timer_during_preflight(self):
        s, e = self.server, self.e
        s.SYNC.update(main=1, other=1)
        e.remember(playlist=dict(ids=[self.uid], on=True, list="show01"))
        for what, lookup, result in (("list:show01", "named_playlist", dict(ids=[self.uid], seconds=15)),
                                     ("playlist", "library_designs", [dict(id=self.uid)]),
                                     (self.uid, "library_designs", [dict(id=self.uid)])):
            with self.subTest(what=what):
                pending, release = threading.Event(), threading.Event()

                def delayed(*args):
                    pending.set()
                    release.wait(3)
                    return result

                with patch.object(e, lookup, side_effect=delayed), \
                        patch.object(e.CONTROLLERS[0], "set_mode") as main_off, \
                        patch.object(self.other.CONTROLLERS[0], "set_mode") as other_off, \
                        patch.object(s, "reserve_action", wraps=s.reserve_action) as reserve:
                    timer = threading.Thread(target=e.run_scheduled, args=(dict(action="on", what=what),))
                    timer.start()
                    try:
                        self.assertTrue(pending.wait(2))
                        self.assertIsNone(s.play_on(dict(group=1, power=False)))
                        main_off.assert_called_once_with("off")
                        other_off.assert_called_once_with("off")
                        reserve.reset_mock()
                    finally:
                        release.set()
                        timer.join(3)
                    self.assertFalse(timer.is_alive())
                    reserve.assert_not_called()

    def test_background_playlist_refresh_cannot_restart_stopped_show(self):
        s, e = self.server, self.e
        e.remember(playlist=dict(list="show01"))
        Path(e.LIBRARY, self.uid + ".bin").write_bytes(bytes(6))
        pending = []

        def queue(target, args, daemon):
            return Mock(start=lambda: pending.append(lambda: target(*args)))

        with patch.object(s.threading, "Thread", side_effect=queue), \
                patch.object(e, "named_playlist", return_value=dict(ids=[self.uid], seconds=20)), \
                patch.object(e.STREAMER, "alive", return_value=True), patch.object(e.STREAMER, "play") as play, \
                patch.object(e, "library_designs", return_value=[{"id": self.uid}]):
            e.STREAMER.playlist = [self.uid]
            s.replay(lambda uid: uid == "show01")
            self.assertEqual(len(pending), 1)
            e.STREAMER.playlist = None
            pending[0]()
            play.assert_not_called()

    def test_power_restart_and_last_used_timer_follow_changed_playlist(self):
        e = self.e
        old, new = self.uid, e.design_id("New")
        Path(e.LIBRARY, new + ".bin").write_bytes(bytes(6))
        e.remember(library=old, playing=True, playlist=dict(ids=[old], seconds=15, on=True, list="show01"))

        def resolve(uid):
            self.assertFalse(e.ACTION.locked())
            self.assertEqual(uid, "show01")
            return dict(ids=[new], seconds=50)

        with patch.dict(e.SCENE, playlist=resolve), patch.object(e.time, "sleep"), \
                patch.object(e.CONTROLLERS[0], "mode", return_value="movie"), \
                patch.object(e, "library_designs", return_value=[dict(id=new)]), \
                patch.object(e.STREAMER, "play", return_value=[]) as play:
            self.assertFalse(e.power(True))
            e.STREAMER.playing = None  # fresh engine at startup
            e.resume()
            e.run_scheduled(dict(action="on", what="playlist"))
            saved = dict(library=new, playlist=dict(ids=[new], seconds=50, on=True, list="show01"))
            self.assertEqual(play.call_args_list, [call(new, [new], 50, save=saved, reclaim=True)] * 3)

    def test_restart_respects_takeover_for_design_and_playlist_but_keeps_legacy_resume(self):
        e = self.e
        Path(e.LIBRARY, self.uid + ".bin").write_bytes(bytes(6))
        e.STREAMER = e.Streamer()
        with patch.object(e.time, "sleep"), patch.object(e.CONTROLLERS[0], "mode", return_value="movie") as mode, \
                patch.object(e.STREAMER, "play") as play, patch.object(e, "_set_playlist") as playlist:
            for on in (False, True):
                e.remember(library=self.uid, playing=False, playlist=dict(ids=[self.uid], seconds=30, on=on))
                e.resume()
            mode.assert_not_called()
            play.assert_not_called()
            playlist.assert_not_called()
            for playing in (True, None):
                state = {"library": self.uid}
                if playing is not None:
                    state["playing"] = playing
                Path(e.MEMORY).write_text(json.dumps(state))
                e.resume()
                play.assert_called_once_with(self.uid)
                play.reset_mock()

    def test_category_and_legacy_playlist_resume(self):
        s, e = self.server, self.e
        old, new = self.uid, e.design_id("New")
        s.KEPT.update(ready=True, lists=[dict(id="show01", category="Winter", effects=[], seconds=55)])
        e.remember(playlist=dict(ids=[old], seconds=15, on=True, list="show01"))
        with patch.object(e, "library_designs", return_value=[dict(id=old), dict(id=new)]), \
                patch.object(e.STREAMER, "play", return_value=[]) as play:
            s.save_categories(dict(categories=["Winter"], effects={"New": ["Winter"]}))
            self.assertFalse(e.power(True))
            self.assertEqual(play.call_args.args, (new, [new], 55))
            e.remember(playlist=dict(ids=[old], seconds=15, on=True))
            self.assertFalse(e.power(True))
            self.assertEqual(play.call_args.args, (old, [old], 15))

    def test_tool_restores_modes_by_identity_and_respects_exclusions(self):
        e, a, b = self.e, self.e.CONTROLLERS[0], self.other.CONTROLLERS[0]
        a.mode, b.mode = Mock(return_value="movie"), Mock(return_value="off")
        a.set_mode, b.set_mode = Mock(), Mock()
        for first, second in ((a, b), (b, a)):
            e.CONTROLLERS = [first, second]
            e.borrow_tree()
            e.CONTROLLERS.reverse()
            e.return_tree()
            a.set_mode.assert_called_with("movie")
            b.set_mode.assert_called_with("off")
        e.borrow_tree()
        a.excluded = ((1, 1),)
        e.return_tree()
        a.set_mode.assert_called_with("off")

    def test_hue_follower_takeover_discards_old_state_and_waits_for_new_selection(self):
        e = self.e
        area = e.HueArea("Area", fixtures.fixture.B + "#area", 1)
        area.uid = "area"
        area._write_kept({"old": {}})
        bridge = Mock()
        bridge.area_status.side_effect = [(True, "other"), (False, None)]
        bridge.light_states.return_value = {"new": {}}
        area._bridge = lambda: bridge
        old = area.stream = Mock(bridge=bridge, app_id="studio")
        e.CONTROLLERS[0].mode = Mock(return_value="rt")
        e.CONTROLLERS.append(area)
        ticks = iter((True, True, False))

        def tick(seconds):
            if seconds == e.HEALTH_EVERY:
                e.SCENE["alive"] = next(ticks)

        with patch.object(e.time, "sleep", side_effect=tick), patch.object(e.STREAMER, "feeding", return_value=True), \
                patch.object(e.hue, "Stream") as connect, patch.object(e.STREAMER, "load", return_value={}):
            e.health()
            self.assertTrue(area.released)
            self.assertIsNone(area._read_kept())
            self.assertIsNone(old.link)
            area.end_live()
            bridge.stop.assert_not_called()
            bridge.put_back.assert_not_called()
            connect.assert_not_called()
            self.assertEqual(bridge.area_status.call_count, 1)
            e.SCENE["alive"] = True
            self.assertFalse(e.play(self.uid, True))
            self.assertFalse(area.released)
            connect.assert_called_once_with(bridge, "area", {"new": {}})

    def test_automatic_playlist_edit_does_not_reclaim_hue_or_govee(self):
        s, e = self.server, self.e
        area = e.HueArea("Area", fixtures.fixture.B + "#area", 1)
        strip = e.GoveeLight("Strip", fixtures.fixture.C, 1)
        e.CONTROLLERS.extend([area, strip])
        for c in (area, strip):
            c.released = True
            c.go_live = Mock()
        e.remember(playlist=dict(list="show01"))
        e.STREAMER.playlist = [self.uid]
        e.STREAMER.current = self.uid
        with patch.object(e, "library_designs", return_value=[dict(id=self.uid)]), \
                patch.object(e, "named_playlist", return_value=dict(ids=[self.uid], seconds=45)), \
                patch.object(e.STREAMER, "alive", return_value=True), patch.object(e.STREAMER, "load", return_value={}), \
                patch.object(s.threading, "Thread", side_effect=lambda target, args, daemon: Mock(start=lambda: target(*args))):
            s.replay(lambda uid: uid == "show01")
        self.assertEqual(e.STREAMER.seconds, 45)
        self.assertEqual(e.recall()["playlist"]["seconds"], 45)
        for c in (area, strip):
            c.go_live.assert_not_called()
            self.assertTrue(c.released)

    def test_hue_idle_reconnect_preserves_recovery_and_unknown_owner_waits(self):
        e = self.e
        area = e.HueArea("Area", fixtures.fixture.B + "#area", 1)
        old = area.stream = Mock(app_id="studio")
        old.bridge.area_status.side_effect = [(True, None), (True, None), (False, None)]
        area._write_kept({"old": {}})
        with patch.object(e.time, "sleep"):
            self.assertFalse(area.check_stream())
            self.assertIs(area.stream, old)
            self.assertTrue(area.check_stream())
        self.assertIs(area.broken, old)
        self.assertFalse(area.released)
        self.assertEqual(area._read_kept(), {"old": {}})

    def test_govee_startup_rollback_retries_only_if_needed(self):
        e = self.e
        error = e.govee.GoveeError("offline")
        for was_on, retry in ((True, False), (False, False), (False, True)):
            lamp = e.GoveeLight("Lamp", fixtures.fixture.B, 1)
            with patch.object(e.govee, "how_set", return_value={"on": was_on}), patch.object(e.time, "sleep"), \
                    patch.object(e.govee, "live", side_effect=error), \
                    patch.object(e.govee, "command", side_effect=[None, error if retry else None, None]) as command:
                with self.assertRaises(e.ControllerError):
                    lamp.go_live()
                self.assertFalse(lamp.live)
                self.assertEqual(Path(lamp._kept()).exists(), retry)
                lamp.end_live()
                self.assertFalse(Path(lamp._kept()).exists())
                self.assertEqual([c.args[2]["value"] for c in command.call_args_list],
                                 [1] if was_on else [1, 0, 0] if retry else [1, 0])


class VirtualFeed(unittest.TestCase):
    scene = mixed.MixedPlayback.scene
    setUp = mixed.MixedPlayback.setUp
    play = mixed.MixedPlayback.play
    design = mixed.MixedPlayback.design
    store = mixed.MixedPlayback.store

    def test_one_member_change_closes_window_for_all_outputs(self):
        def change(index, count):
            if index == 0 and count == 300:
                self.lights[2].playback_fps = 20

        self.play(self.design(), 45.1, change)
        for index, rate in enumerate((20, 15, 12), 1):
            reports = [c.args[0] for c in self.e.note.call_args_list if c.args[0].startswith("Output %d " % index)]
            self.assertEqual(len(reports), 2)
            self.assertIn("%d sent in 15.00 s" % (15 * rate), reports[0])
            self.assertTrue(reports[0].endswith("target %d fps" % rate))
            new = 20 if index == 3 else rate
            self.assertIn("%d sent in 30.00 s" % (30 * new), reports[1])
            self.assertTrue(reports[1].endswith("target %d fps" % new))

    def test_missing_effect_holds_previous_slot_without_shifting_later_cycles(self):
        e = self.e
        self.server.SYNC.update(main=1, other=1)
        e.SCENE["synced"] = lambda: True
        e.time.time = lambda: self.now
        ids = ["ABCDEF01", "ABCDEF02", "ABCDEF03"]
        design = self.store(self.design(uid=ids[0]))
        self.store(self.design(uid=ids[2], blue=200))
        with patch.object(self.stream, "feeding", return_value=True):
            self.assertIn("unavailable", e.set_playlist(ids, 10, True)[0])
        self.assertEqual(self.stream.playlist, ids)
        self.assertEqual(e.saved_playlist()["ids"], ids)
        rows = self.play(design, 90)[0]
        for second in range(5, 90, 10):
            color = next(block[2] for stamp, block in rows if stamp >= second)
            self.assertEqual(color, 200 if second % 30 == 25 else 0, second)

    def test_missing_slot_warning_clears_even_if_the_same_effect_returns(self):
        self.e.SCENE["synced"] = lambda: True
        self.e.time.time = lambda: self.now
        self.stream.playlist = ["ABCDEF01", "ABCDEF02"]
        self.stream.seconds = 10
        warnings = []

        def check(index, count):
            if index == 0 and count in (300, 500):
                warnings.append(self.stream.error)

        self.play(self.design(uid="ABCDEF01"), 29, check)
        self.assertIn("unavailable", warnings[0])
        self.assertIsNone(warnings[1])


if __name__ == "__main__":
    unittest.main()
