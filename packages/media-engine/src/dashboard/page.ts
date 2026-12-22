// The two web pages. Plain HTML and JavaScript, no build step. All text from files is put on the page with
// textContent, never as HTML, so a strange hook line or file name cannot inject anything.

const STYLE = `
:root{color-scheme:dark;--bg:#0d0b14;--card:#171322;--line:#2b2440;--text:#f3f0fa;--muted:#9a93b3;--accent:#ff2d95;--ok:#2ecc71;--bad:#ff5c5c}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:16px/1.4 system-ui,Segoe UI,Roboto,sans-serif}
header{display:flex;gap:12px;align-items:center;flex-wrap:wrap;padding:14px 18px;border-bottom:1px solid var(--line);position:sticky;top:0;background:var(--bg);z-index:5}
h1{font-size:18px;margin:0 12px 0 0}h1 span{color:var(--accent)}
button,a.btn{background:var(--card);color:var(--text);border:1px solid var(--line);border-radius:8px;padding:8px 14px;font:inherit;cursor:pointer;text-decoration:none}
button.on{border-color:var(--accent);color:var(--accent)}button:hover,a.btn:hover{border-color:var(--accent)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:16px;padding:18px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;overflow:hidden;display:flex;flex-direction:column}
.card.approved{border-color:var(--ok)}.card.rejected{opacity:.45}
video{width:100%;aspect-ratio:9/16;background:#000;display:block}
.meta{padding:10px 12px;display:flex;flex-direction:column;gap:6px;font-size:14px}
.badge{display:inline-block;padding:1px 8px;border-radius:99px;font-size:12px;border:1px solid var(--line);color:var(--muted)}
.badge.low{color:#ffb84d;border-color:#ffb84d}.badge.high{color:var(--ok);border-color:var(--ok)}
.row{display:flex;gap:8px}.row button{flex:1}
.ok{color:var(--ok)}.bad{color:var(--bad)}.muted{color:var(--muted)}
code{font-size:12px;color:var(--muted);word-break:break-all}
.empty{padding:40px 18px;color:var(--muted);max-width:700px}
main{padding:0 18px 8px}.bar{display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:14px 0}
.panel{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:12px 16px;margin:14px 18px}main .panel{margin:14px 0}
h2{font-size:16px;margin:4px 0 10px}.fields{display:flex;gap:14px;flex-wrap:wrap;align-items:flex-end}
.field{display:flex;flex-direction:column;gap:4px;font-size:13px;color:var(--muted)}
input[type=text],input[type=number],select,textarea{background:#0f0c18;color:var(--text);border:1px solid var(--line);border-radius:8px;padding:8px 10px;font:inherit;min-width:140px}
textarea{width:100%}.rec{display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:10px 0;border-top:1px solid var(--line)}.recinfo{flex:1;min-width:200px}
button.small{padding:4px 10px;font-size:13px}button.big{padding:12px 22px;font-size:17px;background:var(--accent);border-color:var(--accent);color:#fff}button:disabled{opacity:.45;cursor:default}
.job{padding:8px 0;border-top:1px solid var(--line);font-size:14px}.job.failed{color:var(--bad)}.job ul{margin:6px 0 0;padding-left:20px;color:var(--muted)}
.prog{height:6px;background:var(--line);border-radius:4px;overflow:hidden;margin-top:6px}.progin{height:100%;background:var(--accent)}
.toast{position:fixed;bottom:16px;left:50%;transform:translateX(-50%);background:var(--bad);color:#fff;padding:10px 16px;border-radius:8px;display:none;max-width:90vw}.toast.show{display:block}
.editor{display:flex;gap:24px;flex-wrap:wrap;align-items:flex-start}.ctrl{flex:1;min-width:280px;max-width:560px;display:flex;flex-direction:column;gap:10px}
.phone{width:270px;background:#000;border:1px solid var(--line);border-radius:14px;overflow:hidden;display:flex;flex-direction:column;aspect-ratio:9/16}
.phdr{height:27%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;text-align:center}
.ptitle{font-weight:800;letter-spacing:.5px;font-size:20px}.phandle{color:var(--accent);font-size:12px;font-weight:700}
.pline{height:3px;background:var(--accent)}.phone video{width:100%;aspect-ratio:16/9;background:#111;display:block}
.pcap{flex:1;display:flex;align-items:center;justify-content:center;padding:8px;text-align:center;font-weight:700;font-size:15px}
input[type=range]{flex:1}
`;

export const DASHBOARD_SCRIPT = `
var H={'X-VicePulse':'1','Content-Type':'application/json'};
var POLL=window.__POLL_MS||1500;
var S={tab:'clips',filter:'all',clips:[],recs:[],jobs:[],cfg:{canTranscribe:false,brand:{title:'',handle:''}},ed:null,opts:loadOpts(),seen:{}};
function loadOpts(){var d={max:5,mic:false,layout:'stacked',hook:'',auto:false,ai:false,tight:false};try{var s=JSON.parse(localStorage.getItem('vp-opts')||'{}');for(var k in s)d[k]=s[k]}catch(e){}return d}
function saveOpts(){try{localStorage.setItem('vp-opts',JSON.stringify(S.opts))}catch(e){}}
function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!==undefined)e.textContent=x;return e}
function fmt(s){var m=Math.floor(s/60),r=(s%60).toFixed(1);return m+':'+(r<10?'0':'')+r}
function api(url,body){var o=body===undefined?{}:{method:'POST',headers:H,body:JSON.stringify(body)};return fetch(url,o).then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j.error||'Something went wrong');return j})})}
function loadClips(){return api('/api/clips').then(function(d){S.clips=d.clips})}
function loadRecs(){return api('/api/recordings').then(function(d){S.recs=d.recordings})}
function decide(id,decision){return api('/api/decision',{id:id,decision:decision}).then(loadClips).then(render)}
function labeled(text,inp){var l=el('label','field');l.appendChild(el('span','',text));l.appendChild(inp);return l}
function input(type,val,cb){var i=document.createElement('input');i.type=type;if(type==='checkbox')i.checked=!!val;else i.value=val;i.oninput=i.onchange=function(){cb(type==='checkbox'?i.checked:i.value)};return i}

function render(){
  var v=document.getElementById('view');v.textContent='';
  document.querySelectorAll('[data-tab]').forEach(function(b){b.classList.toggle('on',b.getAttribute('data-tab')===S.tab||(S.tab==='editor'&&b.getAttribute('data-tab')==='recs'))});
  if(S.tab==='clips')viewClips(v);else if(S.tab==='recs')viewRecs(v);else viewEditor(v);
  renderJobs();
}

function viewClips(v){
  var bar=el('div','bar');
  [['all','All'],['pending','To review'],['approved','Approved'],['rejected','Rejected']].forEach(function(f){var b=el('button',S.filter===f[0]?'on':'',f[1]);b.onclick=function(){S.filter=f[0];render()};bar.appendChild(b)});
  var n=function(d){return S.clips.filter(function(c){return c.decision===d}).length};
  bar.appendChild(el('span','muted',S.clips.length+' clips · '+n('approved')+' approved · '+n('rejected')+' rejected'));
  v.appendChild(bar);
  if(!S.clips.length){var e=el('div','empty');e.appendChild(el('p','','No clips yet.'));var b=el('button','on','Go to Recordings and make some');b.onclick=function(){S.tab='recs';render()};e.appendChild(b);v.appendChild(e);return}
  var g=el('div','grid');
  S.clips.filter(function(c){return S.filter==='all'||c.decision===S.filter}).forEach(function(c){
    var card=el('div','card '+c.decision);
    var vid=document.createElement('video');vid.controls=true;vid.preload='metadata';vid.setAttribute('playsinline','');vid.src=c.media;if(c.thumb)vid.poster=c.thumb;card.appendChild(vid);
    var m=el('div','meta');
    var top=el('div','',(c.manual?'By hand · ':'#'+c.rank+' · ')+fmt(c.startSec)+' – '+fmt(c.endSec)+(c.manual?' ':' · score '+c.score+' '));
    if(!c.manual)top.appendChild(el('span','badge '+(c.confidence||'high'),c.confidence==='low'?'low confidence':'clear highlight'));
    m.appendChild(top);
    if(c.hook){var h=el('div','muted','Hook: ');var hs=el('span','',c.hook);hs.setAttribute('dir','auto');h.appendChild(hs);m.appendChild(h)}
    var row=el('div','row');
    var a=el('button','ok','Approve');a.onclick=function(){decide(c.id,c.decision==='approved'?'pending':'approved')};
    var r=el('button','bad','Reject');r.onclick=function(){decide(c.id,c.decision==='rejected'?'pending':'rejected')};
    row.appendChild(a);row.appendChild(r);m.appendChild(row);
    var pr=el('div','row');var cp=el('button','small','Copy file path');cp.onclick=function(){try{navigator.clipboard.writeText(c.path);cp.textContent='Copied'}catch(e){cp.textContent='Copy failed'}};pr.appendChild(cp);m.appendChild(pr);
    m.appendChild(el('code','',c.path));
    card.appendChild(m);g.appendChild(card);
  });
  v.appendChild(g);
}

function viewRecs(v){
  var o=S.opts;
  var panel=el('div','panel');panel.appendChild(el('h2','','Settings for auto-clip'));
  var f=el('div','fields');
  var max=input('number',o.max,function(x){o.max=Math.max(1,Math.min(10,Number(x)||5));saveOpts()});max.min=1;max.max=10;
  f.appendChild(labeled('Clips to find',max));
  f.appendChild(labeled('My mic is on audio track 2',input('checkbox',o.mic,function(x){o.mic=x;saveOpts()})));
  var sel=document.createElement('select');[['stacked','Header, gameplay in the middle, captions below'],['blur-fit','Gameplay over blurred background'],['fill','Fill the screen']].forEach(function(p){var op=document.createElement('option');op.value=p[0];op.textContent=p[1];sel.appendChild(op)});sel.value=o.layout;sel.onchange=function(){o.layout=sel.value;saveOpts()};
  f.appendChild(labeled('Layout',sel));
  var hk=input('text',o.hook,function(x){o.hook=x;saveOpts()});hk.setAttribute('dir','auto');hk.placeholder='Leave empty to rotate the presets';
  f.appendChild(labeled('Opening line (hook)',hk));
  if(S.cfg.canAi)f.appendChild(labeled('AI picks the best clips and writes hooks (sends clips to Google)',input('checkbox',o.ai,function(x){o.ai=x;saveOpts()})));
  f.appendChild(labeled('Start close to the action',input('checkbox',o.tight,function(x){o.tight=x;saveOpts()})));
  if(S.cfg.canTranscribe)f.appendChild(labeled('Get captions automatically (Groq free tier, or paid OpenAI)',input('checkbox',o.auto,function(x){o.auto=x;saveOpts()})));
  panel.appendChild(f);v.appendChild(panel);
  var list=el('div','panel');list.appendChild(el('h2','','Recordings'));
  if(!S.recs.length)list.appendChild(el('p','muted','No recordings found. Put your OBS recordings (.mkv or .mp4) in the folder this dashboard watches.'));
  S.recs.forEach(function(r){
    var row=el('div','rec');
    var info=el('div','recinfo');info.appendChild(el('strong','',r.name));info.appendChild(el('div','muted',r.sizeMB+' MB · '+new Date(r.modifiedMs).toLocaleString()+' · '+(r.clipCount?r.clipCount+' clips':'no clips yet')));
    row.appendChild(info);
    var a=el('button','on','Auto-clip');a.onclick=function(){a.disabled=true;api('/api/analyze',{recording:r.id,maxClips:o.max,mic:o.mic,layout:o.layout,hook:o.hook,autoCaptions:o.auto,ai:o.ai,tight:o.tight}).then(tick).catch(showError).then(function(){a.disabled=false})};
    var m=el('button','','Pick by hand');m.onclick=function(){openEditor(r)};
    var c=el('button','','Check audio');c.onclick=function(){api('/api/audio-check',{recording:r.id}).then(tick).catch(showError)};
    row.appendChild(a);row.appendChild(m);row.appendChild(c);list.appendChild(row);
  });
  v.appendChild(list);
}

function showError(e){var n=document.getElementById('toast');n.textContent=e.message;n.className='toast show';setTimeout(function(){n.className='toast'},6000)}

function openEditor(rec){S.ed={rec:rec,start:0,end:12};S.tab='editor';render();if(!rec.previewId)api('/api/preview',{recording:rec.id}).then(tick).catch(showError)}

function viewEditor(v){
  var ed=S.ed,o=S.opts;
  var back=el('button','','< Back to recordings');back.onclick=function(){S.tab='recs';render()};v.appendChild(back);
  v.appendChild(el('h2','',ed.rec.name));
  var wrap=el('div','editor');
  var phone=el('div','phone');
  var hdr=el('div','phdr');hdr.appendChild(el('div','ptitle',S.cfg.brand.title));hdr.appendChild(el('div','phandle',S.cfg.brand.handle));phone.appendChild(hdr);
  phone.appendChild(el('div','pline'));
  var vid=document.createElement('video');vid.id='vid';vid.preload='metadata';vid.setAttribute('playsinline','');phone.appendChild(vid);
  phone.appendChild(el('div','pline'));
  var pcap=el('div','pcap','Your captions appear here');pcap.id='pcap';pcap.setAttribute('dir','auto');phone.appendChild(pcap);
  wrap.appendChild(phone);

  var ctrl=el('div','ctrl');
  var seek=document.createElement('input');seek.type='range';seek.min=0;seek.max=100;seek.step=0.1;seek.value=0;seek.id='seek';
  var time=el('span','muted','0:00.0');time.id='time';
  var sr=el('div','row');sr.appendChild(seek);sr.appendChild(time);ctrl.appendChild(sr);
  var jump=el('div','row');
  [['-5s',-5],['-1s',-1],['+1s',1],['+5s',5]].forEach(function(j){var b=el('button','small',j[0]);b.onclick=function(){vid.currentTime=Math.max(0,vid.currentTime+j[1])};jump.appendChild(b)});
  var pp=el('button','small','Play / pause');pp.onclick=function(){vid.paused?vid.play():vid.pause()};jump.appendChild(pp);ctrl.appendChild(jump);

  var st=input('number',ed.start,function(x){ed.start=Number(x);upd()});st.step=0.1;st.min=0;st.id='start';
  var en=input('number',ed.end,function(x){ed.end=Number(x);upd()});en.step=0.1;en.min=0;en.id='end';
  var len=el('span','muted','');len.id='len';
  var sel=el('div','row');
  var b1=el('button','','Set start here');b1.onclick=function(){ed.start=Math.round(vid.currentTime*10)/10;st.value=ed.start;upd()};
  var b2=el('button','','Set end here');b2.onclick=function(){ed.end=Math.round(vid.currentTime*10)/10;en.value=ed.end;upd()};
  var b3=el('button','','Play selection');b3.onclick=function(){vid.currentTime=ed.start;ed.playing=true;vid.play()};
  sel.appendChild(b1);sel.appendChild(b2);sel.appendChild(b3);ctrl.appendChild(sel);
  var nums=el('div','fields');nums.appendChild(labeled('Start (seconds)',st));nums.appendChild(labeled('End (seconds)',en));ctrl.appendChild(nums);ctrl.appendChild(len);

  var hk=input('text',ed.hook||o.hook,function(x){ed.hook=x});hk.setAttribute('dir','auto');hk.placeholder='Opening line (optional)';
  ctrl.appendChild(labeled('Opening line (hook)',hk));
  var caps=document.createElement('textarea');caps.id='caps';caps.rows=4;caps.setAttribute('dir','auto');caps.placeholder='Type the captions, one line each (Urdu or English). They are spread over the clip.';caps.value=ed.caps||'';
  caps.oninput=function(){ed.caps=caps.value;pcap.textContent=caps.value.split('\\n').filter(function(l){return l.trim()}).join(' / ')||'Your captions appear here'};
  ctrl.appendChild(labeled('Captions',caps));
  ctrl.appendChild(el('p','muted small','Typed captions are timed by length, so they are an estimate. Keep them short.'));
  var go=el('button','on big','Make clip');go.id='make';ctrl.appendChild(go);
  var msg=el('p','muted','');msg.id='msg';ctrl.appendChild(msg);
  wrap.appendChild(ctrl);v.appendChild(wrap);

  function upd(){var l=ed.end-ed.start;var ok=isFinite(l)&&ed.start>=0&&l>=3&&l<=180;len.textContent=isFinite(l)?'Length: '+l.toFixed(1)+' s'+(ok?'':' (needs 3 to 180 seconds)'):'';go.disabled=!ok}
  upd();
  go.onclick=function(){go.disabled=true;api('/api/manual',{recording:ed.rec.id,startSec:ed.start,endSec:ed.end,captions:ed.caps||'',hook:ed.hook||o.hook,layout:o.layout,autoCaptions:o.auto&&!(ed.caps||'').trim()}).then(function(){msg.textContent='Added. It will show up under Clips when it is done.';return tick()}).catch(showError).then(upd)};
  vid.addEventListener('loadedmetadata',function(){seek.max=vid.duration});
  vid.addEventListener('timeupdate',function(){seek.value=vid.currentTime;time.textContent=fmt(vid.currentTime);if(ed.playing&&vid.currentTime>=ed.end){vid.pause();ed.playing=false}});
  seek.oninput=function(){vid.currentTime=Number(seek.value)};
  attachPreview();
}

function attachPreview(){
  if(S.tab!=='editor'||!S.ed)return;
  var vid=document.getElementById('vid');if(!vid)return;
  var rec=S.recs.filter(function(r){return r.id===S.ed.rec.id})[0]||S.ed.rec;
  var msg=document.getElementById('msg');
  if(rec.previewId){if(!vid.getAttribute('src'))vid.src='/media?p='+encodeURIComponent(rec.previewId);if(msg&&msg.textContent==='Preparing a playable copy of the recording...')msg.textContent=''}
  else if(msg&&!msg.textContent)msg.textContent='Preparing a playable copy of the recording...';
}

function renderJobs(){
  var box=document.getElementById('jobs');box.textContent='';
  var busy=S.jobs.filter(function(j){return j.status==='queued'||j.status==='running'});
  document.getElementById('busy').textContent=busy.length?'Working: '+busy[0].title+(busy.length>1?' (+'+(busy.length-1)+' waiting)':''):'';
  if(!S.jobs.length)return;
  box.appendChild(el('h2','','Jobs'));
  S.jobs.slice(0,8).forEach(function(j){
    var d=el('div','job '+j.status);
    d.appendChild(el('div','',j.title+' — '+(j.status==='failed'?'failed':j.status==='done'?'done':j.status)));
    d.appendChild(el('div','muted',j.message));
    if(j.status==='running'&&j.progress!==undefined){var p=el('div','prog');var i=el('div','progin');i.style.width=j.progress+'%';p.appendChild(i);d.appendChild(p)}
    if(j.error)d.appendChild(el('div','bad',j.error));
    if(j.details&&j.details.length){var u=el('ul','');j.details.forEach(function(x){u.appendChild(el('li','',x))});d.appendChild(u)}
    box.appendChild(d);
  });
}

function tick(){
  return api('/api/jobs').then(function(d){
    var finished=false;
    d.jobs.forEach(function(j){var was=S.seen[j.id];var end=j.status==='done'||j.status==='failed';if(end&&was!==j.status)finished=true;S.seen[j.id]=j.status});
    S.jobs=d.jobs;
    if(finished)return Promise.all([loadClips(),loadRecs()]).then(function(){if(S.tab==='editor'){renderJobs();attachPreview()}else render()});
    renderJobs();
  }).catch(function(){});
}

document.querySelectorAll('[data-tab]').forEach(function(b){b.onclick=function(){S.tab=b.getAttribute('data-tab');render()}});
api('/api/config').then(function(c){S.cfg=c}).catch(function(){}).then(function(){return Promise.all([loadClips(),loadRecs()])}).then(function(){return api('/api/jobs')}).then(function(d){d.jobs.forEach(function(j){S.seen[j.id]=j.status});S.jobs=d.jobs;render()}).catch(showError);
setInterval(tick,POLL);
`;

export const DASHBOARD_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>VicePulse</title><style>${STYLE}</style></head><body>
<header><h1>Vice<span>Pulse</span> · GTAURDUZONE</h1>
<button data-tab="clips" class="on">Clips</button><button data-tab="recs">Recordings</button>
<a class="btn" href="/mark">Mark moment</a><span id="busy" class="muted"></span></header>
<main id="view"></main><section id="jobs" class="panel"></section><div id="toast" class="toast"></div><script>${DASHBOARD_SCRIPT}</script></body></html>`;

export const MARK_SCRIPT = `
var H={'X-VicePulse':'1','Content-Type':'application/json'};
var btn=document.getElementById('mark'),info=document.getElementById('info'),undo=document.getElementById('undo');
function show(d){info.textContent=d.count+' marked this session file'+(d.last?' · last at '+new Date(d.last).toLocaleTimeString():'')}
function send(url){return fetch(url,{method:'POST',headers:H,body:'{}'}).then(function(r){return r.json()}).then(show)}
btn.onclick=function(){if(navigator.vibrate)navigator.vibrate(60);btn.classList.add('hit');setTimeout(function(){btn.classList.remove('hit')},180);send('/api/mark')};
undo.onclick=function(){send('/api/mark/undo')};
fetch('/api/markers').then(function(r){return r.json()}).then(show);
`;

export const MARK_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,user-scalable=no"><title>Mark moment</title><style>${STYLE}
body{display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:100vh;gap:18px;padding:20px}
#mark{width:min(78vw,320px);height:min(78vw,320px);border-radius:50%;background:var(--accent);border:0;color:#fff;font-size:34px;font-weight:700;transition:transform .12s}
#mark.hit{transform:scale(.93);background:#ff7fbf}
</style></head><body><h1>Vice<span>Pulse</span></h1><button id="mark">MARK</button><div id="info" class="muted"></div><button id="undo">Undo last</button><a class="btn" href="/">Clips</a>
<script>${MARK_SCRIPT}</script></body></html>`;
