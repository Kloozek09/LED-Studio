// Questions and messages shown inside the page, in place of the browser's own pop-up boxes.
//   ask(text)              a question with two buttons; resolves true or false. With { save }, a Save button too
//   tell(text)             a message with one button
//   askText(label, value)  a line of text to type; resolves the text, or null if it was cancelled
// A text that opens with a question ("Leave this effect? It has changes...") has the question as its heading.

const VERBS = { Open: 'Open', Replace: 'Replace', Delete: 'Delete', Discard: 'Discard', Leave: 'Leave', Bring: 'Bring back', Restore: 'Restore', Carry: 'Carry on' };

function make(tag, props, ...kids) {
  const e = Object.assign(document.createElement(tag), props || {});
  for (const k of kids) { if (k) { e.append(k); } }
  return e;
}

function show(text, build) {
  return new Promise((resolve) => {
    // The heading: a question the text opens with, or the one it closes with ("... will not come with it. Carry on?").
    const cut = text.indexOf('? '), ends = cut < 0 && /[?:]$/.test(text), last = ends ? text.lastIndexOf('. ') : -1;
    const head = cut >= 0 ? text.slice(0, cut + 1) : last >= 0 ? text.slice(last + 2) : ends ? text : '';
    const rest = cut >= 0 ? text.slice(cut + 2) : last >= 0 ? text.slice(0, last + 1) : ends ? '' : text;
    const title = make('h2', { tabIndex: -1, textContent: head || 'LED Studio' });
    const box = make('div', { className: 'dialog-card' }, title, rest ? make('p', { textContent: rest }) : null);
    const root = make('div', { className: 'dialog' }, box);
    root.setAttribute('role', 'alertdialog');
    root.setAttribute('aria-modal', 'true');
    const before = document.activeElement;
    const done = (answer) => {
      root.remove();
      document.removeEventListener('keydown', onKey, true);
      if (before && before.focus && before.isConnected) { before.focus(); }
      resolve(answer);
    };
    const keys = build(box, done, head);
    const onKey = (e) => {
      if (keys.busy) { return; }                    // it is saving, perhaps with a question of its own on screen
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); keys.no(); }
      else if (e.key === 'Enter') {
        e.stopPropagation();
        const at = document.activeElement;                  // on a button, Enter presses that button, as it does anywhere
        if (at && at.tagName === 'BUTTON' && root.contains(at)) { return; }
        e.preventDefault();
        keys.yes();
      }
      else if (e.key !== 'Tab') { e.stopPropagation(); }                    // the page's own shortcuts wait their turn
    };
    document.addEventListener('keydown', onKey, true);
    root.addEventListener('pointerdown', (e) => { if (e.target === root) { keys.no(); } });
    document.body.append(root);
    keys.focus();
  });
}

export function ask(text, opts) {
  return show(text, (box, done, head) => {
    const word = (opts && opts.yes) || VERBS[head.split(' ')[0]] || 'Continue';
    const no = make('button', { type: 'button', textContent: (opts && opts.no) || 'Cancel' });
    const yes = make('button', { type: 'button', className: /^(Delete|Discard|Replace)$/.test(word) ? 'danger' : 'primary', textContent: word });
    no.addEventListener('click', () => done(false));
    yes.addEventListener('click', () => done(true));
    // A question about leaving unsaved work also offers to save it, at the left. opts.save does the saving and
    // says whether it worked: if so the answer is yes (carry on), if not it is no (stay, and see what went wrong).
    let keep = null;
    if (opts && opts.save) {
      keep = make('button', { type: 'button', className: 'primary dialog-save', textContent: 'Save' });
      keep.addEventListener('click', async () => { if (keys.busy) { return; } keys.busy = true; box.parentElement.hidden = true; let ok = false; try { ok = !!(await opts.save()); } catch (err) { ok = false; } done(ok); });
      yes.className = 'danger';
    }
    box.append(make('div', { className: 'dialog-buttons' }, keep, no, yes));
    const keys = { busy: false, yes: () => (keep ? keep.click() : done(true)), no: () => done(false), focus: () => (keep || yes).focus() };
    return keys;
  });
}

export function tell(text) {
  return show(text, (box, done) => {
    const ok = make('button', { type: 'button', className: 'primary', textContent: 'OK' });
    ok.addEventListener('click', () => done(undefined));
    box.append(make('div', { className: 'dialog-buttons' }, ok));
    return { yes: () => done(undefined), no: () => done(undefined), focus: () => ok.focus() };
  });
}

export function askText(label, value, opts) {
  return show(label, (box, done) => {
    const o = opts || {};
    const input = make('input', { type: o.secret ? 'password' : 'text', value: value || '', maxLength: o.max || 60, autocomplete: 'off', className: o.secret ? '' : 'dialog-text' });
    input.setAttribute('aria-label', label);
    if (o.digits) { input.inputMode = 'numeric'; input.addEventListener('input', () => { input.value = input.value.replace(/\D/g, ''); }); }
    const no = make('button', { type: 'button', textContent: 'Cancel' }), yes = make('button', { type: 'button', className: 'primary', textContent: o.yes || 'OK' });
    no.addEventListener('click', () => done(null));
    yes.addEventListener('click', () => done(input.value));
    box.append(input, make('div', { className: 'dialog-buttons' }, no, yes));
    return { yes: () => done(input.value), no: () => done(null), focus: () => { input.focus(); input.select(); } };
  });
}
