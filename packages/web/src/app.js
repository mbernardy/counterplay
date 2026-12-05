import { act, allocate, createGame, endTurn, exportRun, getGameState, exitTiles, isExit, key, NAMES, reachable, ROUTES, RULES, STAGES, travel } from '@counterplay/game';
import { demoStep } from '@counterplay/game/demo';

let game=createGame(Math.floor(Math.random()*10000)), cityName='Miami', perspective='spectator', selected='h0', mode='move', playing=false, timer, notice='';
const app=document.querySelector('#app');
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const button=(label,attrs='',disabled=false)=>`<button ${attrs} ${disabled?'disabled':''}>${label}</button>`;

function viewState() {
  if(!game.cities[cityName])cityName=Object.keys(game.cities)[0];
  try {return getGameState(game,perspective,perspective.startsWith('h')?undefined:cityName);}
  catch {return null;}
}
function render() {
  const view=viewState();
  if(view)cityName=view.city.name;
  const city=game.cities[cityName], visible=new Set(view?.visible||[]), units=view?.units||[];
  let unit=units.find(u=>u.id===selected);
  if(!unit) {unit=units.find(u=>u.side===city.phase);selected=unit?.id;}
  const canAct=game.phase==='playing'&&city.status==='active'&&unit?.side===city.phase&&(perspective==='spectator'||perspective==='infected'&&unit.side==='infected'||perspective.startsWith('h')&&unit.id===perspective);
  const moves=canAct&&mode==='move'?new Set(reachable(game,game.units.find(u=>u.id===selected)).map(p=>key(p.x,p.y))):new Set();
  const humans=game.units.filter(u=>u.side==='humans');
  app.innerHTML=`
  <header><a class="brand" href="/">Counterplay <small>CAMPAIGN LAB</small></a><div class="header-right"><span class="live-dot"></span><span>LOCAL PLAYTEST</span><span class="version">v${game.version}</span>${button('New campaign','id="new"')}${button('Export run ↗','id="export"')}</div></header>
  <main>
    <section class="intro"><div><div class="eyebrow">THE LONG WAY WEST</div><h1>Get them home.</h1><p>One immune human. A continent of infected. Every route has a cost.</p></div><div class="campaign-status"><span class="eyebrow">CAMPAIGN ${game.seed}</span><strong>${game.outcome?game.outcome.winner==='humans'?'Humans win':game.outcome.winner==='infected'?'Infected win':'Campaign ended':game.phase==='travel'?'Choose your route':game.phase==='allocation'?'Deploy the infected':'In progress'}</strong><span>${game.outcome?.reason||'Campaign-local characters · shared objective'}</span></div></section>
    <section class="route-bar" aria-label="Campaign stages">${STAGES.map((names,i)=>`<div class="route-stage ${i===game.stage?'current':''} ${i<game.stage?'complete':''}"><span class="stage-number">${i<game.stage?'✓':`0${i+1}`}</span><div><span class="eyebrow">${['EAST COAST','THE INTERIOR','WEST COAST'][i]}</span><strong>${names.join(' / ')}</strong></div>${i<2?'<span class="route-arrow">→</span>':'<span class="hospital">✚</span>'}</div>`).join('')}</section>
    ${notice?`<div class="notice" role="status">${escape(notice)}</div>`:''}
    ${game.phase==='allocation'?allocationPanel():''}
    ${game.phase==='travel'?travelPanel():''}
    <div class="workspace">
      <section class="map-panel panel">
        <div class="panel-heading"><div><div class="eyebrow">CITY ${String(STAGES[game.stage].indexOf(cityName)+1).padStart(2,'0')}</div><h2>${cityName}</h2></div><div class="turn"><strong>${city.status==='active'?`TURN ${String(city.turn).padStart(2,'0')}`:city.status.toUpperCase()}</strong><span>${city.phase==='humans'?'Human':'Infected'} phase · limit ${RULES.turnLimit}</span></div></div>
        <div class="map-toolbar"><div class="city-tabs">${Object.keys(game.cities).map(n=>button(n,`data-city="${escape(n)}" class="${n===cityName?'active':''}"`,perspective.startsWith('h'))).join('')}</div><label>VIEW <select id="perspective" aria-label="View perspective"><option value="spectator" ${perspective==='spectator'?'selected':''}>Spectator · all information</option><option value="infected" ${perspective==='infected'?'selected':''}>Infected · shared vision</option>${humans.map(u=>`<option value="${u.id}" ${perspective===u.id?'selected':''}>${u.name} · ${u.status}</option>`).join('')}</select></label></div>
        <div class="board-wrap"><div class="axis">${Array.from({length:10},(_,x)=>`<span>${x}</span>`).join('')}</div><div class="board" role="group" aria-label="${cityName} tactical map">${Array.from({length:100},(_,i)=>{
          const x=i%10,y=Math.floor(i/10),k=key(x,y),seen=visible.has(k),wall=city.walls.includes(k),u=units.find(u=>u.x===x&&u.y===y),supply=view?.city.supplies.find(s=>s.x===x&&s.y===y);
          const title=`${x},${y}${wall?' wall':''}${!seen?' unseen':''}${u?` ${u.name}, ${u.hp} health`:''}${supply?` ${supply.type}`:''}${isExit(game,{x,y})?' exit':''}`;
          return `<button class="tile ${wall?'wall':''} ${!seen?'fog':''} ${isExit(game,{x,y})?'exit':''} ${y<2?'entry':''} ${moves.has(k)&&seen?'reachable':''} ${u?.id===selected?'selected':''}" data-x="${x}" data-y="${y}" aria-label="${title}" title="${title}">${wall?'<span class="building"></span>':''}${!wall&&supply?`<span class="supply">${supply.type==='ammo'?'▤':'✚'}</span>`:''}${u?`<span class="token ${u.side} ${u.kind==='sentry'?'sentry':''}">${u.side==='humans'?u.name[0]:u.kind==='sentry'?'◇':'×'}${u.immune?'<i>✦</i>':''}</span><span class="hp-track"><span style="width:${u.hp/u.maxHP*100}%"></span></span>`:''}${x===0?`<span class="row-label">${y}</span>`:''}${isExit(game,{x,y})&&!u&&!wall?'<span class="exit-mark">↓</span>':''}</button>`;
        }).join('')}</div><div class="map-foot"><span>↓ ${game.stage===2?'HOSPITAL SAFE ZONE':'EXTRACTION EDGE'}</span><span>x,y · ZERO-BASED 0–9</span></div></div>
        <div class="legend"><span><i class="legend-human"></i> Human</span><span><i class="legend-infected"></i> Infected</span><span>✦ Immune</span><span>✚ Medkit</span><span>▤ Ammo</span><span><i class="legend-fog"></i> Unseen</span></div>
      </section>
      <aside>
        <section class="panel controls"><div class="eyebrow">${canAct?'YOUR NEXT MOVE':'FIELD INSPECTOR'}</div><h2>${unit?escape(unit.name):'No active units'}</h2><p>${unit?`${unit.kind} · ${unit.side}${unit.immune?' · immune':''}`:view?'This city is quiet.':'This player no longer observes a city.'}</p>${unit?`<div class="stats"><div><strong>${unit.hp}<small>/${unit.maxHP}</small></strong><span>HEALTH</span></div><div><strong>${unit.ammo??'—'}</strong><span>AMMO</span></div><div><strong>${unit.medkits??'—'}</strong><span>MEDKITS</span></div></div><div class="action-grid">${button('↗ Move',`data-mode="move" class="${mode==='move'?'chosen':''}"`,!canAct||unit.moved||unit.kind==='sentry')}${button('⌖ Shoot',`data-mode="ranged" class="${mode==='ranged'?'chosen':''}"`,!canAct||unit.acted||!unit.ammo)}${button('⚔ Melee',`data-mode="melee" class="${mode==='melee'?'chosen':''}"`,!canAct||unit.acted||unit.kind==='sentry')}${button('✚ Heal','data-action="heal"',!canAct||unit.acted||!unit.medkits||unit.hp===unit.maxHP)}${button('▤ Collect','data-action="loot"',!canAct||unit.acted||!view?.city.supplies.some(s=>s.x===unit.x&&s.y===unit.y)||unit.side!=='humans')}${button('↓ Extract','data-action="extract"',!canAct||unit.acted||!isExit(game,unit)||unit.side!=='humans')}</div><p class="hint">${canAct?mode==='move'?'Select a highlighted tile. Move up to 3 spaces, then take an action.':'Select an enemy to attack. Walls block sight and shots.':'Select a unit to inspect. Spectator mode can control either side.'}</p>`:''}<div class="play-controls">${button('End side’s turn →','id="end" class="primary"',game.phase!=='playing'||city.status!=='active'||perspective!=='spectator'&&!(perspective==='infected'&&city.phase==='infected')&&!(perspective.startsWith('h')&&view&&city.phase==='humans'))}<div>${button('Step demo','id="step"',game.phase==='finished')}${button(playing?'Pause demo':'▶ Watch demo','id="play"',game.phase==='finished')}</div></div><p class="hint">Demo uses simple scripted moves, not AI agents.</p></section>
        <section class="panel roster"><div class="section-title"><h3>On the ground</h3><span>${units.filter(u=>u.side==='humans').length} HUMANS VISIBLE</span></div>${units.map(u=>`<button data-unit="${u.id}" class="roster-row ${selected===u.id?'selected':''}"><span class="mini-token ${u.side}">${u.side==='humans'?u.name[0]:u.kind==='sentry'?'◇':'×'}</span><span><strong>${u.name}${u.immune?' ✦':''}</strong><small>${u.moved?'Moved':'Move ready'} · ${u.acted?'Acted':'Action ready'}</small></span><b>${u.hp}<small> HP</small></b></button>`).join('')||'<p class="hint">No units in view.</p>'}</section>
      </aside>
    </div>
    <section class="panel journal"><div class="section-title"><div><div class="eyebrow">WHAT HAPPENED</div><h2>Field log</h2></div><span>${perspective==='spectator'?'SPECTATOR RECORD':'OBSERVED EVENTS ONLY'}</span></div><div class="events">${(view?.events||[]).slice(-12).reverse().map(e=>`<div class="event"><span>T${String(e.turn).padStart(2,'0')}</span><p>${escape(e.text)}</p><small>#${e.id}</small></div>`).join('')||'<p class="empty-log">No observed events yet. Deploy the infected and make your first move.</p>'}</div></section>
    <details class="rules"><summary>Playtest rules & limitations</summary><p>Escort the immune human to the bottom edge of each city, then to the San Francisco hospital at ${exitTiles({version:game.version,stage:2}).map(p=>`(${p.x},${p.y})`).join(" or ")}. Coordinates use zero-based x,y (0–9). Each unit moves once and acts once per turn. Shots deal 3 damage; melee deals 2. Humans have 10 health, runners 4, sentries 3. Routes delay arrival by turns. After 20 turns, remaining humans survive but leave the campaign. If the immune human abandons, neither side wins.</p><p>This local sandbox includes a deliberately omniscient spectator view. It is not an isolation boundary for external agents. Maps and balance are provisional. Character classes, item trading, corpse looting, persistent progression, model adapters and research reports are not implemented yet.</p></details>
    <footer>Counterplay / TACTICAL RESEARCH PROTOTYPE <span>Observe. Adapt. Try again.</span></footer>
  </main>`;
  bind();
}
function allocationPanel() {
  return `<section class="decision"><div><div class="eyebrow">INFECTED COMMAND</div><h3>Where will you commit?</h3><p>Split 3 extra runners between cities. Allocation locks for this stage.</p></div><form id="allocation">${Object.keys(game.cities).map((n,i)=>`<label>${n}<small>${getGameState(game,"infected",n).initialDeployment?.map(u=>u.name).join(", ")||"No initial arrivals"}</small><input type="number" min="0" max="3" step="1" name="${n}" value="${Object.keys(game.cities).length===1?3:i===0?2:1}"></label>`).join('')}${button('Lock deployment →','class="primary" type="submit"')}</form></section>`;
}
function travelPanel() {
  return `<section class="decision"><div><div class="eyebrow">BETWEEN CITIES</div><h3>Choose the next leg.</h3><p>Longer routes leave teammates waiting. Health and equipment carry over.</p></div><form id="travel">${game.units.filter(u=>u.side==='humans'&&u.status==='extracted').map(u=>`<label>${u.name}<select name="${u.id}">${STAGES[game.stage+1].map(n=>`<option value="${n}">${n} (+${ROUTES[u.city][n]} turns)</option>`).join('')}</select></label>`).join('')}${button('Travel west →','class="primary" type="submit"')}</form></section>`;
}
function perform(fn) {try {fn();notice='';}catch(e){notice=e.message;}if(game.phase==='finished')stop();render();}
function stop(){playing=false;clearInterval(timer);}
function bind() {
  document.querySelector('#new').onclick=()=>{stop();game=createGame(Math.floor(Math.random()*10000));cityName='Miami';perspective='spectator';selected='h0';notice='';render();};
  document.querySelector('#export').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(exportRun(game),null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=`meta-${game.seed}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
  document.querySelector('#perspective').onchange=e=>{perspective=e.target.value;selected=perspective.startsWith('h')?perspective:null;render();};
  document.querySelectorAll('[data-city]').forEach(el=>el.onclick=()=>{cityName=el.dataset.city;selected=null;render();});
  document.querySelectorAll('[data-unit]').forEach(el=>el.onclick=()=>{selected=el.dataset.unit;render();});
  document.querySelectorAll('[data-mode]').forEach(el=>el.onclick=()=>{mode=el.dataset.mode;render();});
  document.querySelectorAll('[data-action]').forEach(el=>el.onclick=()=>perform(()=>act(game,selected,{type:el.dataset.action})));
  document.querySelectorAll('[data-x]').forEach(el=>el.onclick=()=>{
    const x=Number(el.dataset.x),y=Number(el.dataset.y),view=viewState(),target=view?.units.find(u=>u.x===x&&u.y===y),current=view?.units.find(u=>u.id===selected);
    if(target&&(mode==='move'||target.side===current?.side)){selected=target.id;render();return;}
    if(!current)return;
    const allowed=perspective==='spectator'||perspective==='infected'&&current.side==='infected'||perspective===current.id;
    if(!allowed)return;
    perform(()=>act(game,selected,mode==='move'?{type:'move',x,y}:{type:'attack',target:target?.id,weapon:mode}));
  });
  document.querySelector('#end').onclick=()=>perform(()=>endTurn(game,cityName));
  document.querySelector('#step').onclick=()=>perform(()=>demoStep(game,cityName));
  document.querySelector('#play').onclick=()=>{if(playing){stop();render();}else{playing=true;timer=setInterval(()=>perform(()=>demoStep(game,cityName)),700);render();}};
  document.querySelector('#allocation')?.addEventListener('submit',e=>{e.preventDefault();perform(()=>allocate(game,Object.fromEntries([...new FormData(e.target)].map(([k,v])=>[k,Number(v)]))));});
  document.querySelector('#travel')?.addEventListener('submit',e=>{e.preventDefault();perform(()=>travel(game,Object.fromEntries(new FormData(e.target))));});
}
render();
