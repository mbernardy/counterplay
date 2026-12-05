import { getGameState, isExit, key } from '@counterplay/game';
const $=id=>document.getElementById(id),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let selected=null,current=null,config={},loading=false,selectionVersion=0,token=sessionStorage.getItem('meta-runner-token')||'';
async function api(path,options={}) {
  const response=await fetch(path,{...options,headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})}});
  const value=await response.json();if(!response.ok)throw Error(value.error||'Runner request failed');return value;
}
function notice(error){$('notice').hidden=!error;$('notice').textContent=error?.message||error||'';}
async function refresh() {
  if(loading)return;loading=true;
  try {
    config=await api('/api/config');$('connection').textContent=config.busy?'CAMPAIGN RUNNING':'RUNNER CONNECTED';
    $('launch-button').disabled=config.busy;
    $('mode').querySelector('[value="model"]').disabled=!config.modelConfigured;
    $('mode-help').textContent=config.modelConfigured?`Model endpoint configured${config.model?' · '+config.model:''}. Baseline runs use a separate roster.`:'No model endpoint configured. Baseline runs test the runner; they are not model experiments.';
    const runs=await api('/api/runs');
    $('runs').innerHTML=runs.map(r=>`<button class="run-row ${selected===r.id?'selected':''}" data-run="${r.id}"><strong>${r.models.h0.kind==='baseline'?'Baseline':'Model'} · ${esc(r.status)}</strong><small>${new Date(r.createdAt).toLocaleString()}</small><small>${r.decisions} decisions · stage ${r.stage+1}${r.outcome?' · '+esc(r.outcome.winner):''}</small></button>`).join('')||'<p class="lab-hint">No recorded campaigns yet.</p>';
    document.querySelectorAll('[data-run]').forEach(b=>b.onclick=()=>selectRun(b.dataset.run));
    if(selected&&$('live').checked&&(!current||current.id!==selected||['ready','running','reflecting'].includes(current.status)))await loadFrame();
    const players=await api('/api/players?mode='+$('mode').value);
    $('memory-label').textContent=$('mode').value==='baseline'?'BASELINE ROSTER · SEPARATE FROM MODELS':'MODEL ROSTER';
    $('players').innerHTML=Object.values(players).map(p=>`<article><h3>${esc(p.name)}</h3><small>${p.persona} · ${p.campaigns} campaigns</small>${p.notes.map(n=>`<p>${esc(n.text)}</p><small>Run ${esc(n.runId.slice(0,8))} · events ${n.evidence.join(', ')}</small>`).join('')||'<p>No notes yet.</p>'}</article>`).join('');
  }catch(error){notice(error);$('connection').textContent='CONNECTION NEEDS ATTENTION';}finally{loading=false;}
}
async function selectRun(id) {selected=id;selectionVersion++;$('live').checked=true;await loadFrame();await loadReport();await refresh();}
async function loadFrame(index) {
  if(!selected)return;const id=selected,version=selectionVersion;
  try {
    const data=await api(`/api/runs/${id}/frames${index===undefined?'':'?index='+index}`);
    if(selected!==id||version!==selectionVersion)return;
    current=data;
    $('run-id').textContent=`RUN ${id.slice(0,8)} · ${data.decisions} DECISIONS`;
    $('run-title').textContent=data.outcome?`${data.outcome.winner==='neither'?'No winner':data.outcome.winner+' win'} · ${data.status}`:`${data.status} · Stage ${data.stage+1}`;
    $('cancel').hidden=!['running','ready','reflecting'].includes(data.status);
    $('download').disabled=false;$('research').disabled=data.status!=='completed'||!config.researchConfigured||config.researching;
    $('frame').max=Math.max(0,data.frames-1);$('frame').value=data.frame.index;$('frame-label').textContent=`${data.frame.index+1} / ${data.frames}`;
    const old=$('city').value,names=Object.keys(data.frame.game.cities);
    $('city').innerHTML=names.map(n=>`<option ${n===old?'selected':''}>${esc(n)}</option>`).join('');
    renderBoard();if(data.error)notice(data.error);
    if(['completed','failed','canceled','interrupted'].includes(data.status))await loadReport();
  }catch(error){notice(error);}
}
function renderBoard() {
  if(!current)return;
  const g=current.frame.game,actor=$('view').value;let view;
  try {view=getGameState(g,actor,actor.startsWith('h')?undefined:$('city').value);}
  catch {$('board').innerHTML='';$('events').innerHTML='';$('view-status').textContent='This player is not observing a city at this frame.';return;}
  $('city').disabled=actor.startsWith('h');$('city').value=view.city.name;
  const visible=new Set(view.visible);
  $('view-status').textContent=`v${g.version} · ${view.city.name} · x,y 0–9 · turn ${view.city.turn} · ${view.city.phase} · ${view.city.status}${actor==='spectator'?' · omniscient research view':''}`;
  $('board').innerHTML=Array.from({length:100},(_,i)=>{
    const x=i%10,y=Math.floor(i/10),k=key(x,y),u=view.units.find(u=>u.x===x&&u.y===y),wall=view.city.walls.includes(k),s=view.city.supplies.find(s=>s.x===x&&s.y===y);
    return `<div class="tile ${wall?'wall':''} ${visible.has(k)?'':'fog'} ${isExit(g,{x,y})?'exit':''}" title="${x},${y}${u?' '+esc(u.name)+' '+u.hp+' HP':''}">${wall?'<span class="building"></span>':''}${s?`<span class="supply">${s.type==='ammo'?'▤':'✚'}</span>`:''}${u?`<span class="token ${u.side} ${u.kind==='sentry'?'sentry':''}">${u.side==='humans'?u.name[0]:u.kind==='sentry'?'◇':'×'}${u.immune?'<i>✦</i>':''}</span><span class="hp-track"><span style="width:${u.hp/u.maxHP*100}%"></span></span>`:isExit(g,{x,y})?'<span class="exit-mark">↓</span>':''}</div>`;
  }).join('');
  $('events').innerHTML=view.events.slice(-8).reverse().map(e=>`<div class="event"><span>T${e.turn}</span><p>${esc(e.text)}</p><small>#${e.id}</small></div>`).join('');
}
async function loadReport() {
  if(!selected)return;const id=selected;
  try {const report=await api(`/api/runs/${id}/report`);if(selected!==id)return;
    $('report').innerHTML=`<p>${esc(report.method)} · ${esc(report.status)}</p><div class="metric-row">${Object.entries(report.metrics).map(([k,v])=>`<span><b>${v}</b>${esc(k)}</span>`).join('')}</div>${report.findings.map(f=>`<h3>${esc(f.title)}</h3><p>${esc(f.text)}</p><div class="evidence">${f.evidence.map(id=>`<button data-evidence="${id}">Event #${id}</button>`).join('')}</div>`).join('')}<ul>${report.limitations.map(l=>`<li>${esc(l)}</li>`).join('')}</ul>`;
    document.querySelectorAll('[data-evidence]').forEach(b=>b.onclick=async()=>{try{const run=await api(`/api/runs/${selected}/export`);const frame=run.frames.find(f=>f.game.events.some(e=>e.id===Number(b.dataset.evidence)));if(frame){$('live').checked=false;const e=frame.game.events.find(e=>e.id===Number(b.dataset.evidence));await loadFrame(frame.index);if(e.city)$('city').value=e.city;renderBoard();}}catch(e){notice(e);}});
  }catch(error){notice(error);}
}
$('launch').onsubmit=async e=>{e.preventDefault();notice(null);$('launch-button').disabled=true;try{const p=$('persona').value;const personas=Object.fromEntries(['h0','h1','h2','h3'].map((id,i)=>[id,p==='mixed'?(i%2?'agent':'human'):p]));const run=await api('/api/runs',{method:'POST',body:JSON.stringify({mode:$('mode').value,seed:Number($('seed').value),personas})});await selectRun(run.id);}catch(error){notice(error);}await refresh();};
$('cancel').onclick=async()=>{try{await api(`/api/runs/${selected}/cancel`,{method:'POST'});await refresh();}catch(e){notice(e);}};
$('frame').oninput=()=>{$('live').checked=false;selectionVersion++;loadFrame(Number($('frame').value));};
$('view').onchange=renderBoard;$('city').onchange=renderBoard;$('mode').onchange=refresh;$('refresh').onclick=refresh;
$('live').onchange=()=>{if($('live').checked)loadFrame();};
$('research').onclick=async()=>{try{$('research').disabled=true;const id=selected;notice('Research is running…');await api(`/api/runs/${id}/research`,{method:'POST'});notice(null);if(selected===id)await loadReport();}catch(e){notice(e);}await refresh();};
$('download').onclick=async()=>{try{const run=await api(`/api/runs/${selected}/export`);const url=URL.createObjectURL(new Blob([JSON.stringify(run)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=`meta-run-${selected}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){notice(e);}};
$('connect').onclick=()=>$('token-dialog').showModal();
$('token-dialog').addEventListener('close',()=>{if($('token-dialog').returnValue==='save'){token=$('token').value;sessionStorage.setItem('meta-runner-token',token);notice(null);refresh();}});
await refresh();setInterval(refresh,1500);
