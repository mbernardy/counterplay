import { distance, exitTiles } from '@counterplay/game';

/** Choose using the same scoped observation and option list supplied to the runner’s baseline adapter. */
export function baselineDecision(request) {
  if(request.task==='reflect') {
    const last=request.observedEvents.slice(-1)[0];
    return {notes:last?[{text:last.text,evidence:[last.id]}]:[]};
  }
  const options=request.options;
  if(request.task!=='action')return {choice:0,message:''};
  const current=request.observation.units.find(u=>u.id===request.unitId);
  const enemies=request.observation.units.filter(u=>u.side!==current.side);
  const target=current.side==='humans'?exitTiles(request.observation).sort((a,b)=>distance(current,a)-distance(current,b))[0]:enemies.sort((a,b)=>distance(current,a)-distance(current,b))[0]||{x:current.x,y:0};
  const score=o=> {
    const a=o.action;
    if(a.type==='extract')return 1000;
    if(a.type==='heal')return current.hp<=5?500:-10;
    if(a.type==='attack')return 300;
    if(a.type==='loot')return 100;
    if(a.type==='move')return (distance(current,target)-distance(a,target))*10;
    return 0;
  };
  const ranked=options.map((option,choice)=>({choice,score:score(option)})).sort((a,b)=>b.score-a.score);
  return {choice:ranked[0].choice,message:''};
}
