import assert from 'node:assert/strict';
import { worker } from './effect-test-worker.mjs';
import { drawingPoints, hitStroke, cleanGuide, guideParts } from '../studio/js/drawing.js';
import { loadRoom } from '../studio/js/room.js';

const studio = worker('studio/js/effect-worker.js'), phone = worker('effect-worker.js');
const { Compose, LEDPaint, draw } = studio;
const xyz = new Float64Array(12 * 3);
const marks = drawingPoints(xyz, [{first: 0, count: 12}], 'window', 1, false, 1);
const xy = p => [p.x, p.y + 0];
assert.deepEqual([0,3,6,9].map(i => xy(marks[i])), [[0,0],[0,-1],[1,-1],[1,0]]);
const door = drawingPoints(xyz, [{first: 1, count: 11}], 'door', 0.5, false, 1);
assert.deepEqual([0,4,6,10].map(i => xy(door[i])), [[0,0],[0,-1],[0.5,-1],[0.5,0]]);
assert.equal(door[10].index, 11);
assert.equal(door[10].number, 11);
assert.equal(cleanGuide({view:'missing'}), null);
assert.equal(cleanGuide({view:'door',ratio:999}).ratio, 300);
assert.equal(cleanGuide({view:'orbit',yaw:12,pitch:Infinity}), null);
assert.equal(cleanGuide({view:'orbit',yaw:12,pitch:-93}).pitch, -90);
assert.equal(cleanGuide({view:'constructor'}), null);

// Snap and free rotation change the projection without moving LED addresses.
const scene = [0,0,0, 0,0,2, 2,0,0, 2,2,0];
const objects = [{id:'tree',first:0,count:2}, {id:'window',first:2,count:2}];
const view = cleanGuide({view:'orbit',yaw:-42.5,pitch:17.25,flip:true,part:'*',
  hidden:['tree', 'tree', '', '*', false, null, 'x'.repeat(129)]});
assert.deepEqual(view.hidden, ['tree']);
const restored = cleanGuide(JSON.parse(JSON.stringify(view)));
assert.deepEqual(restored, view);
const house = {id:'roof'}, porch = {id:'door'};
assert.deepEqual(guideParts([house,...objects,porch], restored), [house,objects[1],porch]);
assert.deepEqual(guideParts(objects, {part:'*'}), objects);
assert.deepEqual(guideParts(objects, {part:'window'}), [objects[1]]);
assert.deepEqual(guideParts(objects, {part:'missing'}), []);
const project = (view, angles, shown = objects) => drawingPoints(scene, shown, view, 1, false, 1, angles);
for (const [face, angles] of [['front',[0,0]], ['back',[180,0]], ['side',[90,0]], ['left',[-90,0]],
  ['top',[0,90]], ['bottom',[0,-90]], ['iso',[45,35.264]]]) {
  const mapped = project(face);
  assert.deepEqual(mapped.map(xy), project('orbit', angles).map(xy));
  assert.deepEqual(mapped.map(p => p.index), [0,1,2,3]);
}
assert.ok(project('front')[0].x < project('front')[2].x);
assert.ok(project('back')[0].x > project('back')[2].x);
assert.ok(project('top')[0].y < project('top')[1].y);
assert.ok(project('side')[0].x > project('side')[1].x);
const isolated = project('orbit', [32,19], objects.slice(1)).map(p => ({...p,sx:p.x,sy:p.y}));
assert.deepEqual(hitStroke(isolated, {x:-10,y:0}, {x:10,y:0}, 20).map(p => p.index), [2,3]);
// Hiding the tree recenters the visible window but must keep the actual
// rotation and bends. The original device map is a straight horizontal row.
{
  const row = {revision:'map', from:'controller', ledCount:4, coords:[0,0,0, 1,0,0, 2,0,0, 3,0,0], devices:[{leds:4}]};
  const yard = {revision:'room', layouts:{tree:row,window:row},
    scenes:['tree','window'].map(id => ({id,setup:true,leds:4,devices:[{type:'govee',spacing:10}]})),
    builder:{objects:{window:{x:3,y:1,z:0,rx:0,ry:60,rz:0,size:1,tall:1}},
      bends:{window:[[0,0,0],[0,0.1,0],[0.1,0.1,0],[0.1,0,0]]}}};
  const savedFetch=globalThis.fetch;
  globalThis.fetch=async()=>({ok:true,json:async()=>yard});
  const room=await loadRoom();
  globalThis.fetch=savedFetch;
  const windowOnly=guideParts(room.parts,{part:'window'});
  const picture=(face,parts)=>drawingPoints(room.coords,parts,face,1,false,1,[42,15]).slice(-4);
  assert.deepEqual(picture('front',windowOnly).map(p=>p.index),[4,5,6,7]);
  for (const face of ['front','side','top','orbit']) {
    const all=picture(face,room.parts), one=picture(face,windowOnly);
    for (const axis of ['x','y','depth']) {
      for (let i=1;i<4;i++) {
        assert.ok(Math.abs((one[i][axis]-one[0][axis])-(all[i][axis]-all[0][axis]))<1e-8);
      }
    }
  }
  assert.ok(picture('front',windowOnly)[1].y < picture('front',windowOnly)[0].y);
  for (const guide of ['window','door','row']) {
    assert.deepEqual(picture(guide,windowOnly).map(xy),drawingPoints(row.coords,[{first:0,count:4}],guide,1,false,1).map(xy));
  }
}
const dense = Array.from({length:500}, (_, i) => ({sx:i,sy:i % 2 ? 12 : 1}));
assert.equal(hitStroke(dense, {x:0,y:0}, {x:500,y:0}, 16).length, 500);
assert.equal(hitStroke(dense, {x:0,y:0}, {x:500,y:0}, 4).length, 250);
const dots = marks.map(p => ({...p, sx: p.x * 90, sy: p.y * 90}));
const hit = (a, b, box) => hitStroke(dots, a, b, 3, box).map(p => p.number);
assert.deepEqual(hit({x:90,y:-90}, {x:0,y:-90}), [7,6,5,4]);
assert.deepEqual(hit({x:5,y:5}, {x:-5,y:-65}, true), [1,2,3]);

const red = '#ff0000', green = '#00ff00', blue = '#0000ff';
const R = [255,0,0,0], G = [0,255,0,0], B = [0,0,255,0], off = [0,0,51,0];
const strip = [0,0,0, 1,0,0, 2,0,0, 3,0,0];
const points = new Map([[3, green], [2, green], [0, red]]);
const leds = LEDPaint.pack(points, null, 4, true);
const json = value => JSON.parse(JSON.stringify(value));
assert.deepEqual(json(leds), [{id:'', n:4, runs:[[4,3,green],[1,1,red]]}]);
assert.deepEqual(json(Array.from(LEDPaint.unpack(leds, null, 4, true))), Array.from(points));
const paint = {...Compose.newLayer('paint2d'), leds};
const base = {...Compose.newLayer('solid'), colors:{a:blue}};
const still = draw([base, paint], strip);
assert.deepEqual(still.slice(0,16), [...R,...B,...G,...G]);
assert.deepEqual(phone.draw([base,paint], strip), still);
const mask = {...base, leds:[{id:'',n:4,runs:[[2,3]]}]};
assert.deepEqual(draw([mask],strip).slice(0,16), [...off,...B,...B,...off]);
for (const invalid of [null, [], {}, [{id:'',n:4,runs:[[1,9],[0,2],[3,3,'bad']]}], [{id:'',n:5,runs:[[1,4,red]]}]]) {
  assert.deepEqual(draw([{...paint, leds:invalid}],strip),draw([],strip));
}
for (const motion of [1,2,3,4]) {
  const layer = {...paint, p:{...paint.p, motion}};
  const anim = draw([layer], strip);
  assert.deepEqual(anim, phone.draw([layer],strip));
  assert.notDeepEqual(anim, still);
  for (let f=0;f<60;f++) { assert.deepEqual(anim.slice(16*f+4,16*f+8),off); }
  if (motion === 1) {
    assert.deepEqual(anim.slice(0,16), [...off,...off,...off,...G]);
    assert.deepEqual(draw([{...layer,p:{...layer.p,reverse:true}}],strip).slice(0,16), [...R,...off,...off,...off]);
  }
}
const parts = ['top','bottom'].map((id,i)=>({id,first:i*2,count:2,own:strip.slice(0,6),lay:'line'}));
const mapped = {...paint,leds:LEDPaint.pack(points, parts, 4, true)};
const moved = parts.map((p,i)=>({...p,first:(1-i)*2}));
const across = new Map([[0,red],[2,green],[1,red],[3,green]]);
const alternating = {...paint, leds:LEDPaint.pack(across, parts, 4, true), p:{...paint.p,motion:1,trail:1}};
assert.deepEqual(json(Array.from(LEDPaint.unpack(alternating.leds, parts, 4, true))), Array.from(across));
const chase = draw([alternating],strip,parts);
assert.deepEqual(chase.slice(15*16,16*16), [...off,...off,...G,...off]);
const copies = draw([{...alternating,per:true}],strip,parts);
assert.deepEqual(copies.slice(30*16,31*16), [...off,...R,...off,...G]);
for (const per of [false,true]) {
  const layer = {...mapped,per};
  assert.deepEqual(draw([layer],strip,moved).slice(0,16), [...G,...G,...R,...off]);
  assert.deepEqual(draw([{...layer,only:['top']}],strip,moved).slice(0,16), [...off,...off,...R,...off]);
  assert.deepEqual(draw([layer],strip,moved), phone.draw([layer],strip,moved));
  assert.deepEqual(draw([{...layer,only:['missing']}],strip,moved),draw([],strip,moved));
}
// Twinkly group reordered without changing its total or either member's size.
const [a,b,c] = ['a','b','c'].map(key => key.repeat(32));
const group = {memberKeys:[a,b], devices:[{offset:0,leds:2},{offset:2,leds:2}]};
const reversed = {...group, memberKeys:[b,a]};
const target = LEDPaint.single(group,4);
const paired = {...paint, leds:LEDPaint.pack(points, target,4,true)};
assert.deepEqual(json(paired.leds),[
  {id:'',member:b,n:2,runs:[[2,1,green]]}, {id:'',member:a,n:2,runs:[[1,1,red]]}
]);
for (const render of [draw,phone.draw]) {
  assert.deepEqual(render([paired],strip,null,reversed).slice(0,16), [...G,...G,...R,...off]);
  assert.deepEqual(render([paired],strip,null,{...group,memberKeys:[c,b]}).slice(0,16), [...off,...off,...G,...G]);
  assert.deepEqual(render([paint],strip,null,group),render([],strip));
  const adopted = {...paint, leds:LEDPaint.bindLegacy(leds,target,4,true)};
  assert.deepEqual(render([adopted],strip,null,reversed),render([paired],strip,null,reversed));
  const part = {...target[0],id:'both',own:strip,lay:'line'};
  const fill = {...base,leds:LEDPaint.pack(new Map([[0,true],[1,true]]),[part],4,false)};
  assert.deepEqual(render([fill],strip,[{...part,...reversed}]).slice(0,16),[...off,...off,...B,...B]);
  for (const memberKeys of [[],[a],[b,b],['bad',a]]) {
    assert.deepEqual(render([paired],strip,null,{...group,memberKeys}), render([],strip));
  }
}

// A saved "One of my effects" layer may contain a single-device drawing.
// It follows the member even when that member is on the second device.
const nested = layer => ({ ...Compose.newLayer('effect'),
  src: 'var composition = ' + JSON.stringify({ seconds: 3, base: '#000000', layers: [layer] }) +
    '; var settings = Compose.settings(composition); function createAnimation(s){return Compose.animation(composition,s);}' });
const boundParts = parts.map((part, i) => ({...part, devices:[{offset:0,leds:2}], memberKeys:[i ? b : a]}));
const child = nested({...paint,leds:[{id:'',member:b,n:2,runs:[[1,1,green]]}]});
for (const render of [draw, phone.draw]) {
  const renderParts = (layer, devices) => render([layer], strip, devices).slice(0,16);
  assert.deepEqual(renderParts(child,boundParts), [...off,...off,...G,...off]);
  assert.deepEqual(renderParts(child,boundParts.map(p=>({...p,first:2-p.first}))), [...G,...off,...off,...off]);
  assert.deepEqual(renderParts({...child,only:['top']},boundParts), [...off,...off,...off,...off]);
  assert.deepEqual(renderParts(child,boundParts.map(p=>({...p,memberKeys:[b]}))), [...off,...off,...off,...off]);
  assert.deepEqual(renderParts(child,[{...target[0],id:'both'}]), [...off,...off,...G,...off]);
  const first = (...layers) => render(layers,strip,null,{profile:'rgbw',base:'#000000'}).slice(0,4);
  for (const kelvin of [2000,3000,6500]) {
    const white = {...base,colors:{a:Compose.kelvin(kelvin)}};
    const saved = nested(white);
    assert.deepEqual(first(saved), first(white));
    assert.deepEqual(first({...saved,p:{clear:false}}), first(white));
    assert.deepEqual(first(saved, base), B);
    if (kelvin === 3000) {
      assert.deepEqual(first({...saved,opacity:0.5}), [0,0,0,127]);
      assert.deepEqual(first(base,{...saved,blend:'add'}), [0,0,255,255]);
      assert.deepEqual(first(white,{...saved,blend:'multiply'}), [0,0,0,255]);
      assert.deepEqual(first(nested(saved)), [0,0,0,255]);
    }
  }
}

// At 12 fps the old point samples skipped the end of the stroke, or whole sections
// when a short chase advanced more LEDs per frame than its trail could cover.
const count = 600, frames = 144, coords = new Float64Array(count*3);
const full = [{id:'',n:count,runs:[[1,count,red]]}];
const timing = {maxFrameRate:12,movieCapacity:frames,seconds:12};
const visible = (data,f,i) => data[(f*count+i)*4] > 0;
const allLit = (data,f) => {
  for (let i=0;i<count;i++) { if (!visible(data,f,i)) { return false; } }
  return true;
};
for (const reverse of [true,false]) {
  for (const cycles of [1,4,12]) {
    const layer = {...paint,leds:full,p:{motion:2,cycles,reverse}};
    const data = draw([layer],coords,null,timing);
    for (let f=frames/cycles-1;f<frames;f+=frames/cycles) { assert.ok(allLit(data,f)); }
    assert.equal(visible(data,0,0), !reverse);
    assert.equal(visible(data,0,count-1), reverse);
  }
  for (const motion of [1,2]) {
    const layer = {...paint,leds:full,p:{motion,cycles:4,reverse,trail:1},start:0.25,end:0.5};
    const data = phone.draw([layer],coords,null,timing);
    for (let i=0;i<count;i++) {
      let lit=false;
      for (let f=0;f<frames;f++) { if (visible(data,f,i)) { lit=true; assert.ok(f>36 && f<72); } }
      assert.ok(lit, 'Missed LED ' + (i+1));
    }
    if (motion === 2) { assert.ok(allLit(data,71)); }
  }
}
const sections = ['A','B'].map((id,i)=>({id,first:i*300,count:300,own:coords.slice(0,900),lay:'line'}));
const own = {...paint, leds:sections.map(({id})=>({id,n:300,runs:[[1,300,red]]})),per:true,p:{motion:2,cycles:12}};
assert.ok(allLit(draw([own],coords,sections,timing),143));
console.log('Drawing, masks, motion coverage, group reordering and mobile playback passed.');
