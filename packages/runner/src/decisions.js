import { getGameState, RULES, STAGES, ROUTES, reachable, distance, lineOfSight, isExit } from '@counterplay/game';

/** Generate legal candidates using only the acting side’s observation. */
export function actionOptions(game,id) {
  const unit=game.units.find(u=>u.id===id),actor=unit.side==='humans'?id:'infected';
  const observation=getGameState(game,actor,actor==='infected'?unit.city:undefined);
  // Candidate generation uses the observation, not secret occupancy or target data.
  const unseen=Array.from({length:100},(_,i)=>`${i%10},${Math.floor(i/10)}`).filter(k=>!observation.visible.includes(k));
  const visibleCity={...observation.city,walls:[...observation.city.walls,...unseen]};
  const visibleGame={cities:{[unit.city]:visibleCity},units:observation.units};
  const own=observation.units.find(u=>u.id===id);
  const options=[{unitId:id,action:{type:'wait'}}];
  for(const p of reachable(visibleGame,own)) if(observation.visible.includes(`${p.x},${p.y}`))options.push({unitId:id,action:{type:'move',x:p.x,y:p.y}});
  if(!own.acted) {
    if(own.side==='humans') {
      if(isExit(game,own))options.push({unitId:id,action:{type:'extract'}});
      if(own.medkits>0&&own.hp<own.maxHP)options.push({unitId:id,action:{type:'heal'}});
      if(observation.city.supplies.some(s=>s.x===own.x&&s.y===own.y))options.push({unitId:id,action:{type:'loot'}});
    }
    if(own.kind!=='sentry')for(const target of observation.units.filter(u=>u.side!==own.side)) {
      if(!lineOfSight(observation.city,own,target))continue;
      if(distance(own,target)<=1)options.push({unitId:id,action:{type:'attack',target:target.id,weapon:'melee'}});
      if(own.ammo>0&&distance(own,target)<=RULES.shotRange)options.push({unitId:id,action:{type:'attack',target:target.id,weapon:'ranged'}});
    }
  }
  return {observation,options};
}

/** Select the next allocation, combat decision, or city transition in global order. */
export function nextDecision(game) {
  if(game.phase==='allocation') {
    const cities=Object.keys(game.cities),options=[];
    if(cities.length===1)options.push({allocations:{[cities[0]]:3}});
    else for(let n=0;n<=3;n++)options.push({allocations:{[cities[0]]:n,[cities[1]]:3-n}});
    return {actor:'infected',task:'allocate',observation:cities.map(n=>getGameState(game,'infected',n)),options};
  }
  if(game.phase!=='playing')return null;
  const city=Object.values(game.cities).filter(c=>c.status==='active').sort((a,b)=>a.turn-b.turn||Number(a.phase==='infected')-Number(b.phase==='infected'))[0];
  if(!city)return null;
  const unit=game.units.find(u=>u.city===city.name&&u.side===city.phase&&u.status==='active'&&!(u.moved&&u.acted));
  if(!unit)return {advanceCity:city.name};
  return {actor:unit.side==='humans'?unit.id:'infected',task:'action',unitId:unit.id,...actionOptions(game,unit.id)};
}

 /** List travel offers in roster order. Destinations are applied together after all offers resolve. */
export function travelDecisions(game) {
  return game.units.filter(unit=>unit.side==='humans'&&unit.status==='extracted').map(unit=>({
    actor:unit.id, task:'travel', observation:{from:unit.city},
    options:STAGES[game.stage+1].map(city=>({city,delay:ROUTES[unit.city][city]})),
  }));
}

/** Deliver a committed message only to eligible survivors in the sender’s city. */
export function survivorMessage(game, actor, message, id) {
  if(!message||actor==='infected')return null;
  const sender=game.units.find(unit=>unit.id===actor);
  const status=game.phase==='travel'?'extracted':'active';
  if(!sender||sender.side!=='humans'||sender.hp<=0||sender.status!==status)return null;
  const recipients=game.units.filter(unit=>unit.city===sender.city&&unit.side==='humans'&&unit.hp>0&&unit.status===status).map(unit=>unit.id);
  return {id,actor,city:sender.city,turn:game.cities[sender.city].turn,text:message,recipients};
}
