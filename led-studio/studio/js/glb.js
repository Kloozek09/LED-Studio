// Reads a small 3D model in the .glb form: its triangles, their facing, and the colour of each part.
// Only what such a model of a light needs: one file, plain triangles, no textures, no moving parts.

export async function loadGlb(url) {
  const res = await fetch(url);
  if (!res.ok) { throw new Error('the model could not be loaded'); }
  const data = await res.arrayBuffer(), view = new DataView(data);
  if (view.getUint32(0, true) !== 0x46546C67) { throw new Error('that is not a .glb model'); }
  let at = 12, json = null, bin = null;
  while (at + 8 <= data.byteLength) {
    const length = view.getUint32(at, true), kind = view.getUint32(at + 4, true);
    if (kind === 0x4E4F534A) { json = JSON.parse(new TextDecoder().decode(new Uint8Array(data, at + 8, length))); }
    else if (kind === 0x004E4942) { bin = data.slice(at + 8, at + 8 + length); }
    at += 8 + length + ((4 - length % 4) % 4);
  }
  if (!json || !bin) { throw new Error('the model has nothing in it'); }

  const numbers = (index, width) => {
    const a = json.accessors[index], v = json.bufferViews[a.bufferView], from = (v.byteOffset || 0) + (a.byteOffset || 0);
    if (a.componentType === 5126) { return new Float32Array(bin, from, a.count * width); }
    if (a.componentType === 5125) { return new Uint32Array(bin, from, a.count * width); }
    if (a.componentType === 5123) { return new Uint16Array(bin, from, a.count * width); }
    throw new Error('the model uses a kind of number this does not read');
  };

  const parts = [];
  for (const mesh of json.meshes || []) {
    for (const p of mesh.primitives || []) {
      if ((p.mode === undefined ? 4 : p.mode) !== 4 || p.attributes.POSITION === undefined) { continue; }
      let pos = numbers(p.attributes.POSITION, 3), nor = p.attributes.NORMAL === undefined ? null : numbers(p.attributes.NORMAL, 3);
      if (p.indices !== undefined) {                     // spell the triangles out, corner by corner
        const idx = numbers(p.indices, 1), flatPos = new Float32Array(idx.length * 3), flatNor = nor ? new Float32Array(idx.length * 3) : null;
        idx.forEach((v, k) => { flatPos.set(pos.subarray(3 * v, 3 * v + 3), 3 * k); if (nor) { flatNor.set(nor.subarray(3 * v, 3 * v + 3), 3 * k); } });
        pos = flatPos; nor = flatNor;
      }
      if (!nor) {                                        // no facing given: work it out from each triangle
        nor = new Float32Array(pos.length);
        for (let t = 0; t + 8 < pos.length; t += 9) {
          const ax = pos[t + 3] - pos[t], ay = pos[t + 4] - pos[t + 1], az = pos[t + 5] - pos[t + 2], bx = pos[t + 6] - pos[t], by = pos[t + 7] - pos[t + 1], bz = pos[t + 8] - pos[t + 2];
          const n = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx], l = Math.hypot(n[0], n[1], n[2]) || 1;
          for (let k = 0; k < 3; k++) { nor.set([n[0] / l, n[1] / l, n[2] / l], t + 3 * k); }
        }
      }
      const m = (json.materials || [])[p.material] || {}, pbr = m.pbrMetallicRoughness || {}, base = pbr.baseColorFactor || [0.5, 0.5, 0.5, 1], glow = m.emissiveFactor || [0, 0, 0];
      parts.push({ name: m.name || '', positions: Float32Array.from(pos), normals: Float32Array.from(nor), color: base.slice(0, 3), lit: glow[0] + glow[1] + glow[2] > 0.01 });
    }
  }
  if (!parts.length) { throw new Error('the model has no shape in it'); }
  return parts;
}
