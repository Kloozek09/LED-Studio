// A drawing is saved in stroke order, in runs of local LED numbers (one-based, inclusive).
// A scene may be rearranged. Resolve against its current part offsets, never against a flattened
// index from the day it was painted. An absent or resized part must not light a neighbour.
var LEDPaint = (function () {
  const validKey = key => typeof key === 'string' && /^[a-f0-9]{32}$/.test(key);
  function clean(groups, paint) {
    const result = [];
    if (!Array.isArray(groups)) { return result; }
    let budget = 200000;
    for (const group of groups) {
      if (!group || typeof group.id !== 'string' || group.id.length > 128 ||
          !Number.isSafeInteger(group.n) || group.n < 1 || !Array.isArray(group.runs)) { continue; }
      const runs = [];
      for (const run of group.runs) {
        if (!Array.isArray(run)) { continue; }
        const [a, b, color] = run;
        if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || Math.min(a, b) < 1 ||
            Math.max(a, b) > group.n || (paint && (typeof color !== 'string' || !/^#[a-f0-9]{6}$/i.test(color)))) { continue; }
        budget -= Math.abs(b - a) + 1;
        if (budget < 0) { return []; }
        runs.push(paint ? [a, b, color] : [a, b]);
      }
      if (group.member !== undefined && !validKey(group.member)) { continue; }
      if (runs.length) {
        const copy = {id: group.id, n: group.n, runs};
        if (group.member) { copy.member = group.member; }
        result.push(copy);
      }
    }
    return result;
  }

  function single(layout, n) {
    // A single-device effect nested in a whole scene still uses the empty
    // scene id. Retain each part's controller identities and its global offset.
    if (layout?.parts?.length) { return layout.parts.map(p => ({ ...p, id: '' })); }
    return [{id: '', first: 0, count: n, name: 'My lights', devices: layout?.devices, memberKeys: layout?.memberKeys}];
  }

  // A group of controllers can be reordered without changing its LED count. Keep
  // hardware details out of the script and address each controller locally.
  function members(part) {
    const {id, first, count, devices, memberKeys} = part;
    if (!memberKeys?.length && !(devices?.length > 1)) { return [part]; }
    if (!Array.isArray(memberKeys) || memberKeys.length !== devices?.length ||
        !memberKeys.every(validKey) || new Set(memberKeys).size !== memberKeys.length) { return []; }
    const list = [];
    let offset = 0;
    for (const d of devices) {
      if ((d.offset ?? 0) !== offset || !Number.isSafeInteger(d.leds) || d.leds < 1) { return []; }
      list.push({id, first: first + offset, count: d.leds, member: memberKeys[list.length]});
      offset += d.leds;
    }
    return offset === count ? list : [];
  }

  function addresses(room, n) {
    const byId = new Map();
    for (const part of room || single(null, n)) {
      const list = byId.get(part.id) || new Map();
      const bound = members(part);
      // Never guess when an old unbound drawing or a duplicate key could
      // refer to more than one controller.
      if (bound.length === 1 && !byId.has(part.id)) { list.set(undefined, part); }
      else { list.delete(undefined); }
      for (const m of bound) {
        if (m.member) { list.set(m.member, list.has(m.member) ? null : m); }
      }
      byId.set(part.id, list);
    }
    return group => {
      const member = byId.get(group.id)?.get(group.member);
      return member?.count === group.n ? member : null;
    };
  }

  // The user can explicitly adopt a legacy drawing on the current group, after
  // checking the LED order. Leave records for other devices and missing groups intact.
  function bindLegacy(groups, room, n, paint) {
    const parts = (room || []).filter(p => members(p).length > 1);
    const legacy = group => !group.member && parts.some(p => p.id === group.id && p.count === group.n);
    if (!groups.some(legacy)) { return null; }
    const plain = parts.map(({id, first, count}) => ({id, first, count}));
    const indices = byIndex(room, n);
    const bound = groups.flatMap(group => {
      if (!legacy(group)) { return [group]; }
      const points = unpack([group], plain, n, paint);
      return pack(points, room, n, paint, indices);
    });
    return bound;
  }

  function unpack(groups, room, n, paint) {
    const points = new Map();
    const address = addresses(room, n);
    for (const group of clean(groups, paint)) {
      const part = address(group);
      if (!part) { continue; }
      for (const [a, b, color] of group.runs) {
        for (let k = a; ; k += a < b ? 1 : -1) {
          points.set(part.first + k - 1, paint ? color : true);
          if (k === b) { break; }
        }
      }
    }
    return points;
  }

  function byIndex(room, n) {
    const partsByIndex = new Array(n);
    for (const part of (room || single(null, n)).flatMap(members)) { partsByIndex.fill(part, part.first, part.first + part.count); }
    return partsByIndex;
  }

  // Start a new run when a stroke crosses to another device. Returning to the same device
  // later must not pull the end of a chase ahead of the LEDs on the intervening device.
  function pack(points, room, n, paint, partsByIndex = byIndex(room, n)) {
    const groups = [];
    let previous;
    for (const [index, color] of points) {
      const part = partsByIndex[index];
      if (!part) { continue; }
      const k = index - part.first + 1;
      if (previous !== part) {
        const group = {id: part.id, n: part.count, runs: []};
        if (part.member) { group.member = part.member; }
        groups.push(group);
        previous = part;
      }
      const runs = groups[groups.length - 1].runs, last = runs[runs.length - 1];
      if (last && (!paint || last[2] === color) && Math.abs(k - last[1]) === 1 &&
          (last[0] === last[1] || Math.sign(last[1] - last[0]) === k - last[1])) {
        last[1] = k;
      } else { runs.push(paint ? [k, k, color] : [k, k]); }
    }
    return groups;
  }

  function resolve(groups, room, n, paint) {
    const points = unpack(groups, room, n, paint);
    const mask = new Uint8Array(n);
    const colors = paint ? new Uint32Array(n) : null;
    const order = paint ? new Int32Array(n) : null;
    let size = 0;
    for (const [i, color] of points) {
      mask[i] = 1;
      if (paint) { colors[i] = parseInt(color.slice(1), 16); order[i] = size; }
      size++;
    }
    return {mask, colors, order, size};
  }

  return {clean, pack, unpack, resolve, single, members, addresses, bindLegacy};
})();

Compose.add({
  id: 'paint2d', name: '2D drawing', group: 'Color',
  about: 'Paint individual LEDs. Animate them in the order you drew them.',
  colors: [],
  params: [
    {kind: 'select', key: 'motion', label: 'Motion', options: ['Still', 'Chase', 'Draw on', 'Pulse', 'Sparkle'], def: 0},
    {kind: 'slider', key: 'cycles', label: 'Repeats per loop', min: 1, max: 12, step: 1, def: 1},
    {kind: 'slider', key: 'trail', label: 'Trail (%)', min: 1, max: 100, step: 1, def: 25},
    {kind: 'toggle', key: 'reverse', label: 'Reverse stroke order', def: false}
  ],
  prep(c, x) {
    const first = x.first || 0, draw = x.drawing;
    const order = new Uint32Array(c.n), indices = [];
    for (let i = first; i < first + c.n; i++) {
      if (draw.mask[i] && (!x.mask || x.mask[i])) { indices.push(i); }
    }
    indices.sort((a, b) => draw.order[a] - draw.order[b]);
    indices.forEach((i, rank) => { order[i - first] = rank; });
    return {first, order, count: Math.max(1, indices.length)};
  },
  frame(c, x, t) {
    const s = x.st, span = x.s1 - x.s0, cycles = Math.max(1, Math.round(x.p.cycles));
    const phase = Math.max(0, Math.min(1, (t - x.s0) / span)) * cycles;
    s.t = phase % 1;
    if (x.p.motion !== 1 && x.p.motion !== 2) { return; }
    // One sample can cross many LEDs. Cover the interval up to the next visible
    // sample, including the ends of a shortened or faded clip.
    const step = 1 / c.frames;
    const from = x.visible(t - step) ? phase : 0;
    const to = x.visible(t + step) ? Math.min(cycles, phase + step * cycles / span) : cycles;
    const rank = p => Math.floor(p * s.count + 1e-8);
    const first = Math.min(rank(from), rank(cycles) - 1);
    s.head = first % s.count;
    s.width = Math.max(1, rank(to) - first);
  },
  led(c, x, t, i, o) {
    const s = x.st, j = s.first + i, rgb = x.drawing.colors[j];
    const k = s.order[i];
    const rank = x.p.reverse ? s.count - 1 - k : k;
    let a = 1;
    switch (x.p.motion) {
      case 1: {
        const ahead = (rank - s.head + s.count) % s.count;
        a = ahead < s.width ? 1 : Math.max(0, 1 - (s.count - ahead) / s.count / (x.p.trail / 100));
        break;
      }
      case 2: a = rank < s.head + s.width ? 1 : 0; break;
      case 3: a = 0.55 + 0.45 * Math.cos(s.t * Math.PI * 2); break;
      case 4: a = Math.pow(0.5 + 0.5 * Math.cos((s.t + k * 0.618034) * Math.PI * 2), 5); break;
    }
    o[0] = (rgb >> 16) / 255; o[1] = ((rgb >> 8) & 255) / 255; o[2] = (rgb & 255) / 255; o[3] = a;
  }
});
