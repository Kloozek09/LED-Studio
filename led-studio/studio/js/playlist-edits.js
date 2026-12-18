// Each tap edits the displayed playlist immediately. Send those snapshots in order, using
// only the revision returned for our own last write to that same displayed object.
export function playlistQueue() {
  let tail = Promise.resolve();
  const stale = new WeakSet();
  return function submit(playlist, snapshot, send) {
    const result = tail.then(async () => {
      if (stale.has(playlist)) { return null; }  // a failed edit invalidates only this playlist
      const body = JSON.parse(snapshot);
      if (playlist) { body.revision = playlist.revision; }
      // One lost response must not block every later edit in the tab.
      const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 30000);
      try {
        const data = await send(body, controller.signal);
        if (playlist && data.committed) { playlist.revision = data.committed; }
        return data;
      } catch (err) {
        if (controller.signal.aborted) { throw new Error('The playlist save timed out. Check your changes.'); }
        throw err;
      } finally { clearTimeout(timer); }
    });
    tail = result.catch(() => { if (playlist) { stale.add(playlist); } });
    return result;
  };
}
