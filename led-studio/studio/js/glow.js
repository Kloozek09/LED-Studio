// "Remove soft glow": every picture of lights can be drawn with each light as a plain flat dot of its color, with
// no glow round it, instead of the usual soft point of light. One choice for all of them, remembered on this device.
// A button with the class "glow-toggle" anywhere on the page switches it, and reads "Remove soft glow" or
// "Show soft glow" as the case is.
const KEY = 'led-studio-no-glow', heard = [];
let off = false;
try { off = localStorage.getItem(KEY) === '1'; } catch (err) { off = false; }

export const noGlow = () => off;
export const onGlow = (then) => { heard.push(then); };

function label() {
  for (const b of document.querySelectorAll('.glow-toggle')) {
    b.textContent = off ? 'Show soft glow' : 'Remove soft glow';
    b.setAttribute('aria-pressed', String(off));
  }
}

document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('.glow-toggle');
  if (!b) { return; }
  off = !off;
  try { localStorage.setItem(KEY, off ? '1' : '0'); } catch (err) { /* private browsing: it lasts until the page closes */ }
  label();
  for (const then of heard) { then(off); }
});
if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', label); } else { label(); }
