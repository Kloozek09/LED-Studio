"""Delayed phone uploads and group clocks, exercised entirely in memory."""
import json
from pathlib import Path
import threading
import unittest
from unittest.mock import Mock, patch

import test_publishing as fixture


class SyncRecovery(unittest.TestCase):
    scene = fixture.Publishing.scene
    request = fixture.Publishing.request
    data = fixture.Publishing.data

    def setUp(self):
        fixture.Publishing.setUp(self)
        self.server.SYNC.update(main=1, other=1)
        self.mark = self.other.map_mark()
        self.sync = {"from": "main", "group": 1, "source": self.left["syncMark"], "target": self.right["syncMark"]}
        for engine in (self.e, self.other):
            engine.on_all = Mock(return_value=({}, []))

    def upload(self, value, partner=True):
        bundle = self.data(value=value, settings=[{"value": value}])
        if partner:
            end = 4 + int.from_bytes(bundle[:4], "big")
            head = json.dumps(dict(json.loads(bundle[4:end]), sync=self.sync)).encode()
            bundle = len(head).to_bytes(4, "big") + head + bundle[end:]
        return self.request("/api/publish", bundle, target="other", mark=self.mark)[0]

    def test_unlinked_partner_rejects_stale_save_but_accepts_direct_edit(self):
        self.assertEqual(self.upload(21), 200)
        self.assertIsNone(self.server.set_sync("other", 0))
        self.assertEqual(self.other.map_mark(), self.mark)
        self.assertEqual(self.upload(88), 409)
        self.assertEqual(self.other.read_design(self.uid)["settings"], [{"value": 21}])
        self.assertEqual(self.upload(75, partner=False), 200)

    def test_leave_and_rejoin_or_regroup_rejects_old_membership(self):
        self.assertIsNone(self.server.set_sync("main", 0))
        self.server.SYNC["main"] = 1
        self.assertEqual(self.upload(81), 409)
        self.sync["source"] = self.left["syncMark"]
        self.server.SYNC.update(main=2, other=2)
        self.assertEqual(self.upload(82), 409)
        self.assertFalse(Path(self.other.LIBRARY, self.uid + ".bin").exists())

    def test_group_changes_while_converting_frames(self):
        split = self.other.split_frames
        def detach(raw):
            self.server.set_sync("main", 0)
            return split(raw)
        with patch.object(self.other, "split_frames", side_effect=detach):
            self.assertEqual(self.upload(88), 409)

    def set_group(self, minutes):
        body = {"minutes": minutes}
        current = self.server.mirror(self.left, "/api/sleep", body)
        self.assertEqual(self.e.apply_action("/api/sleep", body, current), [])
        a, b = self.e.recall(), self.other.recall()
        self.assertEqual(a["sleep_at"], b["sleep_at"])
        self.assertEqual(a["sleep_id"], b["sleep_id"])
        return a["sleep_at"], a["sleep_id"]

    def test_staggered_sleep_clocks_only_stop_once(self):
        event = self.set_group(1)
        sent = threading.Event()
        self.other.on_all.side_effect = lambda *args: (sent.set() or {}, [])
        with patch.object(self.e.CLOCK_STOP, "wait", side_effect=[False, True]), \
                patch.object(self.e.time, "time", return_value=event[0] + 1):
            self.e.clockwork()
        self.assertTrue(sent.wait(2))
        self.assertEqual(self.e.recall()["sleep_at"], 0)
        self.assertEqual(self.other.recall()["sleep_at"], 0)
        self.e.power(True)
        self.other.power(True)
        self.assertIsNone(self.other.SCENE["sleep"](expired=event))
        for engine in (self.e, self.other):
            self.assertEqual(engine.on_all.call_count, 2)

    def test_same_deadline_new_timer_and_cancellation_win(self):
        with patch.object(self.server.time, "time", return_value=100):
            original = self.set_group(1)
            fresh = self.set_group(1)
        self.assertNotEqual(original, fresh)
        self.assertIsNone(self.e.SCENE["sleep"](expired=original))
        self.assertEqual(self.other.recall()["sleep_id"], fresh[1])
        self.set_group(0)
        self.assertIsNone(self.other.SCENE["sleep"](expired=fresh))
        self.e.on_all.assert_not_called()

    def test_sleep_write_rolls_back_group(self):
        original = self.set_group(5)
        write = self.server.write_json
        def fail(path, value):
            if path == self.other.MEMORY:
                raise PermissionError()
            write(path, value)
        with patch.object(self.server, "write_json", side_effect=fail), self.assertRaises(PermissionError):
            self.set_group(20)
        for engine in (self.e, self.other):
            self.assertEqual(engine.recall()["sleep_id"], original[1])

    def test_full_disk_does_not_block_off_or_the_schedule(self):
        event = self.set_group(1)
        self.e.set_schedule([{"time": "19:00", "action": "off"}])
        with patch.object(self.server, "write_changes", side_effect=OSError), \
                patch.object(self.e.CLOCK_STOP, "wait", side_effect=[False, False, True]), \
                patch.object(self.e.time, "time", return_value=event[0] + 2), \
                patch.object(self.e.time, "strftime", return_value="2026-12-01 19:00"), \
                patch.object(self.e, "run_scheduled") as scheduled:
            self.e.clockwork()
            self.assertIsNone(self.other.SCENE["sleep"](expired=event))
        scheduled.assert_called_once()
        self.e.on_all.assert_called_once()
        self.assertIsNone(self.e.SCENE["sleep"](expired=event))
        self.assertEqual(self.other.recall()["sleep_at"], 0)

    def test_legacy_sleep_deadlines_are_coalesced_within_one_tick(self):
        self.e.remember(sleep_at=100)
        self.other.remember(sleep_at=100.1)
        self.assertTrue(self.e.SCENE["sleep"](expired=(100, None)))
        self.assertEqual(self.other.recall()["sleep_at"], 0)
        self.assertIsNone(self.other.SCENE["sleep"](expired=(100.1, None)))
