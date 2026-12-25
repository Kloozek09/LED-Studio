"""Exercise the real feed loop with a virtual performance counter and no network."""
import io
import threading
import time
import unittest
from unittest.mock import Mock, patch
import zipfile

import test_publishing as fixtures


class Playback(unittest.TestCase):
    scene = fixtures.Publishing.scene
    request = fixtures.Publishing.request

    def setUp(self):
        fixtures.Publishing.setUp(self)
        self.now = 12500.0
        self.stream = self.e.STREAMER
        self.e.time = Mock(wraps=time, perf_counter=lambda: self.now, monotonic=lambda: 1.0)
        # The fake clock moves only in the fake wait, so the feed must not take real sleeps (see pause()).
        self.e.WAKE_EARLY = 0
        self.stream.clock = self.e.PlaybackClock(1)
        self.e.note = Mock()

    @staticmethod
    def design(fps=12, uid="abcdef01", offset=0):
        return dict(id=uid, data=b"".join(bytes([offset + i]) * 6 for i in range(120)),
                    starts=[0], frames=120, fps=fps)

    def play(self, count, fps=12, during=None, wake=None):
        stop = threading.Event()
        output = []

        def wait(seconds):
            self.assertGreater(seconds, 0)
            self.now += seconds
            if wake:
                wake(len(output))

        def send(sock, block):
            output.append((self.now, block[0]))
            if during:
                during(len(output))
            if len(output) >= count:
                stop.set()
            return "sent"

        stop.wait = wait
        light = self.e.CONTROLLERS[0]
        light.go_live = light.end_live = lambda: None
        light.ready = lambda: True
        light.live_mode = lambda: "rt"
        light.send = send
        with patch.object(self.e.socket, "socket"):
            self.stream._run(self.design(fps), stop, threading.Event())
        self.assertIsNone(self.stream.error, self.e.note.call_args_list)
        self.assertEqual(len(output), count)
        return output

    def test_normal_windows_wake_jitter_does_not_drift_or_blend(self):
        for fps in (12, 20, 30):
            with self.subTest(fps=fps):
                def wake(n):
                    self.now += (n % 3) * .001
                output = self.play(305, fps=fps, wake=wake)
                self.assertEqual([v for _, v in output], [i % 120 for i in range(305)])
                for i, (stamp, _) in enumerate(output):
                    self.assertAlmostEqual(stamp - output[0][0], i / fps, delta=.0021)

    def test_stall_skips_stale_frames_even_just_before_a_deadline(self):
        for delay in (.082, .215, .800):
            with self.subTest(delay=delay):
                def during(n):
                    if n == 3:
                        self.now += delay
                output = self.play(8, during=during)
                self.assertGreaterEqual(output[3][0] - output[2][0] - delay, .5 / 12 - 1e-8)
                self.assertAlmostEqual(output[4][0] - output[3][0], 1 / 12)
                self.assertAlmostEqual(output[3][1], (output[3][0] - output[0][0]) * 12, delta=1)

    def test_waking_early_finishes_in_short_sleeps(self):
        self.e.WAKE_EARLY = .012
        stop, waits, naps = Mock(), [], []
        def spend(log, late):
            def go(seconds):
                self.assertGreater(seconds, 0)
                log.append(seconds)
                self.now += seconds + late
            return go
        stop.wait = spend(waits, .010)              # as late as macOS wakes a timed wait
        self.e.time.sleep = spend(naps, .0003)
        due = self.now + 1 / 30
        while self.now < due:
            self.e.pause(stop, due - self.now)
        self.assertEqual(len(waits), 1)
        self.assertAlmostEqual(waits[0], 1 / 30 - .012)
        self.assertLessEqual(max(naps), .001)
        self.assertLess(self.now - due, .0005)

    def test_without_waking_early_the_whole_wait_is_one(self):
        stop = Mock()
        self.e.pause(stop, .05)
        stop.wait.assert_called_once_with(.05)
        self.e.time.sleep.assert_not_called()

    def test_oversleep_discards_expired_deadlines(self):
        def wake(n):
            if n == 2:
                self.now += .25
        output = self.play(6, fps=20, wake=wake)
        self.assertEqual([v for _, v in output], [0, 1, 7, 8, 9, 10])
        self.assertAlmostEqual(output[3][0] - output[2][0], .05)

    def test_stall_at_report_boundary_is_in_the_report_that_just_closed(self):
        def wake(n):
            if n == 599:
                self.now += .25
        self.play(601, fps=20, wake=wake)
        reports = [call.args[0] for call in self.e.note.call_args_list if call.args[0].startswith("The feed:")]
        self.assertEqual(len(reports), 1)
        self.assertIn("599 ticks in 30.20 s", reports[0])
        self.assertIn("1 late, 5 missed, longest gap 300 ms", reports[0])

    def test_whole_frame_steps_stay_exact_after_long_uptime(self):
        design = self.design(20)
        self.assertEqual(self.stream.position(design, 1.99998999 / 20), 2)
        self.assertEqual(self.stream.position(design, 2.2 / 20, whole=True), 2)
        self.assertEqual(self.stream.position(design, 2.25 / 20), 2.25)

    def test_fade_to_new_rate_starts_at_the_requested_frame(self):
        self.stream.FADE = .19
        def during(n):
            if n == 2:
                self.stream.request = self.design(20, "abcdef02", 120)
        output = self.play(8, fps=10, during=during)
        self.assertEqual([v for _, v in output[4:]], [124, 125, 126, 127])
        self.assertAlmostEqual(output[5][0] - output[4][0], .05)

    def test_report_contains_only_pending_identifier(self):
        self.stream.request = self.design()
        line = self.e.report_feed()[0]
        self.assertIn("asked to change to abcdef01", line)
        self.assertNotIn("data", line)
        self.assertLess(len(line), 250)

    def test_actual_sends_and_gaps_survive_statistics_boundaries(self):
        stats = self.e.FeedStats(self.now)
        for result in ("sent", "limited", "skipped", "error"):
            stats.wake(self.now, .05, self.now)
            stats.ticks += 1
            stats.record(0, result)
            self.now += .05
        self.now += 29.8
        stats.log(self.now, self.design(20), None)
        text = self.e.note.call_args.args[0]
        self.assertIn("Output 1 twinkly: 1 sent in 30.00 s, 1 limited, 1 skipped, 1 errors", text)
        self.assertIn("longest gap 30000 ms", text)
        self.now += .05
        stats.record(0, "sent")
        stats.log(self.now, self.design(20), None)
        self.assertIn("longest gap 30050 ms", self.e.note.call_args.args[0])

    def join(self):
        with patch.object(self.server.threading, "Thread", side_effect=lambda target, daemon: Mock(start=target)):
            self.server.set_sync("main", 1)
            self.server.set_sync("other", 1)
        self.assertIs(self.stream.clock, self.other.STREAMER.clock)

    def test_synced_speed_changes_are_continuous_and_persist_before_leaving(self):
        self.join()
        self.now += 123.45
        clock = self.stream.clock
        before = clock.at(self.now)
        self.assertEqual(self.request("/api/speed", b'{"value":175}', target="other")[0], 200)
        self.assertEqual(clock.at(self.now), before)
        self.now += 2
        self.assertAlmostEqual(clock.at(self.now), before + 3.5)
        self.server.set_sync("other", 0)
        self.assertIsNot(clock, self.other.STREAMER.clock)
        for engine in (self.e, self.other):
            self.assertEqual(engine.recall()["speed"], 1.75)
            self.assertAlmostEqual(engine.STREAMER.clock.at(self.now), before + 3.5)
        self.other.set_speed(50)
        self.assertEqual(self.stream.speed, 1.75)

    def test_failed_speed_save_does_not_move_group(self):
        self.join()
        with patch.object(self.e, "remember", side_effect=OSError), self.assertRaises(OSError):
            self.e.set_speed(75)
        self.assertEqual(self.other.STREAMER.speed, 1.0)
        self.assertEqual(self.other.recall()["speed"], 1.0)

    def test_group_clock_is_restored_before_startup(self):
        self.join()
        self.e.set_speed(135)
        server = self.server
        load, seen = server.load_engine, []

        def on_start():
            self.assertEqual(len(server.SCENES), 2)
            a, b = [s["engine"].STREAMER for s in server.SCENES]
            self.assertIs(a.clock, b.clock)
            seen.append(a.speed)

        def prepare(scene, start=True):
            self.assertFalse(start)
            load(scene, start=False)
            self.addCleanup(scene["engine"].POOL.shutdown)
            scene["engine"].start = on_start

        server.SCENES.clear()
        server.SYNC.clear()
        with patch.object(server, "load_engine", side_effect=prepare):
            server.load_scenes()
        self.assertEqual(seen, [1.35, 1.35])

    def test_backup_and_stale_requests_cannot_change_partners(self):
        self.join()
        self.e.set_speed(125)
        raw = io.BytesIO()
        with zipfile.ZipFile(raw, "w") as archive:
            archive.writestr("remote-state.json", '{"speed":1.8}')
        self.assertEqual(self.other.restore_backup(raw.getvalue()), 0)
        self.assertEqual(self.other.recall()["speed"], 1.25)
        self.assertEqual(self.stream.speed, 1.25)
        self.server.change_scenes({"remove": "main"})
        self.assertTrue(self.e.set_speed(150))
        self.assertEqual(self.other.STREAMER.speed, 1.25)


if __name__ == "__main__":
    unittest.main()
