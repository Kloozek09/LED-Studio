// The Playlists and Schedule pages.
//
// A playlist is a named list of effects that play in turn. Playlists belong to the whole server: any of them can be
// started on a scene, or on a sync group (every scene of the group then plays it in step), so one group can run one
// playlist while another group runs another. A playlist either holds effects picked by hand, in the order they
// play, or follows a category and holds whatever is in that category.
//
// The Schedule page shows every scene's timers in one list, in the order they come round in a day.

import { thumbFit } from './shape.js';
import { playlistQueue } from './playlist-edits.js';

const EVERY = [[30, '30 seconds'], [60, '1 minute'], [120, '2 minutes'], [300, '5 minutes'], [600, '10 minutes'], [900, '15 minutes'], [1800, '30 minutes'], [3600, '1 hour']];
const DAY = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];          // 0 is Monday, as the server counts them
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

// "5:00 PM" or "17:00", whichever this browser's language uses.
export function clockText(hhmm) {
  const [h, m] = hhmm.split(':').map(Number), d = new Date(2000, 0, 1, h, m);
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

// "Every day", "Weekdays", "Weekends", or the days by name.
export function daysText(days) {
  const d = (days || ALL_DAYS).slice().sort();
  if (d.length === 7) { return 'Every day'; }
  if (d.join() === '0,1,2,3,4') { return 'Weekdays'; }
  if (d.join() === '5,6') { return 'Weekends'; }
  return d.map((i) => DAY[i]).join(', ');
}

// How long a playlist takes to go round once.
function roundText(count, seconds) {
  const total = count * seconds;
  if (!count) { return ''; }
  if (total < 90) { return total + ' seconds a round'; }
  if (total < 5400) { return Math.round(total / 60) + ' minutes a round'; }
  const hours = total / 3600;
  return (hours < 10 ? hours.toFixed(1).replace(/\.0$/, '') : Math.round(hours)) + ' hours a round';
}

export function createShows(host) {
  const { $, el, ask, askText, confirmDelete, withPin } = host;
  const P = { data: null, open: null, adding: false, query: '', filter: '', poll: 0, drag: -1 };
  const S = { data: null, timers: [], fresh: null };

  async function send(path, body, headers, signal) {
    const res = await fetch(path, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}), body: JSON.stringify(body), signal });
    if (!res.ok) { throw new Error((await res.text()) || 'The server did not take that.'); }
    return res.json();
  }
  const say = (where, text, kind) => { const n = $(where); n.className = 'note' + (kind ? ' ' + kind : ''); n.textContent = text || ''; };
  const everyText = (seconds) => (EVERY.find((e) => e[0] === seconds) || [0, seconds + ' seconds'])[1];

  // A small still picture of an effect on the lights, from the pictures the My effects cards are drawn with.
  function picture(name) {
    const canvas = el('canvas', { width: 96, height: 90, className: 'fx-pic' });
    canvas.dataset.fx = name;
    paint(canvas);
    return canvas;
  }
  function paint(canvas) {
    const t = host.thumbs.get(canvas.dataset.fx);
    if (!t || t.error || canvas.dataset.done) { return; }
    const ctx = canvas.getContext('2d'), W = canvas.width, H = canvas.height, base = Math.floor(t.frames / 3) * t.count * 3;
    const step = Math.max(1, Math.floor(t.count / 500));
    ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';
    const [k, x0, y0] = thumbFit(t.xy, W, H);
    for (let i = 0; i < t.count; i += step) {
      const r = t.bytes[base + 3 * i], g = t.bytes[base + 3 * i + 1], b = t.bytes[base + 3 * i + 2];
      if (r + g + b < 30) { continue; }
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(x0 + k * t.xy[2 * i] - 1.25, y0 - k * t.xy[2 * i + 1] - 1.25, 2.5, 2.5);
    }
    canvas.dataset.done = '1';
  }
  const paintAll = () => { for (const c of document.querySelectorAll('#page-playlists canvas.fx-pic')) { paint(c); } };

  // ---------- Playlists ----------

  const playlist = (id) => (P.data ? P.data.playlists.find((p) => p.id === id) : null);
  const submit = playlistQueue();
  let pending = 0, epoch = 0, editError = '';

  async function loadPlaylists() {
    const mine = ++epoch;
    try {
      const fresh = await (await fetch('api/playlists')).json();
      if (pending || mine !== epoch) { return; }
      P.data = fresh;
    } catch (err) { say('#pl-note', 'The playlists could not be read. Is the server running?', 'bad'); return; }
    if (!playlist(P.open)) { P.open = P.data.playlists.length ? P.data.playlists[0].id : null; P.adding = false; }
    drawPlaylists();
  }

  function took(data, done, created) {
    P.data = data;
    if (created && data.saved) { P.open = data.saved; P.adding = true; }
    if (!playlist(P.open)) { P.open = data.playlists.length ? data.playlists[0].id : null; P.adding = false; }
    drawPlaylists();
    say('#pl-note', done || '', done ? 'good' : '');
  }

  async function edit(p, body, done, headers) {
    if (!pending) { editError = ''; }
    pending++; epoch++;
    let data;
    try {
      data = await submit(p, JSON.stringify(body), (snapshot, signal) => send('api/playlists', snapshot, headers, signal));
    } catch (err) { editError = err.message; }
    finally {
      pending--; epoch++;
      if (!pending) {
        if (data) { took(data, done, !p); }
        else { loadPlaylists(); }
        if (editError) { say('#pl-note', editError, 'bad'); }
      }
    }
  }

  function save(p, change, done) {
    if (playlist(p.id) !== p) { return; }
    const copies = new Set(p.ids.filter((_, i) => p.copies[i]));
    Object.assign(p, change);
    if (change.effects) {
      // Studio resolves a new gallery tile by name. Keep a place for its ID through reorders.
      p.ids = p.effects.map((_, i) => p.ids[i] || null);
      p.copies = p.ids.map(id => copies.has(id));
      drawEditor();
    }
    const next = { id: p.id, name: p.name, seconds: p.seconds, category: p.category, effects: p.category ? [] : p.effects, ids: p.category ? [] : p.ids };
    return edit(p, { save: next }, done);
  }

  // Identically named phone copies from different scenes can have different IDs.
  function moveEffect(p, from, to) {
    const move = (items) => { const list = items.slice(), [item] = list.splice(from, 1); list.splice(to, 0, item); return list; };
    return save(p, { effects: move(p.effects), ids: move(p.ids) });
  }

  // What is playing where: each sync group and each scene that plays on its own, with something to choose for it.
  function drawNow() {
    const box = $('#np-list');
    box.textContent = '';
    const targets = P.data.targets;
    if (!targets.length) { box.append(el('p', { className: 'empty', textContent: 'No lights have been set up yet.' })); return; }
    for (const t of targets) {
      const now = t.playing, list = now.on && now.list ? playlist(now.list) : null;
      const pick = el('select');
      pick.setAttribute('aria-label', 'What ' + t.name + ' plays');
      pick.append(new Option('Choose what to play…', '', true, true));
      const lists = el('optgroup', { label: 'Playlists' }), fx = el('optgroup', { label: 'Effects' });
      for (const p of P.data.playlists) { lists.append(new Option(p.name, 'list:' + p.id, false, !!list && list.id === p.id)); }
      for (const name of host.effects()) { fx.append(new Option(name, 'fx:' + name, false, now.on && !list && now.name === name)); }
      if (lists.children.length) { pick.append(lists); }
      if (fx.children.length) { pick.append(fx); }
      const power = el('button', { type: 'button', textContent: now.on ? 'Turn off' : 'Turn on' });
      const state = !now.on ? 'Off' : list ? list.name : now.name || 'Playing';
      box.append(el('div', { className: 'np-row' + (now.on ? ' on' : '') },
        el('span', { className: 'np-dot' }),
        el('div', { className: 'np-who' }, el('strong', { textContent: t.name }),
          el('span', { textContent: t.group ? t.scenes.join(', ') : 'Plays on its own', title: t.group ? t.scenes.join(', ') : '' })),      // the whole list, where it is cut short
        el('div', { className: 'np-what' }, el('span', { className: 'np-kind', textContent: !now.on ? '' : list ? 'Playlist' : 'Effect' }), el('strong', { textContent: state, title: state })),
        pick, power));
      const where = t.group ? { group: t.group } : { scene: t.scene };
      const play = async (body, done) => {
        say('#pl-note', '');
        const mine = ++epoch;
        try {
          const data = await send('api/play', Object.assign(body, where));
          if (!pending && mine === epoch) { took(data, done); }
        } catch (err) { say('#pl-note', err.message, 'bad'); loadPlaylists(); }
      };
      pick.addEventListener('change', () => {
        const v = pick.value;
        if (v.startsWith('list:')) { play({ list: v.slice(5), on: true }, `${t.name} is playing ${playlist(v.slice(5)).name}.`); }
        else if (v.startsWith('fx:')) { play({ effect: v.slice(3) }, `${t.name} is playing ${v.slice(3)}.`); }
      });
      power.addEventListener('click', () => play({ power: !now.on }, now.on ? `${t.name} is off.` : `${t.name} is on.`));
    }
  }

  function drawCards() {
    const box = $('#pl-list');
    box.textContent = '';
    for (const p of P.data.playlists) {
      const where = P.data.targets.filter((t) => t.playing.on && t.playing.list === p.id).map((t) => t.name);
      const count = `${p.effects.length} effect${p.effects.length === 1 ? '' : 's'}`;
      const card = el('button', { type: 'button', className: 'pl-card' + (p.id === P.open ? ' on' : '') },
        el('strong', { textContent: p.name, title: p.name }),
        el('span', { className: 'pl-meta', textContent: (p.category ? `Follows ${p.category} · ` : '') + count + ' · changes every ' + everyText(p.seconds) }),
        where.length ? el('span', { className: 'pl-live', textContent: 'Playing on ' + where.join(', ') }) : '');
      card.addEventListener('click', () => { P.open = p.id; P.adding = false; say('#pl-note', ''); drawPlaylists(); });
      box.append(card);
    }
  }

  function drawEditor() {
    const box = $('#pl-edit'), p = playlist(P.open);
    box.textContent = '';
    if (!p) {
      box.append(el('p', { className: 'empty', textContent: 'No playlists yet. Press "New playlist" to make one, then start it on a scene or a sync group above.' }));
      return;
    }
    // Its name, how long each effect plays, and deleting it.
    const name = el('input', { type: 'text', value: p.name, maxLength: 40, className: 'pl-name' });
    name.setAttribute('aria-label', 'Playlist name');
    name.addEventListener('change', () => { const v = name.value.trim(); if (v && v !== p.name) { save(p, { name: v }); } else { name.value = p.name; } });
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { name.blur(); } });
    const every = el('select');
    every.setAttribute('aria-label', 'How long each effect plays');
    for (const [v, text] of EVERY) { every.append(new Option(text, v, false, v === p.seconds)); }
    if (!EVERY.some((e) => e[0] === p.seconds)) { every.append(new Option(p.seconds + ' seconds', p.seconds, false, true)); }
    every.addEventListener('change', () => save(p, { seconds: Number(every.value) }));
    const drop = el('button', { type: 'button', className: 'quiet', textContent: 'Delete' });
    drop.addEventListener('click', async () => {
      const sure = await confirmDelete(`the playlist "${p.name}"`, 'Its effects are not deleted. Lights that are playing it carry on with what they have.');
      if (!sure) { return; }
      await edit(p, { remove: p.id }, `"${p.name}" was deleted.`, withPin(sure));
    });
    box.append(el('div', { className: 'pl-top' }, name, el('label', { className: 'pl-every' }, 'Change every', every), drop));

    // Where its effects come from.
    const byHand = el('button', { type: 'button', className: 'seg' + (p.category ? '' : ' on'), textContent: 'Effects I pick' });
    const follow = el('button', { type: 'button', className: 'seg' + (p.category ? ' on' : ''), textContent: 'A whole category' });
    const which = el('select', { hidden: !p.category });
    which.setAttribute('aria-label', 'Category this playlist follows');
    for (const c of P.data.categories) { which.append(new Option(c, c, false, c === p.category)); }
    byHand.addEventListener('click', () => { if (p.category) { save(p, { category: null, effects: p.effects }, 'The effects are yours to pick and order now.'); } });
    follow.addEventListener('click', () => {
      if (p.category) { return; }
      if (!P.data.categories.length) { say('#pl-note', 'There are no categories yet. Make one on the My effects page first.', 'bad'); return; }
      P.adding = false;
      save(p, { category: P.data.categories[0] });
    });
    which.addEventListener('change', () => save(p, { category: which.value }));
    box.append(el('div', { className: 'pl-source' }, el('span', { className: 'seg-row' }, byHand, follow), which));

    // The effects, in the order they play.
    const round = roundText(p.effects.length, p.seconds);
    const add = el('button', { type: 'button', className: P.adding ? 'on' : 'primary', textContent: P.adding ? 'Done adding' : 'Add effects', hidden: !!p.category });
    add.addEventListener('click', () => { P.adding = !P.adding; drawEditor(); });
    box.append(el('div', { className: 'pl-head' },
      el('h3', { textContent: `${p.effects.length} effect${p.effects.length === 1 ? '' : 's'}${round ? ' · ' + round : ''}` }), add));
    if (P.adding && !p.category) { box.append(picker(p)); }
    const known = new Set(host.effects());
    const rows = el('div', { className: 'pl-rows' });
    p.effects.forEach((fx, i) => {
      const copy = p.copies[i], gone = !copy && !known.has(fx);
      const row = el('div', { className: 'pl-row' + (gone ? ' gone' : '') },
        el('span', { className: 'pl-num', textContent: String(i + 1) }), copy ? el('span') : picture(fx),
        el('span', { className: 'pl-fx' }, el('strong', { textContent: fx }), copy || gone ? el('span', { textContent: copy ? 'Mobile copy' : 'Not in My effects any more' }) : ''));
      if (!p.category) {
        const move = (to) => moveEffect(p, i, to);
        const up = el('button', { type: 'button', className: 'quiet', textContent: '↑', disabled: i === 0 }), down = el('button', { type: 'button', className: 'quiet', textContent: '↓', disabled: i === p.effects.length - 1 });
        const out = el('button', { type: 'button', className: 'quiet', textContent: '×' });
        up.setAttribute('aria-label', 'Move ' + fx + ' earlier'); down.setAttribute('aria-label', 'Move ' + fx + ' later'); out.setAttribute('aria-label', 'Take ' + fx + ' out of the playlist');
        up.addEventListener('click', () => move(i - 1));
        down.addEventListener('click', () => move(i + 1));
        out.addEventListener('click', () => save(p, { effects: p.effects.filter((_, k) => k !== i), ids: p.ids.filter((_, k) => k !== i) }));
        row.append(el('span', { className: 'pl-acts' }, up, down, out));
        // Dragging a row to another place moves it there.
        row.draggable = true;
        row.addEventListener('dragstart', (e) => { P.drag = i; row.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', fx); });
        row.addEventListener('dragend', () => { P.drag = -1; row.classList.remove('dragging'); for (const r of rows.children) { r.classList.remove('over'); } });
        row.addEventListener('dragover', (e) => { if (P.drag >= 0 && P.drag !== i) { e.preventDefault(); row.classList.add('over'); } });
        row.addEventListener('dragleave', () => row.classList.remove('over'));
        row.addEventListener('drop', (e) => { e.preventDefault(); const from = P.drag; P.drag = -1; if (from >= 0 && from !== i) { moveEffect(p, from, i); } });
      }
      rows.append(row);
    });
    if (!p.effects.length) {
      rows.append(el('p', { className: 'empty', textContent: p.category ? `Nothing is in the category "${p.category}" yet.` : 'Nothing in it yet. Press "Add effects".' }));
    }
    box.append(rows);
    if (p.category) { box.append(el('p', { className: 'pl-hint', textContent: `This playlist holds whatever is in "${p.category}", in alphabetical order. Put an effect in or out of the category on the My effects page.` })); }
  }

  // Choosing effects for a playlist: every effect as a small tile; pressing one puts it in or takes it out.
  function picker(p) {
    const search = el('input', { type: 'search', placeholder: 'Search effects', value: P.query });
    const cat = el('select');
    cat.setAttribute('aria-label', 'Show one category');
    cat.append(new Option('All categories', '', false, !P.filter));
    for (const c of P.data.categories) { cat.append(new Option(c, c, false, c === P.filter)); }
    const grid = el('div', { className: 'pl-grid' });
    const inside = new Set(p.effects.filter((_, i) => !p.copies[i]));
    const fill = () => {
      grid.textContent = '';
      const q = P.query.trim().toLowerCase();
      const shown = host.effects().filter((n) => (!q || n.toLowerCase().includes(q)) && (!P.filter || (host.cats.effects[n] || []).includes(P.filter)));
      for (const n of shown) {
        const tile = el('button', { type: 'button', className: 'pl-tile' + (inside.has(n) ? ' in' : '') }, picture(n), el('span', { textContent: n }));
        tile.setAttribute('aria-pressed', String(inside.has(n)));
        tile.addEventListener('click', () => save(p, inside.has(n)
          ? { effects: p.effects.filter((x, i) => x !== n || p.copies[i]), ids: p.ids.filter((_, i) => p.effects[i] !== n || p.copies[i]) }
          : { effects: p.effects.concat(n) }));
        grid.append(tile);
      }
      if (!shown.length) { grid.append(el('p', { className: 'empty', textContent: 'No effects match.' })); }
    };
    search.addEventListener('input', () => { P.query = search.value; fill(); });
    cat.addEventListener('change', () => { P.filter = cat.value; fill(); });
    const all = el('button', { type: 'button', textContent: 'Add all shown' });
    all.addEventListener('click', () => {
      const q = P.query.trim().toLowerCase();
      const shown = host.effects().filter((n) => (!q || n.toLowerCase().includes(q)) && (!P.filter || (host.cats.effects[n] || []).includes(P.filter)));
      const list = p.effects.concat(shown.filter((n) => !inside.has(n)));
      if (list.length !== p.effects.length) { save(p, { effects: list }); }
    });
    fill();
    return el('div', { className: 'pl-add' }, el('div', { className: 'pl-find' }, search, cat, all), grid);
  }

  function drawPlaylists() {
    if (!P.data) { return; }
    drawNow();
    drawCards();
    drawEditor();
    paintAll();
  }

  async function newPlaylist() {
    const name = await askText('Name the new playlist', '', { max: 40, yes: 'Create' });
    if (name === null || !name.trim()) { return; }
    await edit(null, { save: { name: name.trim(), seconds: 300, effects: [] } });
  }

  // While the page is open, what is playing is read again every few seconds (a playlist moves on by itself).
  async function refresh() {
    if ($('#page-playlists').hidden || pending) { return; }
    const mine = epoch;
    try {
      const fresh = await (await fetch('api/playlists')).json();
      if (!P.data || P.drag >= 0 || pending || mine !== epoch) { return; }
      if (!$('#pl-edit').contains(document.activeElement) &&
          JSON.stringify(P.data.playlists) !== JSON.stringify(fresh.playlists)) {
        P.data = fresh;
        if (!playlist(P.open)) { P.open = fresh.playlists[0]?.id || null; P.adding = false; }
        drawPlaylists();
        return;
      }
      const was = JSON.stringify(P.data.targets);
      P.data.targets = fresh.targets;
      if (JSON.stringify(fresh.targets) !== was && !$('#np-list').contains(document.activeElement)) { drawNow(); drawCards(); }
    } catch (err) { /* the next one may get through */ }
    paintAll();
  }

  // ---------- Schedule ----------

  const targetOf = (key) => (S.data.targets.find((t) => t.key === key) || null);

  async function loadSchedule() {
    try {
      S.data = await (await fetch('api/schedule')).json();
    } catch (err) { say('#sc-note', 'The events could not be read. Is the server running?', 'bad'); return; }
    S.timers = S.data.timers.map((t) => Object.assign({}, t));
    drawSchedule();
  }

  // A move is one save. Check the destination before submitting the source.
  async function keep(scenes, done) {
    say('#sc-note', '');
    $('#sc-list').inert = true;
    $('#sc-add').disabled = true;
    try {
      const changes = [...new Set(scenes)].map((id) => {
        const entries = S.timers.filter((t) => t.scene === id).map((t) => ({ time: t.time, action: t.action, what: t.action === 'on' ? t.what : '', effect: t.action === 'on' ? t.effect : '', days: t.days, paused: t.paused }));
        if (entries.length > 20) { throw new Error('One scene holds up to 20 events.'); }
        return { scene: id, revision: S.data.revisions[id], entries };
      });
      S.data = await send('api/schedule', { changes });
      S.timers = S.data.timers.map((t) => Object.assign({}, t));
      drawSchedule();
      say('#sc-note', done || '', done ? 'good' : '');
    } catch (err) { say('#sc-note', err.message, 'bad'); await loadSchedule(); }
    finally { $('#sc-list').inert = false; $('#sc-add').disabled = !S.data.targets.length; }
  }

  const whatText = (t) => {
    if (t.action === 'off') { return 'Turn off'; }
    if (t.what.startsWith('list:')) { const p = S.data.playlists.find((x) => x.id === t.what.slice(5)); return p ? 'Playlist: ' + p.name : 'A playlist that was deleted'; }
    if (t.what === 'playlist') { return 'The playlist last used'; }
    return t.effect ? 'Effect: ' + t.effect : t.what ? 'Unavailable effect' : 'Turn on, as they were';
  };

  // The next timer to come round, from the server's own clock.
  function nextUp() {
    const now = S.data.clock, today = S.data.day;
    let best = null;
    for (const t of S.timers) {
      if (t.paused) { continue; }
      for (let ahead = 0; ahead <= 7; ahead++) {
        const day = (today + ahead) % 7;
        if (!t.days.includes(day) || (ahead === 0 && t.time <= now)) { continue; }
        const rank = ahead * 1440 + Number(t.time.slice(0, 2)) * 60 + Number(t.time.slice(3));
        if (!best || rank < best.rank) { best = { rank, t, ahead, day }; }
        break;
      }
    }
    if (!best) { return ''; }
    const when = best.ahead === 0 ? 'today' : best.ahead === 1 ? 'tomorrow' : 'on ' + ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][best.day];
    const who = targetOf(best.t.target);
    return `Next: ${clockText(best.t.time)} ${when} · ${whatText(best.t)} · ${who ? who.name : ''}`;
  }

  function drawSchedule() {
    const box = $('#sc-list');
    box.textContent = '';
    $('#sc-add').disabled = !S.data.targets.length;
    $('#sc-next').textContent = nextUp();
    const order = S.timers.slice().sort((a, b) => a.time.localeCompare(b.time) || (a.action === 'on') - (b.action === 'on') || a.target.localeCompare(b.target));
    if (!order.length) {
      box.append(el('p', { className: 'empty', textContent: S.data.targets.length ? 'No events added. Press "Add an event" to get started.' : 'No lights have been set up yet.' }));
      return;
    }
    for (const t of order) {
      const row = el('div', { className: 'sc-row' + (t.paused ? ' paused' : '') + (t === S.fresh ? ' fresh' : '') });
      const time = el('input', { type: 'time', value: t.time, required: true });
      time.setAttribute('aria-label', 'Time');
      time.addEventListener('change', () => { if (time.value) { t.time = time.value; keep([t.scene]); } });

      const days = el('div', { className: 'sc-days' });
      days.setAttribute('role', 'group');
      days.setAttribute('aria-label', 'Days');
      DAY.forEach((d, i) => {
        const b = el('button', { type: 'button', className: 'sc-day' + (t.days.includes(i) ? ' on' : ''), textContent: d.slice(0, 2) });
        b.setAttribute('aria-pressed', String(t.days.includes(i)));
        b.setAttribute('aria-label', ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][i]);
        b.addEventListener('click', () => {
          const next = t.days.includes(i) ? t.days.filter((x) => x !== i) : t.days.concat(i).sort();
          if (!next.length) { say('#sc-note', 'An event needs at least one day. To stop it for now, switch it off at the right.', 'bad'); return; }
          t.days = next; keep([t.scene]);
        });
        days.append(b);
      });

      const where = el('select');
      where.setAttribute('aria-label', 'Which lights');
      for (const g of S.data.targets) { where.append(new Option(g.name, g.key, false, g.key === t.target)); }
      where.addEventListener('change', () => {
        const to = targetOf(where.value), from = t.scene;
        if (!to) { return; }
        t.target = to.key; t.scene = to.keep;
        keep([from, t.scene]);
      });

      const what = el('select');
      what.setAttribute('aria-label', 'What happens');
      const value = t.action === 'off' ? 'off' : t.what.startsWith('list:') ? t.what : t.what === 'playlist' ? 'playlist' : t.effect ? 'fx:' + t.effect : t.what ? 'missing' : 'on';
      what.append(new Option('Turn the lights off', 'off', false, value === 'off'), new Option('Turn on, as they were', 'on', false, value === 'on'));
      if (value === 'playlist') { what.append(new Option('Start the playlist last used', 'playlist', false, true)); }
      if (value === 'missing') { what.append(new Option('Unavailable effect', 'missing', false, true)); }
      const lists = el('optgroup', { label: 'Start a playlist' }), fx = el('optgroup', { label: 'Play an effect' });
      for (const p of S.data.playlists) { lists.append(new Option(p.name, 'list:' + p.id, false, value === 'list:' + p.id)); }
      if (value.startsWith('list:') && !S.data.playlists.some((p) => 'list:' + p.id === value)) { lists.append(new Option('A playlist that was deleted', value, false, true)); }
      const names = host.effects();
      for (const n of names) { fx.append(new Option(n, 'fx:' + n, false, value === 'fx:' + n)); }
      if (t.effect && !names.includes(t.effect)) { fx.append(new Option(t.effect, 'fx:' + t.effect, false, true)); }
      if (lists.children.length) { what.append(lists); }
      if (fx.children.length) { what.append(fx); }
      what.addEventListener('change', () => {
        const v = what.value;
        t.action = v === 'off' ? 'off' : 'on';
        t.what = v.startsWith('list:') || v === 'playlist' ? v : '';
        t.effect = v.startsWith('fx:') ? v.slice(3) : '';
        keep([t.scene]);
      });

      const on = el('input', { type: 'checkbox', checked: !t.paused });
      on.setAttribute('aria-label', 'This event is on');
      on.addEventListener('change', () => { t.paused = !on.checked; keep([t.scene]); });
      const out = el('button', { type: 'button', className: 'quiet', textContent: '×' });
      out.setAttribute('aria-label', 'Delete this event');
      out.addEventListener('click', () => { S.timers = S.timers.filter((x) => x !== t); keep([t.scene]); });

      row.append(time, days, el('label', { className: 'sc-field' }, el('span', { textContent: 'On' }), where),
        el('label', { className: 'sc-field' }, el('span', { textContent: 'Do' }), what),
        el('label', { className: 'switch' }, on, el('span')), out);
      box.append(row);
    }
    S.fresh = null;
  }

  function addTimer() {
    const first = S.data.targets[0];
    if (!first) { return; }
    const t = { time: '17:00', action: 'on', what: '', effect: '', days: ALL_DAYS.slice(), paused: false, target: first.key, scene: first.keep };
    S.timers.push(t);
    keep([t.scene]).then(() => {
      // The new one is marked for a moment where it has landed in the order.
      S.fresh = S.timers.find((x) => x.scene === t.scene && x.time === t.time && x.action === 'on' && !x.what && !x.effect) || null;
      if (S.fresh) { drawSchedule(); const row = document.querySelector('#sc-list .fresh'); if (row) { row.scrollIntoView({ block: 'nearest' }); } }
    });
  }

  $('#pl-new').addEventListener('click', newPlaylist);
  $('#sc-add').addEventListener('click', addTimer);

  return {
    showPlaylists() { say('#pl-note', ''); host.wantThumbs(); loadPlaylists(); clearInterval(P.poll); P.poll = setInterval(refresh, 4000); },
    showSchedule() { say('#sc-note', ''); loadSchedule(); },
    hidden() { clearInterval(P.poll); P.poll = 0; }
  };
}
