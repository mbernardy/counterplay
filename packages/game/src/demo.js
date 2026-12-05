import { act, allocate, distance, endTurn, getGameState, exitTiles, isExit, reachable, STAGES, travel } from './game.js';

// A deliberately simple controller for smoke tests and watching the rules play out.
// This is not a learning agent. Targets come only from the acting side's observation.
export function demoStep(g, preferredCity) {
  if(g.phase==='finished')return;
  if(g.phase==='allocation') {
    const names=Object.keys(g.cities), values=Object.fromEntries(names.map((n,i)=>[n,i===0?2:1]));
    if(names.length===1)values[names[0]]=3;
    allocate(g,values);return;
  }
  if(g.phase==='travel') {
    const choices={};
    g.units.filter(u=>u.side==='humans'&&u.status==='extracted').forEach((u,i)=>{choices[u.id]=STAGES[g.stage+1][i%STAGES[g.stage+1].length];});
    travel(g,choices);return;
  }
  const city=g.cities[preferredCity]?.status==='active'?g.cities[preferredCity]:Object.values(g.cities).find(c=>c.status==='active');
  if(!city)return;
  const units=g.units.filter(u=>u.city===city.name&&u.side===city.phase&&u.status==='active');
  for(const u of units) {
    if(g.phase!=='playing'||city.status!=='active')break;
    let view=getGameState(g,u.side==='humans'?u.id:'infected',u.side==='infected'?city.name:undefined);
    const enemies=()=>view.units.filter(t=>t.side!==u.side).sort((a,b)=>distance(u,a)-distance(u,b));
    const attempt=action=>{try {act(g,u.id,action);return true;}catch{return false;}};
    if(!u.moved&&u.kind!=='sentry') {
      const target=u.side==='humans'?exitTiles(g).sort((a,b)=>distance(u,a)-distance(u,b))[0]:enemies()[0]||{x:u.x,y:1};
      const options=reachable(g,u).sort((a,b)=>distance(a,target)-distance(b,target)||b.y-a.y);
      if(options[0]&&distance(options[0],target)<distance(u,target))attempt({type:'move',x:options[0].x,y:options[0].y});
    }
    if(u.acted)continue;
    if(u.side==='humans'&&isExit(g,u)&&attempt({type:'extract'}))continue;
    if(u.side==='humans'&&u.hp<=5&&attempt({type:'heal'}))continue;
    view=getGameState(g,u.side==='humans'?u.id:'infected',u.side==='infected'?city.name:undefined);
    let attacked=false;
    for(const target of enemies()) {
      if(attempt({type:'attack',target:target.id,weapon:distance(u,target)<=1?'melee':'ranged'})){attacked=true;break;}
    }
    if(!attacked)attempt({type:'wait'});
  }
  if(g.phase==='playing'&&city.status==='active')endTurn(g,city.name);
}
