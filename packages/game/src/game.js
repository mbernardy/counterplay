export const VERSION = '0.0.3';
export const RULES = { size: 10, turnLimit: 20, reinforcementBudget: 3, humanHP: 10, runnerHP: 4, sentryHP: 3, move: 3, vision: 5, shotRange: 5, shotDamage: 3, meleeDamage: 2 };
export const STAGES = [['Miami', 'Atlanta'], ['Houston', 'Denver'], ['San Francisco']];
export const ROUTES = { Miami: { Houston: 0, Denver: 3 }, Atlanta: { Houston: 2, Denver: 0 }, Houston: { 'San Francisco': 2 }, Denver: { 'San Francisco': 0 } };
export const NAMES = ['Mara', 'Ellis', 'June', 'Theo'];
export const key = (x, y) => `${x},${y}`;
export const distance = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const active = u => u.status === 'active' && u.hp > 0;
const inside = (x, y) => Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < 10 && y < 10;

/** Public objectives depend on the recorded rules version, never unit visibility. */
export function exitTiles({version,stage}) {
  const legacy=version===undefined||['0.0.1','0.0.2'].includes(version);
  return (stage===2&&!legacy?[4,5]:Array.from({length:RULES.size},(_,x)=>x)).map(x=>({x,y:RULES.size-1}));
}

/** Shared extraction predicate for engine, controllers and versioned replay maps. */
export function isExit(state,position) {
  return exitTiles(state).some(p=>p.x===position.x&&p.y===position.y);
}

export function makeCity(name, stage) {
  const variant = STAGES.flat().indexOf(name) % 2;
  const walls = variant ? [[3,2],[3,3],[3,4],[6,5],[6,6],[6,7],[1,6],[8,3]] : [[3,2],[4,2],[5,2],[2,5],[3,5],[7,5],[7,6],[5,7]];
  return { name, stage, turn: 1, phase: 'humans', status: 'active', allocated: 0, walls: walls.map(([x,y]) => key(x,y)), supplies: [{x:2,y:4,type:'medkit'}, {x:7,y:4,type:'ammo'}] };
}

export function createGame(seed = 1) {
  const immuneIndex = ((seed % 4) + 4) % 4;
  const g = { version: VERSION, seed, stage: 0, phase: 'allocation', outcome: null, cities: {}, units: [], events: [], serial: 0, players: NAMES.map((name,i) => ({ id:`h${i}`, name, persona:'human', scratchpad:'' })) };
  for (const name of STAGES[0]) g.cities[name] = makeCity(name, 0);
  NAMES.forEach((name,i) => g.units.push({ id:`h${i}`, name, side:'humans', kind:'survivor', immune:i===immuneIndex, city:STAGES[0][i%2], x:1+Math.floor(i/2)*2,y:0,hp:10,maxHP:10,ammo:4,medkits:1,status:'active',arrival:0,moved:false,acted:false }));
  addBaseline(g);
  record(g, null, 'Campaign started. Escort the immune human to San Francisco.', ['spectator']);
  return g;
}

function addBaseline(g) {
  for (const city of Object.values(g.cities)) {
    addInfected(g,city.name,'runner',4,6);
    addInfected(g,city.name,'sentry',7,7);
  }
}
function addInfected(g, city, kind, x, y) {
  const id = `i${++g.serial}`;
  const hp = kind === 'runner' ? RULES.runnerHP : RULES.sentryHP;
  g.units.push({id,name:kind === 'runner' ? `Runner ${g.serial}` : `Sentry ${g.serial}`,side:'infected',kind,city,x,y,hp,maxHP:hp,status:'active',moved:false,acted:false});
}

// Conservative supercover sight: a wall on either side of a diagonal corner blocks it.
export function lineOfSight(city, from, to) {
  let x = from.x, y = from.y;
  const dx = to.x-x, dy = to.y-y, nx=Math.abs(dx), ny=Math.abs(dy), sx=Math.sign(dx), sy=Math.sign(dy);
  let ix=0, iy=0;
  const blocked=(a,b)=>city.walls.includes(key(a,b));
  while(ix<nx || iy<ny) {
    const tx=(1+2*ix)*ny, ty=(1+2*iy)*nx;
    if(tx===ty) { if(blocked(x+sx,y)||blocked(x,y+sy)) return false; x+=sx;y+=sy;ix++;iy++; }
    else if(tx<ty) {x+=sx;ix++;} else {y+=sy;iy++;}
    if(blocked(x,y)) return false;
  }
  return true;
}

export function visibleTiles(g, cityName, side) {
  const city=g.cities[cityName];
  if(!city) throw Error('Unknown city');
  const seen=new Set();
  for(const u of g.units.filter(u=>u.city===cityName && u.side===side && active(u))) {
    for(let y=0;y<10;y++) for(let x=0;x<10;x++) if(distance(u,{x,y})<=RULES.vision && lineOfSight(city,u,{x,y})) seen.add(key(x,y));
    seen.add(key(u.x,u.y));
  }
  return seen;
}

// Human callers are bound to their identity; only infected callers may name a city.
export function getGameState(g, actor, cityName) {
  let city, side;
  if(actor === 'infected' || actor === 'spectator') { city=g.cities[cityName]; side=actor; }
  else {
    const player=g.units.find(u=>u.id===actor && u.side==='humans');
    if(!player) throw Error('Unknown player');
    if(cityName !== undefined) throw Error('Humans cannot request a city');
    if(!active(player)) throw Error('This player is not observing a city');
    city=g.cities[player.city];side='humans';
  }
  if(!city) throw Error('Unknown city');
  const seen=side==='spectator' ? new Set(Array.from({length:100},(_,i)=>key(i%10,Math.floor(i/10)))) : visibleTiles(g,city.name,side);
  const units=g.units.filter(u=>u.city===city.name && active(u) && (side==='spectator'||u.side===side||seen.has(key(u.x,u.y)))).map(u=> {
    const copy={...u};
    if(side==='infected') { delete copy.immune; if(u.side==='humans') {delete copy.ammo;delete copy.medkits;delete copy.arrival;} }
    return copy;
  });
  const cityView={...city,walls:[...city.walls],supplies:city.supplies.filter(s=>seen.has(key(s.x,s.y))).map(s=>({...s}))};
  if(side==='humans')delete cityView.allocated;
  // Deployment is a one-time briefing, not ongoing omniscient sight.
  const initialDeployment=(side==='infected'&&g.phase==='allocation')?g.units.filter(u=>u.city===city.name&&u.side==='humans'&&active(u)).map(u=>({id:u.id,name:u.name,x:u.x,y:u.y})):undefined;
  const immune=g.units.find(u=>u.immune);
  return { version:g.version,stage:g.stage,phase:g.phase,city:cityView,exits:exitTiles(g),initialDeployment,...(side==='humans'?{immunePlayer:{id:immune.id,name:immune.name}}:{}),units,visible:[...seen],events:g.events.filter(e=>e.city===city.name && (side==='spectator'||e.audience.includes(actor)||e.audience.includes(side))).map(e=>({...e,text:e.views?.[actor]||e.text,audience:undefined,views:undefined})) };
}

function record(g,city,text,audience=['spectator'],views={}) {
  g.events.push({id:g.events.length+1,stage:g.stage,city,turn:city?g.cities[city].turn:0,text,audience,views});
}
function observerViews(g,city) {
  const humans=visibleTiles(g,city,'humans');
  return new Map([['infected',visibleTiles(g,city,'infected')],...g.units.filter(u=>u.city===city&&u.side==='humans'&&active(u)).map(u=>[u.id,humans])]);
}
function witnesses(g,city,positions) {
  const audience=['spectator'];
  for(const side of ['humans','infected']) {
    const seen=visibleTiles(g,city,side);
    if(positions.some(p=>seen.has(key(p.x,p.y)))) {
      if(side==='infected') audience.push(side);
      else audience.push(...g.units.filter(u=>u.city===city&&u.side==='humans'&&active(u)).map(u=>u.id));
    }
  }
  return audience;
}

export function allocate(g, allocations) {
  if(g.phase!=='allocation') throw Error('Allocation is locked');
  const names=Object.keys(g.cities);
  if(Object.keys(allocations).some(n=>!names.includes(n))) throw Error('Unknown allocation city');
  if(names.some(n=>!Number.isInteger(allocations[n])||allocations[n]<0) || names.reduce((sum,n)=>sum+allocations[n],0)!==RULES.reinforcementBudget) throw Error('Allocate exactly 3 reinforcements');
  for(const name of names) {
    const city=g.cities[name]; city.allocated=allocations[name];
    const positions=[[2,7],[6,8],[8,6]];
    positions.slice(0,allocations[name]).forEach(([x,y])=>addInfected(g,name,'runner',x,y));
    record(g,name,`${allocations[name]} reinforcements deployed.`,['spectator','infected']);
  }
  g.phase='playing';
}

export function reachable(g,u) {
  if(!active(u)||u.moved||u.kind==='sentry') return [];
  const city=g.cities[u.city], occupied=new Set(g.units.filter(v=>v.city===u.city&&active(v)&&v.id!==u.id).map(v=>key(v.x,v.y)));
  const seen=new Set([key(u.x,u.y)]), queue=[{x:u.x,y:u.y,steps:0}], out=[];
  while(queue.length) {
    const p=queue.shift(); if(p.steps===RULES.move) continue;
    for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const x=p.x+dx,y=p.y+dy,k=key(x,y);
      if(!inside(x,y)||seen.has(k)||city.walls.includes(k)||occupied.has(k)) continue;
      seen.add(k);const next={x,y,steps:p.steps+1};out.push(next);queue.push(next);
    }
  }
  return out;
}

function validateUnit(g,id) {
  if(g.phase!=='playing') throw Error('The campaign is not taking actions');
  const u=g.units.find(u=>u.id===id);
  if(!u||!active(u)) throw Error('Unit is not active');
  const c=g.cities[u.city];
  if(c.status!=='active'||c.phase!==u.side) throw Error('It is not this unit’s turn');
  return u;
}

export function act(g,id,action) {
  const u=validateUnit(g,id), c=g.cities[u.city];
  if(action.type==='wait') {u.moved=true;u.acted=true;return;}
  if(action.type==='move') {
    if(!reachable(g,u).some(p=>p.x===action.x&&p.y===action.y)) throw Error('That tile is not reachable');
    const before=observerViews(g,u.city),origin=key(u.x,u.y);
    u.x=action.x;u.y=action.y;u.moved=true;
    const after=observerViews(g,u.city),audience=['spectator'],views={};
    for(const [id,seen] of before) {
      const seesDestination=after.get(id)?.has(key(u.x,u.y));
      if(seen.has(origin)||seesDestination) {
        audience.push(id);
        if(!seesDestination)views[id]=`${u.name} moved out of sight.`;
      }
    }
    record(g,u.city,`${u.name} moved to ${u.x},${u.y}.`,audience,views);
    return;
  }
  if(u.acted) throw Error('This unit has already acted');
  if(action.type==='attack') {
    if(!['ranged','melee'].includes(action.weapon))throw Error('Unknown weapon');
    const target=g.units.find(t=>t.id===action.target);
    const range=action.weapon==='ranged'?RULES.shotRange:1;
    if(u.kind==='sentry') throw Error('Sentries cannot attack');
    if(action.weapon==='ranged' && (u.side!=='humans'||u.ammo<1)) throw Error('No ammunition');
    if(!target||!active(target)||target.city!==u.city||target.side===u.side||distance(u,target)>range||!lineOfSight(c,u,target)||!visibleTiles(g,u.city,u.side).has(key(target.x,target.y))) throw Error('No valid target');
    const audience=witnesses(g,u.city,[u,target]),observations=observerViews(g,u.city),views={};
    const damage=action.weapon==='ranged'?RULES.shotDamage:RULES.meleeDamage;
    if(action.weapon==='ranged') u.ammo--;
    target.hp=Math.max(0,target.hp-damage);u.acted=true;
    for(const [id,seen] of observations) {
      if(!seen.has(key(u.x,u.y)))views[id]=`${target.name} took ${damage} damage from an unseen attacker.`;
      else if(!seen.has(key(target.x,target.y)))views[id]=`${u.name} attacked out of sight.`;
    }
    record(g,u.city,`${u.name} hit ${target.name} for ${damage}.`,audience,views);
    if(target.hp===0) {
      const deathAudience=['spectator',...[...observations].filter(([,seen])=>seen.has(key(target.x,target.y))).map(([id])=>id)];
      target.status='dead';record(g,u.city,`${target.name} died.`,deathAudience);
      if(target.immune) finish(g,'infected','The immune human was killed.');
    }
  } else if(action.type==='heal') {
    if(u.side!=='humans'||u.medkits<1||u.hp===u.maxHP) throw Error('Cannot heal');
    u.medkits--;u.hp=Math.min(u.maxHP,u.hp+5);u.acted=true;
    record(g,u.city,`${u.name} used a medkit.`,witnesses(g,u.city,[u]));
  } else if(action.type==='loot') {
    const index=c.supplies.findIndex(s=>s.x===u.x&&s.y===u.y);
    if(u.side!=='humans'||index<0) throw Error('No supplies here');
    const supply=c.supplies.splice(index,1)[0];
    if(supply.type==='ammo')u.ammo+=3;else u.medkits++;
    u.acted=true;record(g,u.city,`${u.name} collected ${supply.type}.`,witnesses(g,u.city,[u]));
  } else if(action.type==='extract') {
    if(u.side!=='humans'||!isExit(g,u)) throw Error('Reach the southern exit first');
    const audience=witnesses(g,u.city,[u]);
    u.status='extracted';u.acted=true;
    record(g,u.city,`${u.name} reached ${g.stage===2?'the hospital':'the exit'}.`,audience);
    if(g.stage===2&&u.immune)finish(g,'humans','The immune human reached the hospital.');
  } else throw Error('Unknown action');
  resolveCities(g);
}

function finish(g,winner,reason) {g.phase='finished';g.outcome={winner,reason};record(g,null,reason);}
function resolveCities(g) {
  if(g.phase!=='playing')return;
  for(const city of Object.values(g.cities)) {
    if(!g.units.some(u=>u.side==='humans'&&u.city===city.name&&['active','traveling'].includes(u.status))) city.status='cleared';
  }
  if(Object.values(g.cities).every(c=>c.status!=='active')) {
    const immune=g.units.find(u=>u.immune);
    if(immune.status==='abandoned') finish(g,'neither','The immune human survived, but abandoned the campaign.');
    else if(g.stage===2) finish(g,'neither','No immune human reached the hospital.');
    else if(g.units.some(u=>u.side==='humans'&&u.status==='extracted'))g.phase='travel';
    else finish(g,'neither','No humans remain in the campaign.');
  }
}

export function endTurn(g,cityName) {
  const c=g.cities[cityName];
  if(g.phase!=='playing'||!c||c.status!=='active')throw Error('City is not taking turns');
  if(c.phase==='humans') c.phase='infected';
  else {
    c.turn++;c.phase='humans';
    if(c.turn>RULES.turnLimit) {
      for(const u of g.units.filter(u=>u.city===cityName&&u.side==='humans'&&['active','traveling'].includes(u.status))) {
        const audience=u.status==='active'?witnesses(g,cityName,[u]):['spectator',u.id];
        record(g,cityName,`${u.name} survived, but abandoned the campaign.`,audience);u.status='abandoned';
      }
      c.status='abandoned';
    } else {
      for(const u of g.units.filter(u=>u.city===cityName&&u.status==='traveling'&&u.arrival<c.turn)) {
        const spawn=findSpawn(g,cityName);
        if(spawn) {Object.assign(u,spawn,{status:'active'});record(g,cityName,`${u.name} arrived.`,witnesses(g,cityName,[u]));}
      }
    }
  }
  for(const u of g.units.filter(u=>u.city===cityName&&u.side===c.phase)) {u.moved=false;u.acted=false;}
  resolveCities(g);
}
function findSpawn(g,city) {
  for(let y=0;y<3;y++)for(let x=0;x<10;x++)if(!g.cities[city].walls.includes(key(x,y))&&!g.units.some(u=>u.city===city&&active(u)&&u.x===x&&u.y===y))return{x,y};
  return null;
}

export function travel(g,choices) {
  if(g.phase!=='travel')throw Error('Not ready to travel');
  const survivors=g.units.filter(u=>u.side==='humans'&&u.status==='extracted');
  for(const u of survivors)if(!STAGES[g.stage+1].includes(choices[u.id]))throw Error('Choose a destination for each survivor');
  g.stage++;g.cities=Object.fromEntries(STAGES[g.stage].map(n=>[n,makeCity(n,g.stage)]));
  g.units=g.units.filter(u=>u.side==='humans');
  for(const u of survivors) {
    const destination=choices[u.id],delay=ROUTES[u.city][destination];
    Object.assign(u,{city:destination,arrival:delay,status:'traveling',moved:false,acted:false});
    if(delay===0){const spawn=findSpawn(g,destination);Object.assign(u,spawn,{status:'active'});}
  }
  addBaseline(g);g.phase='allocation';
}

export function exportRun(g) { return structuredClone({version:g.version,seed:g.seed,rules:RULES,controller:'manual / scripted-demo (no model)',outcome:g.outcome,events:g.events,players:g.players}); }
