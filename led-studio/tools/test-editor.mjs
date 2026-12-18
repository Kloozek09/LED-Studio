// Exercise the actual scene loader, workers and editor with simulated devices.
// No browser, network requests or controller output.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { worker } from './effect-test-worker.mjs';

const {Compose, LEDPaint, Projection, draw} = worker('studio/js/effect-worker.js');
globalThis.window = {Compose, LEDPaint, Projection, addEventListener() {}};
const {loadRoom, partsFor, showRoom} = await import('../studio/js/room.js');
const {canBend, startPlace} = await import('../studio/js/builder.js');
const {createWizard, compositionOf} = await import('../studio/js/wizard.js');

const strip = {id:'strip',setup:true,leds:3,devices:[{type:'govee',spacing:10}]};
const wall = {id:'wall',setup:true,leds:3,devices:[{type:'govee',model:'H7076'}]};
const layout = profile => ({
  coords:[-1,1,0, 0,0,0, 1,1,0], ledCount:3, devices:[{offset:0,leds:3,profile}],
  revision:'1', from:'studio', memberKeys:['1'.repeat(32)]
});
const listed = {
  scenes:[strip,wall], current:'strip', builder:{objects:{},out:[],bends:{}}, revision:'room-1',
  layouts:{strip:layout('RGB'),wall:layout('RGBW')}
};
globalThis.fetch = async path => {
  assert.equal(path,'api/room');
  return {ok:true,json:async()=>structuredClone(listed)};
};
const room = await loadRoom();
assert.equal(canBend(strip,true,null,'studio'),false);
assert.equal(canBend(strip,true,null,'studio',[[0,0,0],[0,1,0]]),true);
assert.equal(canBend(strip,true,null,'controller'),true);
assert.equal(room.parts[0].gap,0);
assert.ok(room.coords[1]>room.coords[4] && room.coords[7]>room.coords[4]);
assert.equal(room.profile,'rgbw');
const warm = {...Compose.newLayer('solid'),colors:{a:Compose.kelvin(3000)}};
assert.deepEqual(draw([warm],room.coords,partsFor(room),{profile:room.profile}).slice(12,16),[0,0,0,255]);
const phone = worker('effect-worker.js');
for (const kelvin of [2000, 3000, 6500]) {
  const white = Compose.kelvin(kelvin), solid = { ...warm, colors: { a: white } };
  for (const [profile, parts] of [['rgb'], ['rgbw'], [room.profile, partsFor(room)]]) {
    const coords = parts ? room.coords : [0, 0, 0];
    const fade = { ...Compose.newLayer('solid'), colors: { a: '#ff0000' }, fade: 0.3 };
    const base = draw([fade], coords, parts, {profile, base:white});
    assert.deepEqual(base, draw([solid,fade], coords, parts, {profile}));
    assert.deepEqual(base, phone.draw([fade], coords, parts, {profile,base:white}));
  }
}
listed.current='wall';
assert.equal((await loadRoom()).profile,room.profile);
listed.builder.out=['wall'];
assert.equal((await loadRoom()).profile,'rgb');
listed.builder.out=[];
listed.layouts.strip.coords[4]=0.8;
listed.layouts.strip.revision='2';
const revised = await loadRoom();
assert.notEqual(revised.key,room.key);
assert.notEqual(revised.coords[1],room.coords[1]);
listed.builder.bends.strip=[[0,0,0],[0.2,0,0]];
assert.equal((await loadRoom()).parts[0].gap,0.1);
assert.ok(Math.abs((room.coords[15]-room.coords[9])-startPlace({model:'H7076'},1,2).size)<0.00001);
let ready=false, dots;
const viewer={setRoom(r){dots=r.sizes;},setScales(v){dots=v;}};
const solids={want(){},ready:()=>ready,draw:()=>ready};
showRoom(viewer,room,solids,()=>null);
viewer.solids();
assert.ok(dots.every(v=>v>0));
ready=true;
viewer.solids();
assert.ok(dots.slice(0,3).every(v=>v>0));
assert.ok(dots.slice(3).every(v=>v===0));
assert.ok(room.sizes.every(v=>v>0));

// Minimal event targets let us change the real wizard fields between the HTTP
// response and completion of the library refresh without rendering any pixels.
const controls=new Map(), kept=new Map();
let whichOne;
const noop=()=>{};
function el(tag,attrs,...children) {
  return Object.assign({
    children,firstElementChild:children[0],focus:noop,remove:noop,classList:{toggle:noop},style:{setProperty:noop},dataset:{},
    setAttribute(key,value){if (key==='aria-label' && value==='Which one') { whichOne=this; }},
    append:noop,querySelectorAll:()=>[],getContext:()=>new Proxy({},{get:()=>()=>true}),
    addEventListener(event,listener){this[event]=listener;}
  },attrs);
}
function $(key) {
  if (!controls.has(key)) { controls.set(key,el()); }
  return controls.get(key);
}
globalThis.document={addEventListener:noop,querySelector:()=>null,querySelectorAll:()=>[], createElement:el,body:{append:noop}};
globalThis.localStorage={getItem:k=>kept.get(k),setItem:(k,v)=>kept.set(k,v),removeItem:k=>kept.delete(k)};
let workerJob;
globalThis.Worker=class {
  terminate(){ this.terminated=true; }
  postMessage(message){ this.message=message; workerJob=this; }
};
const later=globalThis.setTimeout;
globalThis.setTimeout=(fn,ms)=>later(fn,ms).unref();
const entry={name:'Test'}, other={name:'Other'};
let saved, refresh;
const host={
  $,el,NAME_RE:/^\w+$/,flat:()=>false,mine:()=>[entry,other],treeOn:()=>false,
  cats:{categories:[],effects:{}},viewOpts:()=>({}),layout:()=>listed.layouts.strip,
  coords:()=>listed.layouts.strip.coords,fps:()=>12,capacity:()=>2000,profile:()=>'rgb',
  saved:()=>new Promise(resolve=>{refresh=resolve;}), showing:()=>false, treeFollow:noop
};
const wizard=createWizard(host);
const roomFetch=globalThis.fetch;
globalThis.fetch=async (path,request)=>{saved=compositionOf(request.body);return {ok:true};};
const comp={name:'Test',seconds:4,base:'#000000',shape:'wall',layers:[]};
await wizard.open(entry,comp);
const pending=wizard.save();
await Promise.resolve();
$('#wz-seconds').value='30';
$('#wz-seconds').change();
refresh(entry);
assert.equal(await pending,false);
assert.equal(saved.seconds,4);
assert.equal(wizard.dirty(),true);
assert.equal(JSON.parse(kept.get('led-wizard-draft')).comp.seconds,30);
const next=wizard.save();
await wizard.open(other,{...comp,name:'Other'});
refresh(entry);
await next;
assert.equal(wizard.current(),other);
assert.equal(wizard.hold().comp.name,'Other');

// The editor can change both while DELETE is on the wire and during the list refresh.
let deleted, finishDelete, finishRefresh;
const deleting = () => new Promise(resolve => { finishDelete = () => resolve({ok:true}); });
Object.assign(host, {
  confirmDelete:async()=>true, withPin:noop, showing:()=>true,
  removed: async item => { deleted=item; return true; },
  showEffects:()=>assert.fail('A later editor should stay open')
});
globalThis.fetch=deleting;
for (const switchEditor of [true,false]) {
  await wizard.open(entry,comp);
  const removing=$('#wz-delete').click();
  await Promise.resolve();
  if (switchEditor) { await wizard.open(other,{...comp,name:'Other'}); }
  $('#wz-seconds').value='24';
  $('#wz-seconds').change();
  finishDelete();
  await removing;
  assert.equal(deleted,entry);
  assert.equal(wizard.current(),switchEditor?other:null);
  assert.equal(wizard.hold().comp.seconds,24);
  assert.equal(JSON.parse(kept.get('led-wizard-draft')).comp.seconds,24);
  assert.equal(wizard.dirty(),true);
}
host.showing=()=>false;
const app=readFileSync(new URL('../studio/js/app.js',import.meta.url),'utf8');
const removeSource=app.slice(app.indexOf('async function removedEffect('),app.indexOf('// ---------- the Effect Wizard ----------'));
const original={name:'Test',mine:true,id:'my:Test'};
const state={current:original,mine:[other],code:'old',original:'old'};
const waiting = new Map([['Test', {}], ['Other', {}]]);
const removeScript=runInNewContext(removeSource+'remove',{
  publishing:{pending:waiting},
  state,ui:{page:'work'},confirmDelete:host.confirmDelete,withPin:noop,fetch:deleting,
  loadMine:()=>new Promise(resolve=>{finishRefresh=resolve;}),
  thumbs:new Map(),forgetDrawn:noop,cats:{effects:{}},renderList:noop,showPage:host.showEffects
});
const removing=removeScript();
await new Promise(resolve=>setImmediate(resolve));
finishDelete();
await new Promise(resolve=>setImmediate(resolve));
state.current=other;
state.original='other';
state.code='edited';
finishRefresh();
await removing;
assert.deepEqual([...waiting.keys()], ['Other']);
assert.equal(state.current,other);
assert.equal(state.original,'other');
assert.equal(state.code,'edited');

// Leave the script editor before the slider debounce fires, then open the
// same tool twice. Its selects must target the new settings, while the old
// script's edit is independent of this page and the background publisher.
{
  const section = (a,b) => app.slice(app.indexOf(a),app.indexOf(b,app.indexOf(a)));
  const publishing = {pending:new Map(),busy:true}, uploads=[], fields=[];
  const layout = {revision:'same',coords:[0,0,0],ledCount:1};
  const state = {sceneId:'a',layout,code:'script',original:'script',mine:[original],current:original,
    editSession:{source:'script',seconds:4},settings:[{type:'slider',paramName:'brightness',defaultValue:10}]};
  const edit = runInNewContext([
    'let worker,runTimer,rerunTimer,runId=0; function runTool(){renderSettings(false);}',
    section('async function publishCurrent(', '// ---------- categories:'),
    section('function toolSettings()', '// "Fix stray lights"'),
    section('async function selectEffect(', '// ---------- the real tree ----------'),
    '({renderSettings,selectEffect,publishCurrent,publishSoon})'
  ].join('\n'), {
    $,state,publishing,tree:{},scenes:{list:[{id:'a',setup:true}]},TRANSITION_KINDS:[{name:'Fade'},{name:'Wipe'}],
    el(tag,...args) { const node=el(tag,...args); if (tag==='input'||tag==='select') {fields.push(node);} return node; },
    document:{body:{classList:{toggle:noop}}},closeEditor:noop,showPage:noop,renderEffectCats:noop,
    setTimeout:noop,clearTimeout:noop,updateDirty:noop,compositionOf:()=>null,fetchScenes:noop,sceneLayout:()=>layout,
    publishNote(message,kind) {assert.notEqual(kind,'bad',message);},
    drawFor:async (code,_,settings,id,job,edited,seconds)=>({anim:[code,settings[0].defaultValue,seconds]}),
    uploadDesign:async (name,anim)=>uploads.push([name,...anim])
  });
  edit.renderSettings(false);
  fields[0].value=3;
  fields[0].input();
  const tool={id:'tool:transitions',kind:'tool',name:'Transitions'};
  await edit.selectEffect(tool);
  const old=state.settings;
  await edit.selectEffect(tool);
  fields.at(-3).value='0';
  fields.at(-3).change();
  assert.equal(old[0].defaultValue,1);
  assert.equal(state.settings[0].defaultValue,0);
  await edit.publishCurrent();
  assert.equal(uploads.length,0);
  // A second effect is edited during the regular 1.5-second publish delay.
  Object.assign(state,{current:{...original,name:'B'},code:'second',original:'second',editSession:{},settings:[{defaultValue:1}]});
  edit.publishSoon();
  state.settings[0].defaultValue=7;
  edit.publishSoon();
  await edit.selectEffect(tool);
  publishing.busy=false;
  for (let i=0;i<3;i++) {await edit.publishCurrent();}
  assert.deepEqual(uploads,[['Test','script',3,4],['B','second',7,undefined]]);
  assert.equal(publishing.pending.size,0);
}

// A device switch reloads the page even when a slider is still waiting for
// the worker. Retry only the targets that failed and never reuse a changed script.
{
  const section = (a,b) => app.slice(app.indexOf(a),app.indexOf(b,app.indexOf(a)));
  const kept = new Map(), uploads = [], notices = [], reads = [];
  const sessionStorage = {getItem:k=>kept.get(k),setItem:(k,v)=>kept.set(k,v),removeItem:k=>kept.delete(k)};
  const entry = {...original,url:'test.js'};
  let code = 'script', reloads = 0, missing = true;
  function page(ids) {
    const state = {mine:[entry],sceneId:ids[0],current:entry,editSession:{source:code,seconds:4},
      code,original:code,settings:[{paramName:'brightness',defaultValue:3}]};
    const publishing = {pending:new Map()};
    return runInNewContext([
      section('const RETURN_KEY','async function returnToScreen'),
      section('async function publishCurrent(', '// ---------- categories:'),
      section('function editorTiming(', 'function rerunSoon('),
      '({state,publishing,switchScene,publishCurrent,resumeScriptUpdates})'
    ].join('\n'), {
      $,state,publishing,sessionStorage,ui:{page:'work'},useScene:noop,location:{reload(){reloads++;}},
      scenes:{list:ids.map(id=>({id,name:id,setup:true}))},setTimeout:noop,clearTimeout:noop,
      fetch:async()=>({ok:true,text:async()=>code}),fetchScenes:noop,compositionOf:()=>null,
      sceneLayout(s){reads.push(s.id);if (s.id==='a' && missing) {throw Error('missing');}return {};},
      drawFor:async (source,_,settings,id,job,edited,seconds)=>({anim:[source,settings[0].defaultValue,seconds]}),
      uploadDesign:async (name,anim,layout,script,settings,id)=>uploads.push([id,...anim]),
      publishNote(text,kind){if (kind==='bad') {notices.push(text);}}
    });
  }
  const first=page(['a','b']);
  first.state.editSession.pending=true;
  await first.switchScene('b');
  assert.equal(reloads,1);
  const next=page(['a','b','new']);
  next.resumeScriptUpdates();
  await next.publishCurrent();
  assert.deepEqual(uploads,[['b','script',3,4]]);
  assert.equal(notices.length,1);
  missing=false;
  await next.publishCurrent();
  assert.deepEqual(uploads,[['b','script',3,4],['a','script',3,4]]);
  assert.deepEqual(reads,['a','b','a']);
  assert.equal(next.publishing.pending.size,0);
  // The original settings must not be applied to a replacement effect.
  await first.switchScene('b');
  code='replacement';
  next.resumeScriptUpdates();
  await next.publishCurrent();
  assert.equal(uploads.length,2);
  assert.equal(notices.length,2);
}

// A delayed script response cannot replace a more recent selection or draft.
{
  let release;
  const waiting = new Promise(resolve=>{release=resolve;});
  const state={code:'',original:''};
  const select=runInNewContext(app.slice(app.indexOf('async function selectEffect('),app.indexOf('// ---------- running an effect'))+'selectEffect',{
    $,state,tree:{},publishing:{pending:new Map()},runId:0,closeEditor:noop,showPage:noop,renderEffectCats:noop,
    leaveRoom:noop,run:noop,document:{body:{classList:{toggle:noop}}},updateDirty:noop,compositionOf:()=>null,
    fetch:async url=>({ok:true,text:async()=>{if (url.startsWith('A?')) {await waiting;}return url[0];},json:async()=>[]})
  });
  const older=select({...original,url:'A'});
  await select({...original,name:'B',url:'B'});
  state.code='unsaved B';
  release();
  await older;
  assert.equal(state.current.name,'B');
  assert.equal(state.code,'unsaved B');
}

// Opening a whole-scene draft before the last Builder edit reaches the server
// must not leave the Wizard drawing on the previous arrangement.
globalThis.fetch=roomFetch;
host.showing=()=>true;
await wizard.open(entry,{...comp,room:true});
await new Promise(resolve=>setImmediate(resolve));
let finishMove;
const savingMove=new Promise(resolve=>{finishMove=resolve;});
const showPage=runInNewContext(app.slice(app.indexOf('function showPage('),app.indexOf('// ---------- My effects:'))+'showPage',{
  $,document,ui:{page:'builder'},tree:{previewing:false},state:{},shows:{hidden:noop},wizard,
  builder:{hidden:()=>savingMove,takeMoved:()=>true},rearranged:noop
});
showPage('wizard');
await new Promise(resolve=>setImmediate(resolve));
const beforeMove=workerJob;
listed.builder.objects.wall={x:8,y:0,z:0,rx:0,ry:0,rz:0,size:1,tall:1};
listed.revision='moved';
finishMove(true);
await new Promise(resolve=>setImmediate(resolve));
assert.equal(beforeMove.terminated,true);
assert.notEqual(beforeMove.message.coords[9],workerJob.message.coords[9]);
assert.equal(workerJob.message.coords[9],(await loadRoom()).coords[9]);
host.showing=()=>false;

let exported;
URL.createObjectURL=blob=>{exported=blob;return 'blob:effect';};
document.body.append=a=>{a.click=noop; a.remove=noop;};
const importFile=async file=>{
  $('#wz-import-file').change({target:{files:[file]}});
  await new Promise(resolve=>setImmediate(resolve));
};
for (const count of [40,41,120]) {
  const layers=Array.from({length:count},()=>Compose.newLayer('solid'));
  layers[count-1].colors.a='#112233';
  await wizard.open(entry,{...comp,layers});
  $('#wz-export').click();
  await importFile(exported);
  assert.equal(wizard.hold().comp.layers.length,count);
  assert.equal(wizard.hold().comp.layers[count-1].colors.a,'#112233');
}
await importFile(new Blob([JSON.stringify({...comp,layers:[{type:'unknown'}]})]));
assert.match($('#wz-import-note').textContent,/Unsupported layer/);
assert.equal(wizard.hold().comp.layers.length,120);

// Neither a slow file read nor a delayed reply to the script prompt owns a newer draft.
{
  let finish,dialog;
  document.removeEventListener=noop;
  document.body.append=root=>{dialog=root;};
  const slow={text:()=>new Promise(resolve=>{finish=()=>resolve(JSON.stringify(comp));})};
  for (const prompt of [false,true]) {
    await wizard.open(entry,comp);
    if (prompt) {
      await importFile(new Blob([JSON.stringify({...comp,layers:[{type:'effect',src:'// child'}]})]));
      finish=dialog.firstElementChild.children.at(-1).children.at(-1).click;
    } else { await importFile(slow); }
    await wizard.open(other,{...comp,name:'Other'});
    $('#wz-seconds').value='33';
    $('#wz-seconds').change();
    finish();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(wizard.current(),other);
    assert.equal(wizard.hold().comp.seconds,33);
    assert.equal(JSON.parse(kept.get('led-wizard-draft')).comp.seconds,33);
  }
  // A newer import supersedes the slow one even if the newer file is invalid.
  for (const valid of [false,true]) {
    await importFile(slow);
    await importFile(new Blob([valid ? JSON.stringify({...comp,seconds:24}) : 'invalid']));
    finish();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(wizard.hold().comp.seconds,valid?24:33);
    assert.equal(JSON.parse(kept.get('led-wizard-draft')).comp.seconds,valid?24:33);
  }
}
// A completed load still updates the Builder. It cannot change the scope of another effect.
for (const phase of ['read','post']) {
  await wizard.open(entry,comp);
  let release,posts=0,refreshes=0;
  host.currentDevice=()=>strip.id;
  host.rearranged=()=>refreshes++;
  globalThis.fetch=async (path,options)=>{
    assert.equal(path,'api/builder');
    if (options) { posts++; }
    if ((options?'post':'read')===phase) { await new Promise(resolve=>{release=resolve;}); }
    return {ok:true,json:async()=>({})};
  };
  const loading=wizard.loadScene('Yard');
  await new Promise(resolve=>setImmediate(resolve));
  await wizard.open(other,{...comp,name:'Other'});
  const preview=workerJob;
  release();
  await loading;
  assert.equal(posts,phase==='post'?1:0);
  assert.equal(refreshes,posts);
  assert.equal(wizard.dirty(),false);
  assert.equal(wizard.hold().comp.room,undefined);
  assert.equal(workerJob,preview);
}
globalThis.fetch=async path=>path==='api/builder' ? {ok:true,json:async()=>({})} : roomFetch(path);
await wizard.loadScene('Yard');
assert.equal(wizard.hold().comp.room,true);
assert.equal(wizard.dirty(),true);
// For an imported nested layer the slow request may be an automatic refresh
// or an earlier selection. Neither may replace a later choice or its script.
{
  const mine=host.mine;
  host.mine=()=>[entry,{name:'Alpha'},{name:'Beta'},{name:'Gamma'}];
  for (const slow of ['Alpha','Beta']) {
    let release;
    globalThis.fetch=async path=>{
      const name=path.split('/')[1].split('.')[0];
      if (name===slow) { await new Promise(resolve=>{release=resolve;}); }
      return {ok:true,text:async()=>'// '+name};
    };
    const opening=wizard.open(entry,{...comp,layers:[{...Compose.newLayer('effect'),name:'Alpha',src:'// saved'}]});
    let delayed=opening;
    if (slow==='Beta') { await opening; whichOne.value='Beta'; delayed=whichOne.change(); }
    whichOne.value='Gamma';
    await whichOne.change();
    release();
    await delayed;
    const layer=wizard.hold().comp.layers[0];
    assert.equal(layer.name,'Gamma');
    assert.equal(layer.src,'// Gamma');
    assert.equal(JSON.parse(kept.get('led-wizard-draft')).comp.layers[0].src,layer.src);
  }
  host.mine=mine;
}
globalThis.fetch=roomFetch;
// A late response for a previous map cannot become the current preview.
await wizard.open(entry,comp);
const oldJob=workerJob;
const reply=job=>job.onmessage({data:{type:'done',data:new Uint8Array(12),fps:1,frameCount:1,ledCount:3}});
reply(oldJob);
assert.equal(wizard.liveAnim().mapMark, '2');
listed.layouts.strip={...layout('RGB'),revision:'3'};
wizard.mapChanged();
assert.equal(oldJob.terminated,true);
reply(oldJob);
assert.equal(wizard.liveAnim(),null);
wizard.shown();
assert.equal(workerJob.message.coords,listed.layouts.strip.coords);
reply(workerJob);
assert.equal(wizard.liveAnim().mapMark,'3');

// Draw the saved draft with exactly what the card supplies to its worker.
globalThis.fetch=roomFetch;
for (const whole of [false, true]) {
  const leds=[{id:whole?'wall':'',member:'1'.repeat(32),n:3,runs:[[2,2,'#ff0000']]}];
  const draft={...comp,room:whole,layers:[{...Compose.newLayer('paint2d'),leds}]};
  kept.set('led-wizard-draft',JSON.stringify({comp:draft}));
  createWizard(host).shown();
  await new Promise(resolve=>setImmediate(resolve));
  const {script,coords,parts,profile,memberKeys,devices}=workerJob.message;
  const saved=compositionOf(script);
  assert.equal(saved.room,whole);
  const data=draw(saved.layers,coords,parts,{profile,memberKeys,devices,base:saved.base});
  const offset=whole?16:4;
  assert.deepEqual(data.slice(offset,offset+4),[255,0,0,0]);
}

// A drawing can be held across a pill switch. Converting it to the whole yard
// must find the painted controller even with another equal-sized device active.
{
  const stripKey='1'.repeat(32), wallKey='2'.repeat(32);
  const run=(member,n=3)=>({id:'',member,n,runs:[[2,2,'#ff0000']]});
  const missing=run('3'.repeat(32)), resized=run(wallKey,4);
  const layers=[
    {...Compose.newLayer('paint2d'),leds:[run(stripKey), missing, resized],guide:{part:'',view:'front'}},
    {...Compose.newLayer('solid'),colors:{a:'#0000ff'},leds:[{id:'',member:wallKey,n:3,runs:[[1,1]]}]}
  ];
  listed.layouts.wall.memberKeys=[wallKey];
  host.currentDevice=()=>strip.id;
  await wizard.open(entry,{...comp,layers});
  const held=structuredClone(wizard.hold());
  host.currentDevice=()=>wall.id;
  host.layout=()=>listed.layouts.wall;
  await wizard.resume(held);
  await wizard.loadScene('');
  await new Promise(resolve=>setImmediate(resolve));
  const converted=compositionOf(workerJob.message.script);
  assert.equal(converted.room,true);
  assert.equal(converted.layers[0].leds[0].id,strip.id);
  assert.equal(converted.layers[0].guide.part,strip.id);
  assert.deepEqual(converted.layers[0].leds.slice(1),[missing,resized]);
  assert.equal(converted.layers[1].leds[0].id,wall.id);
  await wizard.open(entry,converted);
  await new Promise(resolve=>setImmediate(resolve));
  const {script,coords,parts,profile}=workerJob.message, saved=compositionOf(script);
  const rgb=draw(saved.layers,coords,parts,{profile,base:saved.base});
  assert.deepEqual(rgb.slice(4,8),[255,0,0,0]);
  assert.deepEqual(rgb.slice(12,20),[0,0,255,0, 0,0,0,0]);
  assert.deepEqual(phone.draw(saved.layers,coords,parts,{profile,base:saved.base}),rgb);
  // Duplicate keys are ambiguous. A late room request cannot retarget a new effect either.
  listed.layouts.wall.memberKeys=[stripKey];
  await wizard.resume(held);
  await wizard.loadScene('');
  assert.equal(wizard.hold().comp.layers[0].leds[0].id,'');
  await wizard.resume(held);
  let release;
  globalThis.fetch=async path=>{await new Promise(resolve=>{release=resolve;});return roomFetch(path);};
  const loading=wizard.loadScene('');
  await wizard.open(other,comp);
  release();
  await loading;
  assert.equal(wizard.hold().comp.room,undefined);
  assert.equal(wizard.current(),other);
  globalThis.fetch=roomFetch;
}
console.log('Camera strip maps, room profile, preview updates, drafts, drawing scope and layer round trips passed.');
