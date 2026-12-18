// Both pages send one complete design. Keeping the frames binary also keeps large shows
// out of JSON. The server does the controller-specific colour conversion once.
export async function publishDesign(path, scene, layout, design, animation, preview, roomMark = '', redrawBy = '', signal) {
  if (!scene || !layout.revision) { throw new Error('Reload the map and try again.'); }
  let rgb = '';
  for (let i = 0; i < preview.bytes.length; i += 0x8000) {
    rgb += String.fromCharCode(...preview.bytes.subarray(i, i + 0x8000));
  }
  const meta = new TextEncoder().encode(JSON.stringify({
    ...design, fps: animation.fps, frames: animation.frameCount || animation.frames,
    preview: { v: preview.v || 1, fps: preview.fps, frames: preview.frames, count: preview.count, xy: preview.xy, rgb: btoa(rgb) }
  }));
  const size = new DataView(new ArrayBuffer(4));
  size.setUint32(0, meta.length);
  const headers = { 'X-Scene': scene, 'X-Map-Mark': layout.revision };
  if (roomMark) { headers['X-Room-Mark'] = roomMark; }
  if (redrawBy) { headers['X-Redraw-By'] = redrawBy; }
  const result = await fetch(path, { method: 'POST', headers, signal, body: new Blob([size.buffer, meta, animation.data], { type: 'application/octet-stream' }) });
  if (!result.ok) {
    const message = (await result.json().catch(() => ({}))).error || 'Could not save this design.';
    throw Object.assign(new Error(message), { status: result.status });
  }
  return result.json();
}
