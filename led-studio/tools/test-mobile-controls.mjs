// Run the mobile controls with simulated pointer events and a small local preset list.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
function section(start, end) {
  const a = html.indexOf(start), b = html.indexOf(end, a);
  assert.ok(a >= 0 && b > a, start);
  return html.slice(a, b);
}

let focus;
function element() {
  return {
    value: '', hidden: false, style: { setProperty() {} },
    addEventListener(type, fn) { this[type] = fn; },
    setAttribute(name, value) { this[name] = value; },
    focus() { focus = this; }, blur() { focus = null; }
  };
}
function range(min, max) {
  const track = { ...element(), setPointerCapture() {} };
  return {
    ...element(), min, max, value: '100', track, parentElement: { querySelector: () => track },
    getBoundingClientRect: () => ({ left: 10, width: 200 }),
    set valueAsNumber(v) { this.value = String(v); }
  };
}
const fields = { bright: range(5, 100), speed: range(25, 200), 'bright-out': element(), 'speed-out': element(),
  'search-toggle': element(), 'preset-search': { ...element(), hidden: true } };
const effects = [
  { id: 1, name: 'Star Glow', library: true, cats: ['Christmas'] },
  { id: 2, name: 'Stars', library: false, cats: ['Christmas'] },
  { id: 3, name: 'Moon', library: true }
];
const state = { scene: 'yard', effects, favorites: [2, 3] };
const sent = [];
let results;
const filter = runInNewContext([
  section('// ---- sliders ----', '// The row of categories.'),
  'function show(s) { display(visible(s).map(e => e.id)); }',
  '(t, c) => { tab = t; cat = c; show(state); }'
].join('\n'), {
  state, tab: 'all', cat: '', $: id => fields[id], post: (...args) => sent.push(args),
  setTimeout: () => 1, clearTimeout() {}, display: ids => { results = Array.from(ids); }
});

for (const [field, path] of [[fields.bright, 'brightness'], [fields.speed, 'speed']]) {
  const event = (type, x, y) => field.track['pointer' + type]({
    type: 'pointer' + type, clientX: x, clientY: y, pointerId: 1, button: 0, isPrimary: true
  });
  // A scroll stays a scroll, even if the finger moves sideways later.
  event('down', 20, 40);
  event('move', 25, 29);
  event('move', 100, 20);
  event('up', 110, 10);
  event('down', 30, 40);
  event('cancel', 30, 40);
  event('up', 30, 40);
  assert.equal(field.value, '100');
  assert.equal(sent.length, 0);

  event('down', 50, 40);
  event('move', 52, 42);
  assert.equal(field.value, '100');
  event('up', 50, 40);
  assert.equal(sent.length, 1);
  assert.equal(sent.pop()[0], path);
  event('down', 50, 40);
  event('move', 170, 44);
  assert.equal(Number(field.value), field.min + 0.8 * (field.max - field.min));
  event('up', 170, 44);
  assert.equal(sent.length, 1);
  assert.equal(sent.pop()[1].value, Number(field.value));
  field.disabled = true;
  event('down', 10, 40);
  event('up', 10, 40);
  assert.equal(sent.length, 0);
}

const toggle = fields['search-toggle'], search = fields['preset-search'];
toggle.click();
assert.equal(focus, search);
search.value = '  sTaR ';
search.input();
assert.deepEqual(results, [1, 2]);
filter('fav', 'Christmas');
assert.deepEqual(results, [2]);
filter('list', 'Christmas');
assert.deepEqual(results, [1]);
search.value = 'moon';
search.input();
assert.deepEqual(results, []);
filter('all', '');
assert.deepEqual(results, [3]);
search.keydown({ key: 'Escape', preventDefault() {} });
assert.equal(search.hidden, true);
assert.equal(search.value, '');
assert.equal(focus, toggle);
assert.deepEqual(results, [1, 2, 3]);
assert.equal(sent.length, 0);
console.log('Mobile slider gestures, preset search, categories, favorites and playlist filtering passed.');
