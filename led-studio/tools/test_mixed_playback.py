"""Independent frame deadlines on one clock. No sockets, hardware or real sleeps."""
import base64
import json
from pathlib import Path
import threading
import time
import unittest
from unittest.mock import Mock, patch

import test_setup_safety as fixture


class MixedPlayback(unittest.TestCase):
    scene = fixture.SetupSafety.scene

    def setUp(self):
        fixture.SetupSafety.setUp(self)
        self.server.save_setup(self.left, fixture.group(fixture.A, fixture.B, fixture.C, n=1))
        self.now = 0.0
        self.e.time = Mock(wraps=time, perf_counter=lambda: self.now, monotonic=lambda: 0.0)
        # The fake clock moves only in the fake wait, so the feed must not take real sleeps (see pause()).
        self.e.WAKE_EARLY = 0
        self.e.note = Mock()
        self.stream = self.e.STREAMER
        self.stream.clock = self.e.PlaybackClock(1)
        self.lights = self.e.CONTROLLERS
        self.lights[1].playback_fps = 15
        self.lights[2].playback_fps = 12

    def design(self, fps=20, uid="abcdef01", blue=0):
        # Red advances by 120 steps per second, whatever rate the design was drawn at.
        data = b"".join(bytes([i * 120 // fps, 0, blue]) for i in range(fps * 2))
        return dict(id=uid, fps=fps, liveFps=20, frames=fps * 2, data=data * len(self.lights),
                    starts=[i * len(data) for i in range(len(self.lights))])

    def store(self, design):
        folder = Path(self.e.LIBRARY)
        uid = design["id"]
        (folder / (uid + ".bin")).write_bytes(design["data"])
        meta = {k: v for k, v in design.items() if k not in ("data", "starts")}
        meta["members"] = [self.e.member_key(c) for c in self.lights]
        (folder / (uid + ".json")).write_text(json.dumps(meta))
        return self.stream.load(uid)

    def play(self, design, seconds, during=None, refused=()):
        stream = self.stream
        stop = stream.stop_flag = threading.Event()
        stream.thread = threading.current_thread()
        stream.current = design["id"]
        output = [[] for light in self.lights]

        def wait(delay):
            self.assertGreater(delay, 0)
            self.now += delay + .0008
            if self.now >= seconds:
                stop.set()

        def send(i, block):
            output[i].append((self.now, block))
            if during:
                return during(i, len(output[i])) or "sent"
            return "sent"

        stop.wait = wait
        for i, light in enumerate(self.lights):
            light.go_live, light.end_live = Mock(), Mock()
            if i in refused:
                light.go_live.side_effect = self.e.ControllerError(light.name + " refused live mode")
            light.ready = lambda: True
            light.live_mode = Mock(return_value="movie" if i in refused else "rt")
            light.send = lambda sock, block, index=i: send(index, block)
        with patch.object(self.e.socket, "socket"):
            stream._run(design, stop, threading.Event())
        self.assertIsNone(stream.error, self.e.note.call_args_list)
        for i, light in enumerate(self.lights):
            if i in refused and light in stream.live_errors:
                light.go_live.assert_called_once()
                light.end_live.assert_not_called()
            else:
                self.assertEqual(light.go_live.call_count, 2 if i in refused else 1)
                light.end_live.assert_called_once()
        return output

    def test_send_failure_before_and_after_first_success_and_recovery(self):
        seen = {}
        self.lights[0].playback_fps = 40

        def sample(index, count):
            if index == 0:
                seen[int(self.now)] = self.e.frame_rates()["devices"]
                if self.now < 13 and count % 3 == 0 or 13 <= self.now < 22:
                    return "error"
            if index == 1:
                return "error"

        self.play(self.design(40), 27, sample)
        self.assertTrue(seen[11][0]["timingWarning"])
        self.assertFalse(seen[11][0]["streamError"])
        for second in range(16, 22):
            self.assertIn("send frames", seen[second][0]["streamError"])
            self.assertFalse(seen[second][0]["timingWarning"])
        self.assertFalse(seen[23][0]["streamError"])
        self.assertFalse(seen[23][0]["timingWarning"])
        self.assertFalse(seen[0][1]["streamError"])
        for second in range(3, 27):
            self.assertIn("send frames", seen[second][1]["streamError"])
            self.assertFalse(seen[second][2]["streamError"])
        self.assertFalse(any(d["streamError"] for d in self.e.frame_rates()["devices"]))

    def test_authenticated_but_refused_leader_and_follower_do_not_receive_frames(self):
        rows = []

        def sample(index, count):
            if index == 2 and count == 20:
                rows.extend(self.e.frame_rates()["devices"])

        output = self.play(self.design(), 8, sample, refused=(0, 1))
        self.assertEqual(output[:2], [[], []])
        self.assertEqual(len(output[2]), 96)
        self.assertEqual([bool(d["streamError"]) for d in rows], [True, True, False])
        self.lights[0].live_mode.assert_not_called()
        line, = [c.args[0] for c in self.e.note.call_args_list if c.args[0].startswith("Taking the lights")]
        self.assertIn("in it: %s; not in it:" % self.lights[2].name, line)

    def test_health_rejoins_refused_leader_and_follower_only_after_success(self):
        e = self.e
        rows = []

        def sample(index, count):
            if index == 2 and count == 24:
                for light in self.lights:
                    light.go_live.side_effect = None
                    light.mode = Mock(return_value="rt")
                turns = iter((True, False))
                with patch.dict(e.SCENE, alive=True), patch.object(e.time, "sleep", side_effect=lambda s: e.SCENE.update(alive=next(turns))):
                    e.health()
                rows.extend(e.frame_rates()["devices"])

        output = self.play(self.design(), 4, sample, refused=(0, 1))
        self.assertTrue(rows)
        self.assertFalse(any(d["streamError"] for d in rows))
        for rows in output[:2]:
            self.assertGreater(rows[0][0], 1.9)
            self.assertGreater(len(rows), 25)

    def test_probe_and_renewal_gate_udp_until_mode_accepted_without_stalling_siblings(self):
        e, stream = self.e, self.stream
        e.time = Mock(wraps=time)
        stream.clock = e.PlaybackClock(1)
        lead, target, other = self.lights
        replies = dict(mode="rt", authentication_token=base64.b64encode(bytes(8)).decode())
        lead._http = other._http = Mock(return_value=replies)
        other.send = Mock(return_value="sent")
        first, resumed = threading.Event(), threading.Event()
        requests, violations = [], []
        waiting, pulse = threading.Event(), threading.Event()

        def tick(*args):
            pulse.set()
            return "sent"

        def request(method, path, *args, **kwargs):
            if path == "led/mode":
                requests.append(method)
                if len(requests) > 1:
                    # Keep the HTTP response pending for four frames on a healthy sibling.
                    waiting.set()
                    for _ in range(4):
                        pulse.clear()
                        if not pulse.wait(2):
                            violations.append("sibling stalled")
                            break
                    waiting.clear()
                    if len(requests) == 3:
                        raise e.ControllerError("Refused live mode")
            return replies

        def send(*args):
            if not first.is_set():
                target.down, target.token = True, None
                first.set()
            elif waiting.is_set() or len(requests) < 4:
                violations.append("sent before acceptance")
            else:
                resumed.set()
            return "sent"

        def health_tick():
            turns = iter((True, False))
            with patch.dict(e.SCENE, alive=True), patch.object(e.time, "sleep", side_effect=lambda s: e.SCENE.update(alive=next(turns))):
                e.health()

        lead.send = tick
        target._http, target.send = request, send
        with patch.object(e.socket, "socket"), patch.object(stream, "load", return_value=self.design()):
            try:
                self.assertFalse(stream.play("abcdef01"))
                self.assertTrue(first.wait(2))
                health_tick()
                self.assertIn("restore", e.device_rate(target)["streamError"])
                health_tick()
                self.assertTrue(resumed.wait(2))
                stream._renew(target, stream.stop_flag)
                self.assertFalse(e.device_rate(target)["streamError"])
                self.assertEqual(requests, ["POST", "GET", "POST", "POST", "POST"])
                self.assertEqual(violations, [])
            finally:
                stream.stop()

    def test_9_30_40_fps_share_a_timeline_and_keep_independent_deadlines(self):
        rates = (9, 30, 40)
        for light, fps in zip(self.lights, rates):
            light.playback_fps = fps
        output = self.play(dict(self.design(40), liveFps=40), 30.01)
        for rows, fps in zip(output, rates):
            self.assertEqual(len(rows), 30 * fps + 1)
            for i, (stamp, block) in enumerate(rows):
                self.assertAlmostEqual(stamp, i / fps, delta=.001)
                if i < fps:
                    self.assertAlmostEqual(block[0], i * 120 / fps, delta=1)

    def test_25_fps_keeps_independent_deadlines_and_normal_jitter_does_not_warn(self):
        self.lights[0].playback_fps = 25
        self.lights[1].playback_fps = 20
        warnings = []

        def sample(index, count):
            if index == 0 and count % 25 == 0:
                warnings.extend(row["timingWarning"] for row in self.e.frame_rates()["devices"])
            if index == 0 and count == 50:
                self.now += 0.3  # an isolated pause should not cause warnings

        output = self.play(self.design(25), 31, sample)
        self.assertTrue(warnings)
        self.assertFalse(any(warnings))
        for rows, fps in zip(output, (25, 20, 12)):
            self.assertAlmostEqual(rows[-1][0] - rows[-101][0], 100 / fps, delta=.002)
        self.assertEqual(self.stream.output_rates(self.design(25)), [25, 20, 12])

    def test_slow_follower_warns_then_recovers_on_its_own_clock(self):
        self.lights[0].playback_fps = 25
        seen = {}

        def sample(index, count):
            if index == 0 and count == 161:
                # An unrelated rate change must not restart the slower device's measurement.
                self.lights[1].playback_fps = 20
            if index == 2 and self.now < 12 and count % 4 == 0:
                return "error"  # a missing send on the 12 fps controller
            if index == 0:
                seen[int(self.now)] = [row["timingWarning"] for row in self.e.frame_rates()["devices"]]

        self.play(self.design(25), 27, sample)
        self.assertEqual(seen[8], [False] * 3)
        self.assertEqual(seen[11], [False, False, True])
        self.assertEqual(seen[17], [False, False, True])
        self.assertEqual(seen[26], [False] * 3)
        self.assertEqual(self.stream.output_rates(self.design(25)), [25, 20, 12])

    def test_late_gaps_even_with_good_average_and_steady_low_rate(self):
        for delays in ((.052, .028), (1 / 22,)):
            with self.subTest(delays=delays):
                timing = self.e.OutputTiming(25, 0)
                stamp = 0
                for i in range(300):
                    stamp += delays[i % len(delays)]
                    timing.sent(stamp)
                    if stamp < 10 - 1e-6:
                        self.assertFalse(timing.warning)
                self.assertTrue(timing.warning)

    def test_no_old_warning_after_stop_or_unavailable_device(self):
        def stall(index, count):
            if index == 0:
                self.now += .075
                if count == 120:
                    self.assertTrue(self.e.frame_rates()["devices"][0]["timingWarning"])
                    self.lights[0].down = True
                    self.assertFalse(self.e.frame_rates()["devices"][0]["timingWarning"])
                    self.lights[0].down = False
        sent = self.play(self.design(), 16, stall)
        self.assertGreater(len(sent[0]), 120)
        self.assertFalse(any(d["timingWarning"] for d in self.e.frame_rates()["devices"]))

    def test_repeated_stalls_count_but_one_long_pause_per_window_does_not(self):
        for fps in (9, 12, 15, 20, 25, 30, 40):
            for pauses, expected in ((1, False), (5, True)):
                timing = self.e.OutputTiming(fps, 0)
                for window in range(3):
                    for tick in range(1, 5 * fps + 1):
                        if tick % fps < fps // 4 and tick // fps < pauses:
                            continue
                        timing.sent(window * 5 + tick / fps)
                self.assertEqual(timing.warning, expected, (fps, pauses))

    def test_20_15_12_independent_spacing_shared_motion_and_report(self):
        output = self.play(self.design(), 30.04)
        reports = [c.args[0] for c in self.e.note.call_args_list]
        self.assertTrue(any("600 ticks in 30.00 s" in r and "0 late, 0 missed" in r for r in reports))
        for i, rate in enumerate((20, 15, 12)):
            self.assertEqual(len(output[i]), rate * 30 + 1)
            for k, (stamp, block) in enumerate(output[i]):
                self.assertAlmostEqual(stamp, k / rate, delta=.001)
                if k < rate:
                    self.assertAlmostEqual(block[0], k * 120 / rate, delta=1)
            expected = "Output %d twinkly: %d sent in 30.00 s, 0 limited, 0 skipped, 0 errors" % (i + 1, rate * 30)
            self.assertTrue(any(expected in r and r.endswith("; target %d fps" % rate) for r in reports), reports)

    def test_slow_send_never_bursts_on_another_output(self):
        def delay(index, count):
            if index == 0 and count == 3:
                self.now += .215
        output = self.play(self.design(), 1.5, delay)
        for rows, rate in zip(output, (20, 15, 12)):
            gaps = [b[0] - a[0] for a, b in zip(rows, rows[1:])]
            self.assertGreaterEqual(min(gaps), .5 / rate - 1e-6)
            self.assertGreater(max(gaps), .2)
            self.assertAlmostEqual(gaps[-1], 1 / rate, delta=.001)
            self.assertAlmostEqual(rows[-1][1][0], rows[-1][0] * 120, delta=4)

    def test_rate_change_during_old_design_waiting_for_redraw(self):
        design = self.design(12)
        del design["liveFps"]
        for light in self.lights:
            light.playback_fps = None
        design = self.store(design)
        self.assertEqual((design["fps"], design["liveFps"]), (12, 20))

        def change(index, count):
            if index == 0 and count == 4:
                self.e.frame_rate_settings(dict(target=self.e.member_key(self.lights[0]), fps=15))
        output = self.play(design, 1.4, change)
        for i, rows in enumerate(output):
            self.assertAlmostEqual(rows[2][0] - rows[1][0], 1 / 20, delta=.001)
            self.assertAlmostEqual(rows[-1][0] - rows[-2][0], 1 / (15 if i == 0 else 20), delta=.001)
            self.assertAlmostEqual(rows[-1][1][0], rows[-1][0] * 120, delta=1.2)

    def test_no_rate_change_for_other_types_legacy_files_or_strand_ends(self):
        design = self.design()
        self.lights[1].kind = "govee"
        self.lights[2].kind = "hue"
        self.assertEqual(self.stream.output_rates(design), [20, 12, 12])
        self.lights[0].playback_fps = 9
        self.assertEqual(self.stream.output_rates(dict(self.design(9), liveFps=9)), [9, 12, 12])
        self.lights[0].kind = "hue"
        for light in self.lights:
            light.playback_fps = None
        self.assertEqual(self.stream.output_rates(design), [12] * 3)
        self.assertEqual(self.stream.output_rates(dict(design, liveFps=None)), [20] * 3)
        self.lights[0].kind = "twinkly"
        self.lights[0].playback_fps = 15
        self.assertEqual(self.stream.output_rates(dict(design, id=self.e.ENDS_ID, fps=4)), [4] * 3)

    def test_redraw_changes_source_rate_without_restart_or_phase_reset(self):
        design, fresh = self.design(12), self.design(20, blue=255)
        self.stream.playlist = [design["id"], "abcdef02"]
        self.assertEqual(self.store(fresh)["liveFps"], 20)
        self.assertFalse(self.stream.refresh_frames(design["id"]))
        def replace(index, count):
            if index == 0 and count == 6:
                self.assertFalse(self.stream.refresh_frames("abcdef02"))
                self.assertTrue(self.stream.refresh_frames(design["id"]))
        output = self.play(design, 1.2, replace)
        self.assertEqual(self.stream.playlist, [design["id"], "abcdef02"])
        for rows in output:
            self.assertEqual(rows[0][1][2], 0)
            self.assertEqual(rows[-1][1][2], 255)
            self.assertAlmostEqual(rows[-1][1][0], rows[-1][0] * 120, delta=1.2)
        self.assertFalse(self.stream.redrawn)

    def test_redraw_during_fade_replaces_only_the_incoming_design(self):
        design, incoming = self.design(), self.design(12, "abcdef02", blue=100)
        fresh = self.design(20, "abcdef02", blue=255)
        self.stream.FADE = .4
        def change(index, count):
            if index == 0 and count == 3:
                self.stream.request = incoming
                self.stream.current = incoming["id"]
            if index == 0 and count == 6:
                with patch.object(self.stream, "load", return_value=fresh):
                    self.assertTrue(self.stream.refresh_frames(incoming["id"]))
        output = self.play(design, 1.2, change)
        for rows in output:
            self.assertEqual(rows[0][1][2], 0)
            self.assertEqual(rows[-1][1][2], 255)
            self.assertTrue(any(0 < block[2] < 255 for _, block in rows))
        self.assertEqual(self.stream.current, incoming["id"])
        self.assertFalse(self.stream.redrawn)

    def test_mixed_fade_and_rate_change_keep_the_incoming_effect_on_time(self):
        self.stream.FADE = .4
        # The transition starts at 0.05s. Two strings change output rates while
        # the slower source recording is still fading in.
        incoming = self.design(12, "abcdef02", blue=255)

        def change(index, count):
            if index == 0 and count == 1:
                self.stream.request = incoming
            if index == 0 and count == 5:
                self.lights[1].playback_fps = 20
                self.lights[2].playback_fps = 15
        output = self.play(self.design(), 1.5, change)
        for i, rows in enumerate(output):
            after = (20, 20, 15)[i]
            gaps = [b[0] - a[0] for a, b in zip(rows, rows[1:])]
            self.assertGreater(min(gaps), 1 / after - .001)
            self.assertAlmostEqual(gaps[-1], 1 / after, delta=.001)
            for stamp, block in rows:
                if stamp >= .50:
                    self.assertEqual(block[2], 255)
                    self.assertAlmostEqual(block[0], (stamp - .05) * 120, delta=1.2)


if __name__ == "__main__":
    unittest.main()
