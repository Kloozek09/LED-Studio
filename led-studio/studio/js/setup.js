// The setup wizard: finds the lights on the network, lets the user choose a group (or one set), reads its
// 3D map from the lights and stores the result as this server's setup. It opens by itself the first time LED Studio
// is used and can be opened again from "Setup Wizard". It only reads from the lights; nothing on them changes.
import { TreeViewer } from './viewer.js';

const SET_COLORS = [[255, 70, 60], [70, 220, 110], [70, 140, 255], [255, 200, 40], [255, 90, 190], [60, 220, 220], [190, 130, 255], [255, 150, 60]];

function el(tag, props, ...kids) {
  const node = document.createElement(tag);
  Object.assign(node, props || {});
  for (const k of kids) { if (k !== null && k !== undefined && k !== false) { node.append(k); } }
  return node;
}
const lights = (n) => Number(n).toLocaleString() + (n === 1 ? ' light' : ' lights');

async function ask(path, body) {
  const res = await fetch('api/setup/' + path, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const text = await res.text();
  if (!res.ok) { throw new Error(text || 'The server did not answer.'); }
  return JSON.parse(text);
}

// Every scene with its devices, so "Previously added" can show all the lights that are set up, not only the
// ones in the scene that is open.
async function fetchScenes(w) {
  try { w.scenes = ((await (await fetch('api/scenes')).json()).scenes || []).filter((s) => s.setup); } catch (err) { /* keeps what it had */ }
}

let open = null;      // the wizard that is showing, if any

// status: what the server says about its setup now. firstRun: nothing is set up, so the wizard cannot be closed.
export function openSetup(status, firstRun) {
  if (open) { return; }
  const w = { status, firstRun, found: null, extra: [], choice: null, read: null, viewer: null, alive: true, frame: 0, scenes: null, at: '', into: '' };
  open = w;
  w.body = el('div', { className: 'setup-body' });
  w.steps = el('p', { className: 'setup-steps' });
  w.card = el('section', { className: 'setup-card' }, w.steps, w.body);
  w.root = el('div', { className: 'setup', id: 'setup' }, w.card);
  w.root.setAttribute('role', 'dialog');
  w.root.setAttribute('aria-modal', 'true');
  w.root.setAttribute('aria-label', 'Set up your lights');
  document.body.append(w.root);
  w.root.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !w.firstRun) { close(w); } });
  welcome(w);
  fetchScenes(w).then(() => { if (w.alive && w.at === 'welcome') { welcome(w); } });
}

function close(w) {
  w.alive = false;
  cancelAnimationFrame(w.frame);
  w.root.remove();
  open = null;
}

// Replaces what the card shows. buttons: [label, handler, 'primary' | 'quiet' | undefined, disabled]
function show(w, step, title, parts, buttons) {
  cancelAnimationFrame(w.frame);
  w.viewer = null;
  w.steps.textContent = step ? `Step ${step} of 4` : '';
  w.body.textContent = '';
  const heading = el('h2', { textContent: title, tabIndex: -1 });
  const row = el('div', { className: 'setup-buttons' });
  for (const [label, handler, kind, disabled] of buttons) {
    const b = el('button', { type: 'button', textContent: label, className: kind || '', disabled: !!disabled });
    b.addEventListener('click', handler);
    row.append(b);
  }
  w.body.append(heading, ...parts.filter(Boolean), row);
  heading.focus();
  return row;
}

// A fold-away card for the lights that are already set up, so they stay out of the way of new ones.
function previouslyAdded(count, open, ...inside) {
  inside = inside.filter(Boolean);
  const summary = el('summary', {}, el('span', { textContent: 'Previously added' }), el('span', { className: 'pill', textContent: String(count) }));
  return el('details', { className: 'setup-prev', open: !!open }, summary, el('div', { className: 'setup-prev-body' }, ...inside));
}

// ---------- 1: before you start ----------

function welcome(w) {
  w.at = 'welcome';
  // every scene's devices; until that list has arrived, the open scene's
  const scenes = w.scenes || (w.status && w.status.configured ? [{ name: w.status.name || 'This scene', leds: w.status.leds, devices: w.status.controllers }] : []);
  const count = scenes.reduce((n, s) => n + s.devices.length, 0), total = scenes.reduce((n, s) => n + s.leds, 0);
  const now = count ? previouslyAdded(count, false,
    el('p', { className: 'setup-hint', textContent: `Already set up: ${lights(total)} in ${scenes.length === 1 ? 'one scene' : scenes.length + ' scenes'}. Close this to keep them as they are, or carry on to add lights or read a map again.` }),
    ...scenes.map((s) => el('div', { className: 'setup-scene' }, el('strong', { textContent: s.name }),
      ...s.devices.map((c) => el('span', { className: 'setup-device' }, el('b', { textContent: c.name }), ` · ${lights(c.leds)} · ${where(c.ip)}`))))) : null;
  const todo = el('ol', { className: 'setup-list' },
    el('li', {}, el('b', { textContent: 'Add your lights to your home Wi-Fi using their default app.' })),
    el('li', {}, el('b', { textContent: 'Group them, if you have more than one set.' }), ' Sets that make up one display should be joined into one group in that app.'),
    el('li', {}, el('b', { textContent: 'Map them in 3D.' }), ' Use the app\'s 3D mapping on the group. The effects here are drawn in 3D, so the better the map, the better they look.'));
  show(w, 1, 'Set up your lights', [
    todo,
    el('p', { className: 'setup-hint', textContent: 'The lights must be switched on, and on the same network as this server. Setting up only reads from the lights; nothing on them is changed.' }),
    now
  ], [
    w.firstRun ? null : ['Close', () => close(w), 'quiet'],
    ['Add Govee Lights', () => goveeFind(w)],
    ['Add Hue Lights', () => hueFind(w)],
    ['Add Twinkly Lights', () => { w.back = w.again = null; find(w); }, 'primary']
  ].filter(Boolean));
}

// ---------- 2: find and choose ----------

async function find(w) {
  w.at = 'find';
  fetchScenes(w);
  show(w, 2, 'Looking for your lights…', [el('p', { className: 'setup-hint', textContent: 'Asking every set of lights on the network to answer. This takes a few seconds.' })],
    [['Back', () => welcome(w), 'quiet']]);
  try {
    w.found = await ask('find', { ips: w.extra });
  } catch (err) {
    if (!w.alive || w.at !== 'find') { return; }          // they went Back while it was searching
    show(w, 2, 'The search did not work', [el('p', { className: 'setup-bad', textContent: err.message })], [['Back', () => welcome(w), 'quiet'], ['Search again', () => find(w), 'primary']]);
    return;
  }
  if (w.alive && w.at === 'find') { choose(w); }
}

function choose(w, problem) {
  w.at = 'choose';
  const f = w.found, byIp = new Map(f.devices.map((d) => [d.ip, d]));
  const list = el('div', { className: 'setup-choices' }), all = [], old = [];
  let next = null;
  const pick = (choice, card) => {
    w.choice = choice;
    for (const c of all) { c.classList.toggle('on', c === card); c.setAttribute('aria-checked', String(c === card)); }
    if (next) { next.disabled = false; }
  };
  const inUse = (choice) => choice.ips.every((ip) => byIp.get(ip) && byIp.get(ip).scene);      // every set is already in some scene
  f.choices.forEach((choice) => {
    const members = choice.ips.map((ip) => byIp.get(ip));
    const title = choice.kind === 'group' ? `Group of ${members.length} · ${lights(choice.leds)}` : `${members[0].name} · ${lights(choice.leds)}`;
    const card = el('button', { type: 'button', className: 'setup-choice' }, el('strong', { textContent: title }));
    card.setAttribute('role', 'radio');
    card.setAttribute('aria-checked', 'false');
    for (const d of members) {
      const what = [lights(d.leds), d.profile, d.product, d.ip];
      if (choice.kind === 'group' && d.group.leader) { what.unshift('leads the group'); }
      if (choice.kind === 'single') { what.unshift('not in a group'); }
      card.append(el('span', { className: 'setup-device' }, choice.kind === 'group' ? el('b', { textContent: d.name }) : null, (choice.kind === 'group' ? ' · ' : '') + what.filter(Boolean).join(' · ')));
    }
    if (!choice.complete) {
      card.append(el('span', { className: 'setup-warn', textContent: `This group has ${lights(choice.expected)} in the lights' own app, but only ${lights(choice.leds)} answered. A set may be switched off or out of Wi-Fi range.` }));
    }
    if (choice.kind === 'group' && !choice.hasLeader) {
      card.append(el('span', { className: 'setup-warn', textContent: 'The set that leads this group did not answer.' }));
    }
    if (members.some((d) => !d.signedIn)) {
      card.append(el('span', { className: 'setup-warn', textContent: 'One of these would not let the server sign in, so its group could not be checked.' }));
    }
    const owners = [...new Set(members.map((d) => d.scene).filter(Boolean))];
    if (owners.length) { card.append(el('span', { className: 'setup-tag', textContent: 'Scene: ' + owners.join(', ') })); }
    card.addEventListener('click', () => pick(choice, card));
    all.push(card);
    if (inUse(choice)) { old.push(card); } else { list.append(card); }
  });
  list.setAttribute('role', 'radiogroup');
  const fresh = all.length - old.length;
  // lights that are set up but did not answer this search (switched off, say) are still listed
  const away = [];
  for (const sc of w.scenes || []) {
    for (const d of sc.devices) {
      if (!byIp.has(d.ip) && (d.type || 'twinkly') === 'twinkly') { away.push(el('span', { className: 'setup-device' }, el('b', { textContent: d.name }), ` · ${sc.name} · ${lights(d.leds)} · ${where(d.ip)} · did not answer just now`)); }
    }
  }
  const previous = old.length + away.length ? previouslyAdded(old.length + away.length, !fresh,
    old.length ? el('p', { className: 'setup-hint', textContent: 'Already set up. Choose one to read its map again, for example after re-mapping it in the lights\' own app.' }) : null, ...old,
    away.length ? el('div', { className: 'setup-scene' }, ...away) : null) : null;

  const address = el('input', { type: 'text', placeholder: '192.168.1.50', inputMode: 'decimal', autocomplete: 'off' });
  address.setAttribute('aria-label', 'Address of a set of lights');
  const add = el('button', { type: 'button', textContent: 'Add' });
  const addNow = () => {
    const ip = address.value.trim();
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) { choose(w, 'That does not look like an address. It should be four numbers, such as 192.168.1.50.'); return; }
    if (!w.extra.includes(ip)) { w.extra.push(ip); }
    find(w);
  };
  add.addEventListener('click', addNow);
  address.addEventListener('keydown', (e) => { if (e.key === 'Enter') { addNow(); } });

  const none = !f.choices.length;
  const row = show(w, 2, none ? 'No lights answered' : fresh ? 'Choose your lights' : 'No new lights found', [
    none
      ? el('p', { textContent: 'Check the lights are switched on and on the same Wi-Fi as this server, then search again. Lights that have only just been plugged in can take a minute to join the Wi-Fi.' })
      : !fresh ? el('p', { textContent: 'Everything that answered is already set up. If you were expecting new lights, check they are switched on and on the Wi-Fi, then search again.' })
      : el('p', { textContent: fresh === 1 ? 'This is what answered. Select it to carry on.' : 'These answered. Choose the group (or the single set) you want LED Studio to play on.' }),
    fresh ? list : null,
    problem ? el('p', { className: 'setup-bad', textContent: problem }) : null,
    el('details', { className: 'setup-more', open: none }, el('summary', { textContent: 'Lights missing from the list?' }),
      el('p', { className: 'setup-hint', textContent: 'Type the address of one set. The lights\' own app shows it in that device\'s details, as "IP address".' }),
      el('div', { className: 'setup-line' }, address, add)),
    previous
  ], [
    ['Back', () => welcome(w), 'quiet'],
    ['Search again', () => find(w)],
    ['Read these lights', () => read(w), 'primary', true]
  ]);
  next = row.lastElementChild;
  if (none) { next.hidden = true; }
  w.choice = null;
  const only = f.choices.filter((c) => !inUse(c));
  if (only.length === 1 && only[0].complete) { pick(only[0], list.firstElementChild); }      // one new set: select it straight away
}

// ---------- Govee lights: find one, say how many sections it has, and (for a strip that was cut) where it ends ----------
// A Govee light does not say either of those, so they are asked. These join the ordinary steps again at "Does
// this look like your lights?". Nothing on the light is changed.


async function goveeFind(w) {
  w.at = 'govee-find';
  w.govee = w.govee || { extra: [], devices: [], device: null, sections: 0, shape: 'line', name: '' };
  fetchScenes(w);
  show(w, 2, 'Looking for your Govee lights…', [el('p', { className: 'setup-hint', textContent: 'Asking the Govee lights on your network to answer. This takes a few seconds.' })],
    [['Back', () => welcome(w), 'quiet']]);
  try {
    const found = await ask('govee/find', { ips: w.govee.extra });
    w.govee.devices = found.devices;
    w.govee.test = found.test || null;                  // TEST MODE (temporary: see testmode.py)
  } catch (err) {
    if (!w.alive || w.at !== 'govee-find') { return; }
    show(w, 2, 'The search did not work', [el('p', { className: 'setup-bad', textContent: err.message })], [['Back', () => welcome(w), 'quiet'], ['Search again', () => goveeFind(w), 'primary']]);
    return;
  }
  if (w.alive && w.at === 'govee-find') { goveeDevices(w); }
}

function goveeDevices(w, problem) {
  w.at = 'govee-devices';
  const g = w.govee, list = el('div', { className: 'setup-choices' }), all = [];
  let next = null;
  const pick = (device, card) => {
    if (g.pickedIp !== device.ip) { g.pickedIp = device.ip; g.sections = 0; g.last = 0; g.name = ''; g.spacing = 0; }      // another light: nothing carries over
    g.device = device;
    for (const c of all) { c.classList.toggle('on', c === card); c.setAttribute('aria-checked', String(c === card)); }
    if (next) { next.disabled = false; }
  };
  for (const d of g.devices) {
    const card = el('button', { type: 'button', className: 'setup-choice' }, el('strong', { textContent: d.name }),
      el('span', { className: 'setup-device', textContent: [d.sku, d.ip, d.leds ? lights(d.leds) : ''].filter(Boolean).join(' · ') }),
      d.scene ? el('span', { className: 'setup-tag', textContent: 'Scene: ' + d.scene }) : null);
    card.setAttribute('role', 'radio');
    card.setAttribute('aria-checked', 'false');
    card.addEventListener('click', () => pick(d, card));
    all.push(card);
    list.append(card);
  }
  list.setAttribute('role', 'radiogroup');
  const address = el('input', { type: 'text', placeholder: '192.168.1.50', inputMode: 'decimal', autocomplete: 'off' });
  address.setAttribute('aria-label', 'Address of a Govee light');
  const add = el('button', { type: 'button', textContent: 'Add' });
  const addNow = () => {
    const ip = address.value.trim();
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) { goveeDevices(w, 'That does not look like an address. It should be four numbers, such as 192.168.1.50.'); return; }
    if (!g.extra.includes(ip)) { g.extra.push(ip); }
    goveeFind(w);
  };
  add.addEventListener('click', addNow);
  address.addEventListener('keydown', (e) => { if (e.key === 'Enter') { addNow(); } });
  const none = !g.devices.length;
  const row = show(w, 2, none ? 'No Govee lights answered' : 'Choose a Govee light', [
    g.test ? goveeTestPanel(w) : null,
    none ? el('p', { textContent: 'A Govee light only answers once "LAN Control" is switched on for it. In the Govee Home app, open the light, tap the settings gear, and switch on LAN Control. Then search again. Not every model has that switch, and on some it only shows once the light\'s firmware is up to date (the Govee Home app offers updates in the same settings).' })
      : el('p', { textContent: g.devices.length === 1 ? 'This light answered. Select it to carry on.' : 'These lights answered. Choose one; the others can be added afterwards, to the same scene or to their own.' }),
    none ? null : list,
    none ? null : el('p', { className: 'setup-hint', textContent: 'A light that is missing needs "LAN Control" switched on in its settings in the Govee Home app. Not every model has that switch, and on some it only shows once the light\'s firmware is up to date (the Govee Home app offers updates in the same settings).' }),
    problem ? el('p', { className: 'setup-bad', textContent: problem }) : null,
    el('details', { className: 'setup-more', open: none }, el('summary', { textContent: 'Know its address?' }),
      el('p', { className: 'setup-hint', textContent: 'Type the light\'s address to ask it directly. LAN Control still has to be on.' }),
      el('div', { className: 'setup-line' }, address, add))
  ], [
    ['Back', () => welcome(w), 'quiet'],
    ['Search again', () => goveeFind(w)],
    ['Continue', () => goveeShape(w), 'primary', true]
  ]);
  next = row.lastElementChild;
  if (none) { next.hidden = true; }
  g.device = null;
  if (g.devices.length === 1) { pick(g.devices[0], list.firstElementChild); }
}

// TEST MODE, temporary: to be removed when the owner says so (see testmode.py). A server started with --test finds
// only pretend Govee lights; this adds one of any model in the model info database, or clears them.
function goveeTestPanel(w) {
  const t = w.govee.test;
  const pick = el('select', { id: 'govee-pretend' });
  pick.setAttribute('aria-label', 'Model of the pretend light');
  const group = (label, list) => {
    const box = el('optgroup', { label });
    for (const m of list) { box.append(el('option', { value: m.sku, textContent: `${m.sku}${m.name ? ' · ' + m.name : ''}${m.shape ? ' (' + m.shape + ')' : ''}` })); }
    return box;
  };
  pick.append(group('Known light by light', t.models.filter((m) => m.known)), group('Others (set up as before)', t.models.filter((m) => !m.known)));
  if (w.govee.pretendLast) { pick.value = w.govee.pretendLast; }
  const said = el('p', { className: 'setup-bad' });
  const act = async (body) => {
    try { await ask('govee/pretend', body); } catch (err) { said.textContent = err.message; return; }
    goveeFind(w);
  };
  const add = el('button', { type: 'button', textContent: 'Add pretend light' });
  add.addEventListener('click', () => { w.govee.pretendLast = pick.value; act({ sku: pick.value }); });
  const clear = el('button', { type: 'button', textContent: 'Clear pretend lights' });
  clear.addEventListener('click', () => act({ clear: true }));
  return el('div', { className: 'setup-more' },
    el('p', { className: 'setup-warn', textContent: 'TEST MODE: only pretend Govee lights are found here, and nothing is sent to a real light. Add a pretend light of any model, then choose it below and carry on as with a real one.' }),
    el('div', { className: 'setup-line' }, pick, add, t.lights.length ? clear : null),
    said);
}

function goveeShape(w, problem) {
  const g = w.govee, d = g.device;
  if (!d) { return; }
  w.at = 'govee-shape';
  const nameInput = el('input', { type: 'text', value: g.name || d.name, maxLength: 40, id: 'govee-name' });
  const sections = el('input', { type: 'number', min: 1, max: 100, step: 1, value: Math.min(100, g.sections || d.sections || d.leds || 20), id: 'govee-sections', inputMode: 'numeric' });
  if (d.known) {
    // A light whose make-up LED Studio knows: only its name is asked.
    const keepName = () => { g.name = nameInput.value.trim(); g.sections = d.known.sections; g.shape = 'line'; };
    show(w, 2, 'Name this light', [
      el('p', { textContent: `LED Studio knows this light, the ${d.known.what}: ${d.known.sections} sections, placed on its own shape. ${d.known.note}` }),
      el('div', { className: 'setup-name' }, el('label', { htmlFor: 'govee-name', textContent: 'Name' }), nameInput),
      problem ? el('p', { className: 'setup-bad', textContent: problem }) : null
    ], [
      ['Back', () => { keepName(); goveeDevices(w); }, 'quiet'],
      ['Continue', () => { keepName(); goveeRead(w); }, 'primary']
    ]);
    return;
  }
  if (d.pixels) {
    // A light LED Studio knows LED by LED (a net, a string of bulbs): it is drawn with all of them, in its own shape
    // if it has one. What is asked: how many colors to send it at a time (it may take fewer than it has LEDs, and
    // then each color goes to an even run of them), and for a shape, the order its LEDs are wired in.
    sections.max = Math.min(100, d.pixels);
    const order = d.shaped ? el('select', { id: 'govee-order' }) : null;
    if (order) {
      for (const o of d.shaped.orders) { order.append(el('option', { value: o.id, textContent: o.label })); }
      order.value = g.order && d.shaped.orders.some((o) => o.id === g.order) ? g.order : d.shaped.orders[0].id;
    }
    // A string whose bulbs LED Studio knows but not how far apart they are: that is asked, as for any string.
    const gapAsked = !d.shaped && !d.spacing && !d.gapKnown;
    const gapInput = gapAsked ? el('input', { type: 'number', min: 0.2, max: 200, step: 0.01, value: g.spacing || '', id: 'govee-gap', inputMode: 'decimal', placeholder: 'cm' }) : null;
    const keepKnown = () => { g.name = nameInput.value.trim(); g.sections = Math.round(Number(sections.value)); g.shape = 'line';
      g.spacing = gapInput ? Number(gapInput.value) || 0 : 0; g.order = order ? order.value : ''; };
    const unit = d.unit || 'LEDs';                  // what its points are called: bulbs, lights or LEDs
    const per = () => { const n = Math.round(Number(sections.value)); return n >= 1 && n <= d.pixels ? d.pixels / n : 0; };
    const share = el('p', { className: 'setup-hint' });
    const tell = () => { const k = per(); share.textContent = !k ? '' : k === 1 ? `One color for each of its ${d.pixels} ${unit}.`
      : `Each color lights a run of about ${Math.round(k * 10) / 10} ${unit}; LED Studio still draws all ${d.pixels}.`; };
    sections.addEventListener('input', tell);
    tell();
    show(w, 2, 'LED Studio knows this light', [
      el('p', {}, el('b', { textContent: d.product || 'This light' }), `: each of its ${d.pixels} ${unit} can show its own color, and LED Studio draws all of them${d.shaped ? ', in the light\'s own shape' : ''}.`),
      d.about ? el('p', { className: 'setup-hint', textContent: d.about }) : null,
      d.live === false ? el('p', { className: 'setup-bad', textContent: 'Govee does not list this kind of light for live colors from a computer, which is how LED Studio plays effects. It may show nothing; the next step will tell.' }) : null,
      el('div', { className: 'setup-name' }, el('label', { htmlFor: 'govee-name', textContent: 'Name' }), nameInput),
      el('div', { className: 'setup-name' }, el('label', { htmlFor: 'govee-sections', textContent: 'Colors at a time' }), sections),
      el('p', { className: 'setup-hint', textContent: `How many colors the light is sent at a time: at most ${d.pixels <= 100 ? 'one for each of its ' + d.pixels + ' ' + unit : '100, the most LED Studio sends'}. A light ignores a number it cannot take, and the next step shows whether it took this one.` }),
      share,
      gapInput ? el('div', { className: 'setup-name' }, el('label', { htmlFor: 'govee-gap', textContent: 'Distance between lights (cm)' }), gapInput) : null,
      gapInput ? el('p', { className: 'setup-hint', textContent: 'Govee does not say how far apart this light\'s bulbs are. Measure from the middle of one to the middle of the next.' }) : null,
      order ? el('div', { className: 'setup-name' }, el('label', { htmlFor: 'govee-order', textContent: 'Wiring order' }), order) : null,
      order ? el('p', { className: 'setup-hint', textContent: 'Govee does not say which way the LEDs are wired, so this is LED Studio\'s best guess. The next step lights one stretch at a time: if the first one is not where this order starts, come back and choose another.' }) : null,
      problem ? el('p', { className: 'setup-bad', textContent: problem }) : null
    ], [
      ['Back', () => { keepKnown(); goveeDevices(w); }, 'quiet'],
      ['Continue', () => {
        keepKnown();
        if (gapAsked && !(g.spacing >= 0.2 && g.spacing <= 200)) { goveeShape(w, 'Give the distance between its lights in centimeters: measure from the middle of one to the middle of the next.'); return; }
        g.last = 0; goveeLast(w);
      }, 'primary']
    ]);
    return;
  }
  // How far apart its lights are: LED Studio knows it for some kinds; for the rest it has to be told, so that the
  // Scene Builder can draw the light at its real length and bend it without stretching it.
  const gap = el('input', { type: 'number', min: 0.2, max: 200, step: 0.01, value: g.spacing || '', id: 'govee-gap', inputMode: 'decimal', placeholder: 'cm' });
  if (d.fixed) { sections.value = d.fixed; sections.readOnly = true; }
  if (d.sections > 100) { sections.max = d.sections; }      // a kind known to take more than the usual most
  const keep = () => { g.name = nameInput.value.trim(); g.sections = d.fixed || Math.round(Number(sections.value)); g.shape = 'line';      // laid out straight; it is bent into shape in the Scene Builder
    g.spacing = d.spacing || d.gapKnown ? 0 : Number(gap.value) || 0; };
  show(w, 2, 'Describe this light', [
    el('p', { textContent: 'A Govee light does not say how it is made, so tell LED Studio here. It can be changed later by running this setup again. The light is laid out straight; bend it into its real shape in the Scene Builder.' }),
    d.live === false ? el('p', { className: 'setup-bad', textContent: `Govee does not list this kind of light${d.product ? ' (' + d.product + ')' : ''} for live colors from a computer, which is how LED Studio plays effects. It may show nothing; the next step will tell.` }) : null,
    el('div', { className: 'setup-name' }, el('label', { htmlFor: 'govee-name', textContent: 'Name' }), nameInput),
    el('div', { className: 'setup-name' }, el('label', { htmlFor: 'govee-sections', textContent: 'Sections' }), sections),
    el('p', { className: 'setup-hint', textContent: d.fixed ? `This kind of light takes ${d.fixed} sections and no other number, so there is nothing to choose.`
      : 'How many stretches of the light can each show their own color. The Govee app shows them when you color the light by section. If you are not sure, 20 is a good start: a light ignores a number it cannot do, and the next step shows whether it took this one.' }),
    d.spacing || d.gapKnown ? null : el('div', { className: 'setup-name' }, el('label', { htmlFor: 'govee-gap', textContent: 'Distance between lights (cm)' }), gap),
    problem ? el('p', { className: 'setup-bad', textContent: problem }) : null
  ], [
    ['Back', () => { keep(); goveeDevices(w); }, 'quiet'],
    ['Continue', () => { keep(); g.last = 0; goveeCut(w); }, 'primary']
  ]);
}

// "Has it been cut shorter?" A strip that has is taken to "Find the last light". So is any light whose number of
// sections is not known for certain, since that step is also what shows whether the light takes the number.
function goveeCut(w) {
  const g = w.govee, d = g.device;
  const sure = d.fixed || (d.sections && g.sections === d.sections && d.tries && d.tries[0] === d.sections);
  if (!sure) { goveeLast(w); return; }
  w.at = 'govee-cut';
  show(w, 2, 'Has this light been cut shorter?', [
    el('p', { textContent: 'Some strips can be trimmed to fit. A strip that has been cut still spreads its colors over its full, original length, so LED Studio needs to know where yours really ends.' }),
    el('p', { className: 'setup-hint', textContent: 'If you are not sure, choose "Yes": the next step lights one section at a time, and you will see whether the end is missing.' })
  ], [
    ['Back', () => goveeShape(w), 'quiet'],
    ['No, it is its full length', () => { g.last = 0; goveeRead(w); }],
    ['Yes, find where it ends', () => goveeLast(w), 'primary']
  ]);
}

// "Find the last light": one section is lit white (the rest dim blue) and stepped along the light from here, by
// someone who can see it. It shows that the light takes this number of sections at all, and, for a strip that has
// been cut short, where it really ends: a cut strip still spreads its colors over every section it was made with,
// so the ones past the cut are simply not there.
async function goveeLast(w, problem) {
  const g = w.govee, d = g.device;
  if (!(g.sections >= 1 && (g.sections <= 100 || g.sections === d.sections))) { goveeShape(w, 'The number of sections must be between 1 and 100.'); return; }
  w.at = 'govee-last';
  const n = g.sections;
  // (from the first section for a light known LED by LED, to see where its wiring starts; else from the last)
  let k = d.pixels ? 0 : Math.min(n - 1, Math.max(0, (g.last || n) - 1));
  const big = el('p', { className: 'setup-count' }), said = el('p', { className: 'setup-hint' });
  const done = () => ask('govee/step', { ip: d.ip, done: true }).catch(() => {});
  const go = async (to) => {
    k = Math.min(n - 1, Math.max(0, to));
    big.textContent = `White now: section ${k + 1} of ${n}`;
    if (d.pixels && n < d.pixels) {         // which of its LEDs that is, as the light shares the colors out
      const first = Math.floor(k * d.pixels / n) + 1, last = Math.floor((k + 1) * d.pixels / n);
      const units = d.unit || 'LEDs', one = units.replace(/s$/, ''), name = (s) => s.charAt(0).toUpperCase() + s.slice(1);
      big.textContent += first === last ? ` (${name(one)} ${first} of ${d.pixels})` : ` (${name(units)} ${first} to ${last} of ${d.pixels})`;
    }
    try {
      const r = await ask('govee/step', { ip: d.ip, sku: d.sku, sections: n, k });
      if (w.at !== 'govee-last') { return; }
      said.className = r.showing ? 'setup-hint' : 'setup-bad';
      said.textContent = r.showing ? '' : 'The light answers but says it is not showing what it is sent. Check that LAN Control is still on for it in the Govee Home app.';
    } catch (err) {
      if (w.at === 'govee-last') { said.className = 'setup-bad'; said.textContent = err.message; }
    }
  };
  const moves = el('div', { className: 'setup-line setup-steps' });
  for (const [label, to] of [['First', () => 0], ['−10', () => k - 10], ['−1', () => k - 1], ['+1', () => k + 1], ['+10', () => k + 10], ['Last', () => n - 1]]) {
    const b = el('button', { type: 'button', textContent: label });
    b.addEventListener('click', () => go(to()));
    moves.append(b);
  }
  // Other numbers of sections to try, likeliest first, for a light whose number is not known for certain.
  const others = el('div', { className: 'setup-line setup-steps' });
  for (const count of (d.tries || [20, 10, 15, 12, 40, 30]).filter((c) => c !== n)) {
    const b = el('button', { type: 'button', textContent: String(count) });
    b.addEventListener('click', () => { g.sections = count; g.last = 0; goveeLast(w); });
    others.append(b);
  }
  const order = d.shaped && d.shaped.orders.find((o) => o.id === g.order);
  show(w, 2, d.pixels ? 'Check the light' : 'Find the last light', [
    el('p', { textContent: 'One section of the light is white now, and the rest dim blue. Go and look at it; this page works on a phone too.' }),
    big, moves,
    el('p', { className: 'setup-hint', textContent: d.fixed ? 'If nothing changes on the light when you step, check that LAN Control is on for it in the Govee Home app.'
      : 'If nothing changes on the light when you step, it does not take this number of sections (a light ignores a number it cannot do). Try another:' }),
    d.fixed ? null : others,
    order ? el('p', { className: 'setup-hint', textContent: `Wiring order chosen: ${order.label}. Press "First": the white should be where that order starts, and each "+1" should move it on that way. If it does not, go Back and choose another order.` }) : null,
    d.pixels ? null : el('p', { className: 'setup-hint', textContent: 'If the light has been cut short, the last sections are missing: step back from Last until the white one is the last light you can see, then press "This is the last light".' }),
    said,
    problem ? el('p', { className: 'setup-bad', textContent: problem }) : null
  ], d.pixels ? [
    ['Back', () => { done(); goveeShape(w); }, 'quiet'],
    ['It takes this number', async () => { g.last = 0; await done(); goveeRead(w); }, 'primary']
  ] : [
    ['Back', () => { done(); goveeShape(w); }, 'quiet'],
    ['It is all there', async () => { g.last = 0; await done(); goveeRead(w); }],
    ['This is the last light', async () => { g.last = k + 1; await done(); goveeRead(w); }, 'primary']
  ]);
  go(k);
}

async function goveeRead(w) {
  const g = w.govee, d = g.device;
  if (!(g.sections >= 1 && (g.sections <= 100 || g.sections === d.sections))) { goveeShape(w, 'The number of sections must be between 1 and 100.'); return; }
  if (!d.known && !d.spacing && !d.gapKnown && !(g.spacing >= 0.2 && g.spacing <= 200)) { goveeShape(w, 'Give the distance between its lights in centimeters: measure from the middle of one to the middle of the next.'); return; }
  w.at = 'govee-read';
  show(w, 3, 'Checking the light…', [el('p', { className: 'setup-hint', textContent: 'Asking the light whether it is there.' })], [['Back', () => goveeShape(w), 'quiet']]);
  try {
    w.read = await ask('govee/read', { ip: d.ip, sku: d.sku, sections: g.sections, shape: g.shape, name: g.name || d.name, spacing: g.spacing || 0, last: g.last || 0, order: g.order || '' });
  } catch (err) {
    if (!w.alive || w.at !== 'govee-read') { return; }
    goveeShape(w, err.message);
    return;
  }
  if (!w.alive || w.at !== 'govee-read') { return; }
  w.choice = { ips: [d.ip] };
  w.found = { devices: [{ ip: d.ip, scene: d.scene || null }] };
  w.back = () => goveeShape(w);
  w.again = () => goveeRead(w);
  check(w);
}

// ---------- lights on a Hue bridge: find the bridge, be let in, choose an entertainment area ----------
// These join the ordinary steps again at "Does this look like your lights?". The bridge is only read from; the
// one thing that changes on it is that it adds LED Studio to the apps it lets in, once its button is pressed.

const where = (ip) => String(ip).split('#')[0];      // an area's address is its bridge's address and the area's id

async function hueFind(w) {
  w.at = 'hue-find';
  w.hue = w.hue || { extra: [], bridges: [], bridge: null, areas: [], area: null };
  fetchScenes(w);
  show(w, 2, 'Looking for your Hue bridge…', [el('p', { className: 'setup-hint', textContent: 'Asking the bridges on your network to answer. This takes a few seconds.' })],
    [['Back', () => welcome(w), 'quiet']]);
  try {
    w.hue.bridges = (await ask('hue/find', { ips: w.hue.extra })).bridges;
  } catch (err) {
    if (!w.alive || w.at !== 'hue-find') { return; }
    show(w, 2, 'The search did not work', [el('p', { className: 'setup-bad', textContent: err.message })], [['Back', () => welcome(w), 'quiet'], ['Search again', () => hueFind(w), 'primary']]);
    return;
  }
  if (w.alive && w.at === 'hue-find') { hueBridges(w); }
}

function hueBridges(w, problem) {
  w.at = 'hue-bridges';
  const h = w.hue, list = el('div', { className: 'setup-choices' }), all = [];
  let next = null;
  const pick = (bridge, card) => {
    h.bridge = bridge;
    for (const c of all) { c.classList.toggle('on', c === card); c.setAttribute('aria-checked', String(c === card)); }
    if (next) { next.disabled = false; }
  };
  for (const b of h.bridges) {
    const card = el('button', { type: 'button', className: 'setup-choice' }, el('strong', { textContent: b.name }),
      el('span', { className: 'setup-device', textContent: [b.model, b.ip].filter(Boolean).join(' · ') }),
      b.paired ? el('span', { className: 'setup-tag', textContent: 'Already lets LED Studio in' }) : null);
    card.setAttribute('role', 'radio');
    card.setAttribute('aria-checked', 'false');
    card.addEventListener('click', () => pick(b, card));
    all.push(card);
    list.append(card);
  }
  list.setAttribute('role', 'radiogroup');
  const address = el('input', { type: 'text', placeholder: '192.168.1.50', inputMode: 'decimal', autocomplete: 'off' });
  address.setAttribute('aria-label', 'Address of the Hue bridge');
  const add = el('button', { type: 'button', textContent: 'Add' });
  const addNow = () => {
    const ip = address.value.trim();
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) { hueBridges(w, 'That does not look like an address. It should be four numbers, such as 192.168.1.50.'); return; }
    if (!h.extra.includes(ip)) { h.extra.push(ip); }
    hueFind(w);
  };
  add.addEventListener('click', addNow);
  address.addEventListener('keydown', (e) => { if (e.key === 'Enter') { addNow(); } });
  const none = !h.bridges.length;
  const row = show(w, 2, none ? 'No Hue bridge answered' : 'Choose your Hue bridge', [
    none ? el('p', { textContent: 'Check the bridge is plugged in and on the same network as this server, then search again.' })
      : el('p', { textContent: h.bridges.length === 1 ? 'This bridge answered. Select it to carry on.' : 'These bridges answered. Choose the one your lights are on.' }),
    none ? null : list,
    problem ? el('p', { className: 'setup-bad', textContent: problem }) : null,
    el('details', { className: 'setup-more', open: none }, el('summary', { textContent: 'Bridge missing from the list?' }),
      el('p', { className: 'setup-hint', textContent: 'Type its address. The Hue app shows it under Settings, in the bridge\'s details, as "IP address".' }),
      el('div', { className: 'setup-line' }, address, add))
  ], [
    ['Back', () => welcome(w), 'quiet'],
    ['Search again', () => hueFind(w)],
    ['Continue', () => huePair(w), 'primary', true]
  ]);
  next = row.lastElementChild;
  if (none) { next.hidden = true; }
  h.bridge = null;
  if (h.bridges.length === 1) { pick(h.bridges[0], list.firstElementChild); }
}

// The bridge lets a new app in for half a minute after its button is pressed, so this keeps asking for a while.
async function huePair(w) {
  const h = w.hue, bridge = h.bridge;
  if (!bridge) { return; }
  if (bridge.paired) { hueAreas(w); return; }
  w.at = 'hue-pair';
  const run = (h.run = (h.run || 0) + 1);
  show(w, 2, 'Press the button on the bridge', [
    el('p', { textContent: 'Press the round button on top of your Hue bridge now. That is how a bridge lets a new app in.' }),
    el('p', { className: 'setup-hint', textContent: `Waiting for the button on ${bridge.name}. You have about a minute.` })
  ], [['Back', () => hueBridges(w), 'quiet']]);
  const until = Date.now() + 70000;
  while (w.alive && w.at === 'hue-pair' && h.run === run && Date.now() < until) {
    try {
      if ((await ask('hue/pair', { ip: bridge.ip })).paired) {
        bridge.paired = true;
        if (w.alive && w.at === 'hue-pair' && h.run === run) { hueAreas(w); }
        return;
      }
    } catch (err) {
      if (w.alive && w.at === 'hue-pair' && h.run === run) {
        show(w, 2, 'The bridge did not let LED Studio in', [el('p', { className: 'setup-bad', textContent: err.message })], [['Back', () => hueBridges(w), 'quiet'], ['Try again', () => huePair(w), 'primary']]);
      }
      return;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  if (w.alive && w.at === 'hue-pair' && h.run === run) {
    show(w, 2, 'The button was not pressed in time', [el('p', { textContent: 'Nothing was changed. Press the button on the bridge and try again; LED Studio notices within a couple of seconds.' })],
      [['Back', () => hueBridges(w), 'quiet'], ['Try again', () => huePair(w), 'primary']]);
  }
}

async function hueAreas(w, problem) {
  w.at = 'hue-areas';
  const h = w.hue;
  show(w, 2, 'Reading the bridge…', [el('p', { className: 'setup-hint', textContent: 'Asking the bridge for its entertainment areas.' })], [['Back', () => hueBridges(w), 'quiet']]);
  try {
    h.areas = (await ask('hue/areas', { ip: h.bridge.ip })).areas;
  } catch (err) {
    if (!w.alive || w.at !== 'hue-areas') { return; }
    show(w, 2, 'The bridge could not be read', [el('p', { className: 'setup-bad', textContent: err.message })], [['Back', () => hueBridges(w), 'quiet'], ['Try again', () => hueAreas(w), 'primary']]);
    return;
  }
  if (!w.alive || w.at !== 'hue-areas') { return; }
  const list = el('div', { className: 'setup-choices' }), all = [];
  let next = null;
  const pick = (area, card) => {
    h.area = area;
    for (const c of all) { c.classList.toggle('on', c === card); c.setAttribute('aria-checked', String(c === card)); }
    if (next) { next.disabled = false; }
  };
  for (const a of h.areas) {
    const card = el('button', { type: 'button', className: 'setup-choice' }, el('strong', { textContent: `${a.name} · ${lights(a.leds)}` }),
      a.lights.length ? el('span', { className: 'setup-device', textContent: a.lights.join(', ') }) : null,
      a.leds ? null : el('span', { className: 'setup-warn', textContent: 'This area has no lights in it yet. Add some in the Hue app.' }),
      a.busy ? el('span', { className: 'setup-warn', textContent: 'Something is streaming to this area right now. LED Studio can only use it when nothing else is.' }) : null,
      a.scene ? el('span', { className: 'setup-tag', textContent: 'Scene: ' + a.scene }) : null);
    card.setAttribute('role', 'radio');
    card.setAttribute('aria-checked', 'false');
    card.disabled = !a.leds;
    card.addEventListener('click', () => pick(a, card));
    all.push(card);
    list.append(card);
  }
  list.setAttribute('role', 'radiogroup');
  const none = !h.areas.length;
  const row = show(w, 2, none ? 'This bridge has no entertainment area yet' : 'Choose an entertainment area', [
    el('p', { textContent: none
      ? 'LED Studio plays on an "entertainment area": a set of lights you choose and place in the Hue app. In the Hue app, open Settings, then Entertainment areas, make one with the lights you want, and come back here.'
      : 'An entertainment area is a set of lights you chose and placed in the Hue app. LED Studio plays on one area at a time; each light in it is one light here. To change which lights are in it, edit it in the Hue app.' }),
    none ? null : list,
    el('p', { className: 'setup-hint', textContent: 'While an effect plays, the lights in the area do not answer to switches or the Hue app. When it stops, LED Studio puts each light back as it was.' }),
    problem ? el('p', { className: 'setup-bad', textContent: problem }) : null
  ], [
    ['Back', () => hueBridges(w), 'quiet'],
    ['Look again', () => hueAreas(w)],
    ['Read these lights', () => hueRead(w), 'primary', true]
  ]);
  next = row.lastElementChild;
  if (none) { next.hidden = true; }
  h.area = null;
  const usable = h.areas.filter((a) => a.leds);
  if (usable.length === 1) { pick(usable[0], all[h.areas.indexOf(usable[0])]); }
}

async function hueRead(w) {
  const h = w.hue;
  if (!h.area) { return; }
  w.at = 'hue-read';
  show(w, 3, 'Reading the area…', [el('p', { className: 'setup-hint', textContent: 'Asking the bridge where each light is.' })], [['Back', () => hueAreas(w), 'quiet']]);
  try {
    w.read = await ask('hue/read', { ip: h.bridge.ip, area: h.area.id });
  } catch (err) {
    if (!w.alive || w.at !== 'hue-read') { return; }
    hueAreas(w, err.message);
    return;
  }
  if (!w.alive || w.at !== 'hue-read') { return; }
  // what the ordinary steps expect to find: the choice that was made, and which scene (if any) already has it
  w.choice = { ips: [h.area.address] };
  w.found = { devices: [{ ip: h.area.address, scene: h.area.scene || null }] };
  w.back = () => hueAreas(w);
  w.again = () => hueRead(w);
  check(w);
}

// ---------- 3: read the map and check it ----------

async function read(w) {
  if (!w.choice) { return; }
  w.at = 'read';
  show(w, 3, 'Reading the map…', [el('p', { className: 'setup-hint', textContent: 'Asking each set for its 3D map and how its string is split.' })], [['Back', () => choose(w), 'quiet']]);
  try {
    w.read = await ask('read', { ips: w.choice.ips });
  } catch (err) {
    if (!w.alive || w.at !== 'read') { return; }
    show(w, 3, 'The map could not be read', [el('p', { className: 'setup-bad', textContent: err.message })], [['Back', () => choose(w), 'quiet'], ['Try again', () => read(w), 'primary']]);
    return;
  }
  if (w.alive && w.at === 'read') { check(w); }
}

function check(w, problem) {
  const r = w.read, L = r.layout, n = L.ledCount;
  const canvas = el('canvas', { className: 'setup-view' });
  const legend = el('div', { className: 'setup-legend' });
  const rgb = new Uint8Array(n * 3);
  L.devices.forEach((d, i) => {
    const color = SET_COLORS[i % SET_COLORS.length], info = r.report[i];
    for (let k = d.offset; k < d.offset + d.leds; k++) { rgb.set(color, k * 3); }
    const sw = el('i'); sw.style.background = `rgb(${color.join(',')})`;
    legend.append(el('div', { className: 'legend-row' }, sw,
      el('span', { textContent: info.source === 'hue' ? `${d.name}: ${lights(d.leds)}, placed as in the Hue app`
        : info.source === 'govee' ? `${d.name}: ${lights(d.leds)}, placed as you described`
        : `${d.name}: ${lights(d.leds)}, ${info.strands} strand${info.strands === 1 ? '' : 's'}, ${info.mapped3d ? 'mapped in 3D' : 'not mapped in 3D'}` })));
  });
  // The scene's name: the one these lights already have, else this scene's if it has no lights yet, else a new one.
  const known = w.found ? w.found.devices.filter((d) => w.choice.ips.includes(d.ip) && d.scene).map((d) => d.scene)[0] : null;
  const firstScene = !(w.status && w.status.configured);
  const suggested = w.name || known || (firstScene && w.status && w.status.name) || L.devices[0].name;
  const nameInput = el('input', { type: 'text', value: suggested, maxLength: 40, id: 'setup-scene-name' });
  nameInput.addEventListener('input', () => { w.name = nameInput.value; });
  const nameRow = el('div', { className: 'setup-name' }, el('label', { htmlFor: 'setup-scene-name', textContent: 'Scene name' }), nameInput);
  const adding = !known && !firstScene;
  // New lights can be a scene of their own, or join one that is already there (a topper joining its tree, say).
  const others = adding ? (w.scenes || []).filter((sc) => sc.setup && sc.devices.length) : [];
  if (!others.some((sc) => sc.id === w.into)) { w.into = ''; }
  const where = el('select', { id: 'setup-into' });
  where.append(new Option('A new scene', '', false, !w.into));
  for (const sc of others) { where.append(new Option(`${sc.name} (${lights(sc.leds)})`, sc.id, false, sc.id === w.into)); }
  const whereRow = others.length ? el('div', { className: 'setup-name' }, el('label', { htmlFor: 'setup-into', textContent: 'Add them to' }), where) : null;
  const whereHint = el('p', { className: 'setup-hint' });
  const showWhere = () => {
    const target = others.find((sc) => sc.id === w.into);
    nameRow.hidden = !!target;
    whereHint.textContent = target
      ? `They will become part of "${target.name}" and play together with it as one. Their place in the picture comes from their own map; if they sit in among those lights, grouping and mapping them together in the lights' own app gives a truer picture.`
      : 'They will be a scene of their own. Your other scenes stay as they are.';
  };
  where.addEventListener('change', () => { w.into = where.value; showWhere(); });
  showWhere();
  // Lights on a flat thing: their map usually comes with depth they do not have. Ticked, they are saved flat.
  // (Only for strings with a map of their own: a Hue area or a Govee light is laid out here already.)
  if (!canFlatten(r)) { w.flat = false; }
  const flatBox = el('input', { type: 'checkbox', id: 'setup-flat', checked: !!w.flat });
  flatBox.addEventListener('change', () => { w.flat = flatBox.checked; });
  const flatRow = canFlatten(r) ? el('label', { className: 'setup-check' }, flatBox,
    el('span', { textContent: ' These lights are on something flat (a wall, a window, a fence, a mantelpiece). Show them flat.' })) : null;
  const flat = r.report.filter((x) => !x.mapped3d).map((x) => x.name);
  const changing = w.status && w.status.configured;
  show(w, 3, 'Does this look like your lights?', [
    el('p', { textContent: `${lights(n)} ${holders(r.controllers, L.devices.length)}. Each set is shown in its own color. Drag to turn it.` }),
    canvas, legend, flatRow, whereRow, nameRow,
    adding ? whereHint : null,
    flat.length ? el('p', { className: 'setup-warn', textContent: `${flat.join(' and ')} ${flat.length === 1 ? 'has' : 'have'} not been mapped in 3D in the lights' own app, so effects will not look right there. Map ${flat.length === 1 ? 'it' : 'them'} in the app, then press "Read again".` }) : null,
    changing && !adding && w.status.designs ? el('p', { className: 'setup-hint', textContent: `This replaces the current setup. The ${w.status.designs} design${w.status.designs === 1 ? '' : 's'} on the mobile view were made for the lights as they are set up now: if the lights are different, those designs drop off it until they are sent again from here.` }) : null,
    problem ? el('p', { className: 'setup-bad', textContent: problem }) : null
  ], [
    ['Back', w.back || (() => choose(w)), 'quiet'],
    ['Read again', w.again || (() => read(w))],
    ['Use these lights', () => save(w), 'primary']
  ]);
  w.viewer = new TreeViewer(canvas);
  w.viewer.setLayout(Float64Array.from(L.coords), L.strings);
  if (typeof L.tall === 'number' && L.tall > 0) { w.viewer.setOption('yScale', L.tall); }      // a light with a shape of its own, at its own height
  w.viewer.setOption('hideFar', false);
  w.viewer.resetCamera();
  w.viewer.dist *= 0.82;      // a little closer than the main view: this picture is small
  w.viewer.setColors(rgb);
  let last = performance.now();
  const turn = (now) => {
    if (!w.alive || !w.viewer || !canvas.isConnected) { return; }
    w.viewer.render(Math.min(0.1, (now - last) / 1000));
    last = now;
    w.frame = requestAnimationFrame(turn);
  };
  w.frame = requestAnimationFrame(turn);
}

// ---------- 4: save ----------

// What the lights just read hang on, in words: string lights are on controllers, Hue lights in an entertainment
// area, and a Govee light is its own device.
const kindOf = (controllers) => { const kinds = new Set((controllers || []).map((c) => c.kind || 'twinkly')); return kinds.size === 1 ? [...kinds][0] : 'mixed'; };
function holders(controllers, count) {
  const kind = kindOf(controllers);
  if (kind === 'hue') { return `in ${count} entertainment area${count === 1 ? '' : 's'}`; }
  if (kind === 'govee') {      // (each LED, for a light mapped LED by LED that takes fewer colors than it has LEDs)
    const each = (controllers || []).some((c) => c.frame && c.frame < c.leds) ? 'LEDs' : 'sections';
    return `(the ${each} of ${count} Govee light${count === 1 ? '' : 's'})`;
  }
  return `on ${count} controller${count === 1 ? '' : 's'}`;
}

const canFlatten = (r) => (r.controllers || []).every((c) => !c.kind);

async function save(w) {
  const r = w.read;
  w.name = (w.name || (document.getElementById('setup-scene-name') || {}).value || '').trim();
  show(w, 4, 'Saving…', [], []);
  try {
    // What was read is left as it is, so that a save that fails can be tried again with the box unticked.
    const layout = w.flat && canFlatten(r) ? Object.assign({}, r.layout, { coords: r.layout.coords.map((v, i) => (i % 3 === 2 ? 0 : v)) }) : r.layout;
    let body = { controllers: r.controllers, layout, name: w.name };
    const target = w.into ? (w.scenes || []).find((sc) => sc.id === w.into) : null;
    if (target) {
      // Joining a scene: its lights as they are now (with any corrections made to their map), then the new ones.
      const res = await fetch('data/layout.json?t=' + Date.now(), { headers: { 'X-Scene': target.id } });
      const old = res.ok ? await res.json() : null;
      if (!old || !Array.isArray(old.devices) || old.devices.length !== target.devices.length) { throw new Error(`the map of "${target.name}" could not be read to add to.`); }
      const shift = old.ledCount;
      body = {
        name: target.name,
        controllers: target.devices.map((d) => ({ name: d.name, ip: d.ip, leds: d.leds, bytes: d.kind === 'RGBW' ? 4 : 3, kind: d.type })).concat(r.controllers),
        layout: Object.assign({
          ledCount: shift + layout.ledCount,
          devices: old.devices.map((d, i) => Object.assign({}, d, { ip: target.devices[i].ip })).concat(layout.devices.map((d) => Object.assign({}, d, { offset: d.offset + shift }))),
          strings: old.strings.concat(layout.strings.map((st) => [st[0] + shift, st[1]])),
          coords: old.coords.concat(layout.coords)
        }, typeof old.tall === 'number' ? { tall: old.tall } : {})       // a map that was made flat keeps the height it had
      };
    }
    const saved = await ask('save', body);
    // LED Studio opens on the scene these lights went to (a new one, if they were new).
    try { sessionStorage.setItem('led-republish', '1'); } catch (err) { /* no storage */ }      // new mapping: redraw every design for it
    if (saved && saved.scene) { document.cookie = 'led_studio_scene=' + encodeURIComponent(saved.scene) + '; path=/; max-age=31536000; samesite=lax'; w.savedName = saved.name; }
  } catch (err) {
    if (w.alive) { check(w, 'Could not save: ' + err.message); }
    return;
  }
  if (!w.alive) { return; }
  const remote = location.origin + '/';
  show(w, 4, 'Your lights are ready', [
    el('p', { textContent: `${lights(r.layout.ledCount)} ${holders(r.controllers, r.layout.devices.length)} ${w.into && w.savedName ? 'have joined the scene "' + w.savedName + '"' : 'are set up' + (w.savedName ? ' as the scene "' + w.savedName + '"' : '')}. What to do next:` }),
    el('ol', { className: 'setup-list' },
      el('li', {}, el('b', { textContent: 'Pick an effect' }), ' from the list on the left to see it on the 3D picture of your lights.'),
      el('li', {}, el('b', { textContent: 'Preview on lights' }), ' shows it on the real lights while you watch.'),
      el('li', {}, 'Every effect is put on the ', el('b', { textContent: 'mobile view' }), ' for you, where anyone at home can play it from a phone: ', el('a', { href: remote, textContent: remote, target: '_blank', rel: 'noopener' })),
      kindOf(r.controllers) === 'hue' ? el('li', {}, 'The picture places each light where the ', el('b', { textContent: 'Hue app' }), ' has it in the entertainment area. To move one, move it there, then run this setup again.')
        : kindOf(r.controllers) === 'govee' ? el('li', {}, 'To give these lights a different shape or number of sections, run this setup again.')
          : el('li', {}, 'If the picture is not quite right (a few lights far from the rest, or flat lights shown with depth), the ', el('b', { textContent: '3D map editor' }), ' under Tools puts it right.')),
    el('p', { className: 'setup-hint', textContent: 'You can run this setup again at any time from "Setup Wizard" on the left, for example after re-mapping the lights or adding a set.' })
  ], [['Open LED Studio', () => location.reload(), 'primary']]);
  w.firstRun = true;      // the page behind is out of date now: the only way on is to reload
}
