// Shared by Studio's Tools page and the remote. Addresses are relative to the page so its own
// port and PIN apply. Each selection carries its scene and controller independently of the page.
const style = `
#led-exclude { width:min(462px,calc(100vw - 20px)); max-height:94dvh; padding:18px; margin:auto; color:var(--text); background:var(--panel); border:1px solid var(--line); border-radius:24px; box-shadow:0 20px 80px #0004; font:inherit; overscroll-behavior:contain; }
#led-exclude::backdrop { background:var(--scrim); }
#led-exclude [hidden] { display:none !important; }
#led-exclude h2 { margin:0; font-size:20px; letter-spacing:-.4px; }
#led-exclude button { min-height:44px; padding:6px 10px; border:0; border-radius:12px; font-size:14px; font-weight:600; background:var(--panel-2); color:var(--text); touch-action:manipulation; }
#led-exclude button:active { transform:scale(.97); }
#led-exclude button:disabled { opacity:.4; cursor:default; }
#led-exclude .lineup { display:flex; align-items:center; justify-content:space-between; gap:8px; }
#led-exclude .link { background:none; color:var(--accent-text); }
#led-exclude select { width:100%; min-height:46px; font-size:16px; padding:8px; background:var(--panel-2); border:1px solid var(--line); border-radius:12px; margin:7px 0 0; }
#led-exclude p, #led-exclude .label { font-size:13px; color:var(--muted); line-height:1.45; margin:8px 0; }
#led-exclude .modes { display:flex; gap:4px; background:var(--panel-2); padding:4px; border-radius:16px; margin:14px 0; }
#led-exclude .modes button { flex:1; min-height:38px; color:var(--muted); }
#led-exclude button[aria-pressed=true], #led-exclude .save { background:var(--accent); color:var(--accent-ink); }
#led-exclude .numbers { display:flex; gap:10px; }
#led-exclude .numbers label { flex:1; min-width:0; text-align:center; padding:6px; border-radius:14px; font-weight:600; font-size:13px; color:var(--muted); border:2px solid var(--line); cursor:text; }
#led-exclude .numbers .active { color:var(--accent-text); background:var(--accent-soft); border-color:var(--accent); }
#led-exclude input { width:100%; display:block; margin:0; font:inherit; color:var(--text); font-size:28px; text-align:center; border:none; background:none; padding:2px; font-variant-numeric:tabular-nums; appearance:textfield; }
#led-exclude input::-webkit-inner-spin-button, #led-exclude input::-webkit-outer-spin-button { appearance:none; }
#led-exclude input:invalid { color:var(--bad); }
#led-exclude .steps { display:grid; grid-template-columns:repeat(6, minmax(0,1fr)); gap:5px; margin:10px 0 18px; }
#led-exclude .steps button { padding:0; font-variant-numeric:tabular-nums; }
#led-exclude .track { position:relative; height:10px; border-radius:10px; overflow:hidden; background:var(--panel-2); }
#led-exclude .track i { position:absolute; height:100%; min-width:2px; background:var(--muted); }
#led-exclude .track i:last-child { background:var(--accent); min-width:4px; }
#led-exclude .save { width:100%; margin-top:4px; }
#led-exclude .saved { padding-top:12px; margin-top:16px; border-top:1px solid var(--line); font-size:14px; }
#led-exclude .saved .lineup { border-bottom:1px solid var(--line); }
#led-exclude .saved .range { flex:1; text-align:left; background:none; padding-left:0; font-weight:500; }
#led-exclude .warning { color:var(--bad); }
#led-exclude .live { color:var(--mint); font-weight:600; }
@media (max-width:365px) { #led-exclude { padding:12px; } #led-exclude .steps { gap:3px; } }
`;

export async function openExclusions(scene) {
  if (document.getElementById('led-exclude')) { return; }
  const box = document.createElement('dialog');
  box.id = 'led-exclude';
  box.setAttribute('aria-labelledby', 'led-exclude-title');
  box.innerHTML = `
    <style>${style}</style>
    <div class="lineup"><h2 id="led-exclude-title">Exclude LEDs</h2><button class="link done">Done</button></div>
    <label class="label">Device<select disabled><option>Loading…</option></select></label>
    <div class="editor" hidden>
      <div class="lineup"><p class="status" role="status"></p><button class="link retry" hidden>Retry</button></div>
      <div class="modes"><button>Single LED</button><button>Range</button></div>
      <div class="numbers">
        <label><span></span><input type="number" inputmode="numeric" min="1" step="1"></label>
        <label><span>End</span><input type="number" inputmode="numeric" min="1" step="1"></label>
      </div>
      <div class="steps"></div>
      <div class="track" aria-hidden="true"></div>
      <div class="lineup"><p class="summary" aria-live="polite"></p><p class="total"></p></div>
      <button class="save"></button>
      <p class="note">Only the selection lights up. Excluded LEDs stay dark.</p>
      <div class="saved"><strong></strong><div class="ranges"></div></div>
    </div>
    <p class="warning" role="alert"></p>`;
  document.body.append(box);
  box.showModal();
  const $ = (s) => box.querySelector(s), picker = $('select'), save = $('.save'), status = $('.status');
  const fields = [...box.querySelectorAll('input')], modes = [...box.querySelectorAll('.modes button')];
  let session, range = false, active = 0, numbers = [1, 1], saving = false;
  const bounds = () => range ? [Math.min(...numbers), Math.max(...numbers)] : [numbers[0], numbers[0]];
  const button = (parent, text, cls, run) => {
    const b = document.createElement('button');
    b.textContent = text; b.className = cls; b.onclick = run;
    parent.append(b);
    return b;
  };

  // Serialize commands across device changes. A burst of taps needs only its newest unsent frame.
  let queue = Promise.resolve();
  function send(s, action, [first, last] = bounds()) {
    const revision = action === 'move' ? ++s.revision : s.revision;
    queue = queue.then(async () => {
      if (action === 'move' && (revision !== s.revision || session !== s || !s.live)) { return; }
      if (action === 'keep' && (session !== s || !s.live)) { return; }
      if (action === 'start' && session !== s) { return; }
      const res = await fetch('api/exclusions', { method: 'POST', keepalive: action === 'stop',
        headers: { 'Content-Type': 'application/json', 'X-Scene': s.device.scene },
        body: JSON.stringify({ action, first, last, owner: s.owner, target: s.device.target }) });
      if (res.status === 401) { location.reload(); return; }
      const answer = await res.json();
      if (!res.ok) { throw new Error(answer.error || 'Could not update this device.'); }
      if (session !== s || action === 'stop') { return; }
      if (action === 'start') {
        s.live = true;
        status.className = 'status live';
        status.textContent = '● Live selection';
      }
      if (JSON.stringify(s.device.excluded) !== JSON.stringify(answer.excluded)) {
        s.device.excluded = answer.excluded;
        drawSaved();
        draw();
      }
    }).catch((error) => {
      if (session !== s || action === 'stop') { return; }
      if (['start', 'keep', 'move'].includes(action)) {
        s.live = false;
        status.textContent = 'Preview unavailable';
        status.className = 'status warning';
        $('.retry').hidden = false;
      }
      $('.warning[role=alert]').textContent = error.message;
    });
    return queue;
  }

  function stop() {
    const previous = session;
    session = null;
    if (previous) { send(previous, 'stop'); }
  }
  function start() {
    const s = session;
    $('.retry').hidden = true;
    $('.warning[role=alert]').textContent = '';
    status.className = 'status';
    status.textContent = 'Starting live selection…';
    send(s, 'start');
  }
  $('.retry').onclick = start;
  const timer = setInterval(() => { if (session?.live) { send(session, 'keep'); } }, 6000);
  async function finish() {
    if (box.inert) { return; }
    box.inert = true;
    stop();
    // Send the stop before dismissing, even if the user leaves immediately after Done.
    // A lost connection must not trap the user here. The server also expires unattended previews.
    await Promise.race([queue, new Promise((resolve) => setTimeout(resolve, 1200))]);
    box.close();
  }
  $('.done').onclick = finish;
  box.oncancel = (event) => { event.preventDefault(); finish(); };
  const leave = () => { stop(); box.close(); };
  window.addEventListener('pagehide', leave);
  box.onclose = () => {
    clearInterval(timer);
    window.removeEventListener('pagehide', leave);
    stop();
    box.remove();
  };

  function describe(a, b) {
    const unit = session.device.sections ? 'Section' : 'LED';
    return a === b ? unit + ' ' + a : unit + 's ' + a + '–' + b;
  }
  function drawSaved() {
    const saved = session.device.excluded, list = $('.ranges');
    const total = saved.reduce((n, [a, b]) => n + b - a + 1, 0);
    $('.saved strong').textContent = 'Excluded · ' + total;
    list.replaceChildren();
    for (const [a, b] of saved) {
      const row = document.createElement('div');
      row.className = 'lineup';
      button(row, describe(a, b), 'range', () => select(a, b, a !== b));
      button(row, 'Restore', 'link', () => change('restore', [a, b])).setAttribute('aria-label', 'Restore ' + describe(a, b));
      list.append(row);
    }
  }
  function draw() {
    const { count, sections, excluded } = session.device, [first, last] = bounds();
    const covered = excluded.some(([a, b]) => a <= first && b >= last);
    const unit = sections ? 'section' : 'LED';
    modes[0].textContent = 'Single ' + unit;
    modes.forEach((b, i) => b.setAttribute('aria-pressed', String(i === Number(range))));
    fields[0].previousElementSibling.textContent = range ? 'Start' : sections ? 'Section' : 'LED';
    fields[1].parentElement.hidden = !range;
    fields.forEach((f, i) => {
      f.max = count;
      if (document.activeElement !== f) { f.value = numbers[i]; }
      f.parentElement.classList.toggle('active', active === i);
    });
    for (const b of $('.steps').children) {
      b.disabled = Number(b.dataset.step) > 0 ? numbers[active] === count : numbers[active] === 1;
    }
    const track = $('.track');
    track.replaceChildren();
    for (const [a, b] of [...excluded, [first, last]]) {
      const mark = document.createElement('i');
      mark.style.left = 'min(' + (100 * (a - 1) / count) + '%, calc(100% - 4px))';
      mark.style.width = (100 * (b - a + 1) / count) + '%';
      track.append(mark);
    }
    $('.summary').textContent = describe(first, last) + (last > first ? ' · ' + (last - first + 1) + ' selected' : '');
    $('.total').textContent = count + ' ' + unit + (count === 1 ? '' : 's');
    save.textContent = (covered ? 'Restore' : 'Exclude') + (first === last ? ' this ' + unit : ' these ' + unit + 's');
    save.onclick = () => change(covered ? 'restore' : 'exclude', [first, last]);
    save.disabled = saving || fields.some((f, i) => (range || i === 0) && !f.validity.valid);
  }

  async function change(action, span) {
    if (saving) { return; }
    saving = true; save.disabled = true; picker.disabled = true;
    $('.warning[role=alert]').textContent = '';
    await send(session, action, span);
    saving = false;
    if (session) { picker.disabled = false; draw(); }
  }
  function move() {
    draw();
    send(session, 'move');
  }
  function select(a, b, both) {
    numbers = [a, b]; range = both; active = both ? 1 : 0;
    move();
  }
  modes[0].onclick = () => select(numbers[active], numbers[active], false);
  modes[1].onclick = () => { if (!range) { select(numbers[0], numbers[0], true); } };
  fields.forEach((field, i) => {
    field.required = true;
    field.onfocus = () => { active = i; draw(); field.select(); };
    field.oninput = () => {
      if (field.value && field.validity.valid) { numbers[i] = field.valueAsNumber; move(); }
      else { save.disabled = true; }
    };
  });
  for (const step of [-50, -10, -1, 1, 10, 50]) {
    const b = button($('.steps'), (step > 0 ? '+' : '−') + Math.abs(step), '', () => {
      numbers[active] = Math.max(1, Math.min(session.device.count, numbers[active] + step));
      move();
    });
    b.dataset.step = step;
  }

  try {
    const res = await fetch('api/exclusions', { headers: scene ? { 'X-Scene': scene } : {} });
    if (res.status === 401) { location.reload(); return; }
    if (!res.ok) { throw new Error(); }
    const { devices } = await res.json();
    if (!box.open || box.inert) { return; }
    picker.replaceChildren(new Option(devices.length ? 'Choose a device' : 'No devices set up', ''));
    picker.options[0].disabled = true;
    devices.forEach((d, i) => {
      const prefix = !scene && d.group !== d.name ? d.group + ' · ' : '';
      const same = devices.filter((other) => other.scene === d.scene && other.name === d.name);
      const suffix = same.length > 1 ? ' (' + (same.indexOf(d) + 1) + ')' : '';
      picker.add(new Option(prefix + d.name + suffix, String(i)));
    });
    picker.disabled = !devices.length;
    picker.onchange = () => {
      stop();
      const device = devices[Number(picker.value)];
      session = { device, owner: Array.from(crypto.getRandomValues(new Uint32Array(3))).join('-'), revision: 0, live: false };
      range = false; active = 0; numbers = [1, 1];
      $('.editor').hidden = false;
      $('.note').textContent = device.sections ? 'This device controls whole sections. Excluded sections stay dark.'
        : 'Only the selection lights up. Excluded LEDs stay dark.';
      drawSaved(); draw(); start();
    };
    if (devices.length === 1) { picker.value = '0'; picker.onchange(); }
  } catch (err) {
    picker.replaceChildren(new Option('Unavailable'));
    $('.warning[role=alert]').textContent = 'Could not load devices. Close and try again.';
  }
}
