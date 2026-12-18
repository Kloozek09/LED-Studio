// Run in Node. No controllers, browser or network needed.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
export function worker(entry) {
  let frame;
  const context = vm.createContext({ postMessage(result) { frame = result; } });
  context.self = context;
  for (const name of ['Color', 'Frame', 'Led', 'Projection', 'Compose', 'LEDPaint', 'FlatEffects', 'Presets']) {
    vm.runInContext(read('runtime/' + name + '.js'), context);
  }
  vm.runInContext(read(entry), context);
  const render = data => {
    context.onmessage({ data });
    assert.equal(frame.type, 'done', frame.message);
    return frame;
  };
  const draw = (layers, coords, parts, {seconds = 3, base = '#000033', ...options} = {}) => {
    const comp = { shape: 'cone', seconds, base, room: !!parts, layers };
    const script = 'var comp = ' + JSON.stringify(comp) +
      '; var settings = Compose.settings(comp); function createAnimation(opts){ return Compose.animation(comp,opts); }';
    const result = render({ script, coords, parts, maxFrameRate: 20, movieCapacity: 60, ...options });
    return Array.from(new Uint8Array(result.data));
  };
  return { draw, render, ...context };
}
