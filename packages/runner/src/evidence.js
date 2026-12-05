import { isDeepStrictEqual } from 'node:util';

const names=new Set(['getGameState','getOptions','makeMove','getScratchpad','updateScratchpad']);
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);

/** Validate evidence before retaining it or allowing the runner to mutate a game. */
export function validateToolCalls(response,input,required=false) {
  const calls=response?.toolCalls;
  if(calls===undefined&&!required)return undefined;
  if(!Array.isArray(calls)||calls.length>64||Buffer.byteLength(JSON.stringify(calls),'utf8')>32768)throw Error('Invalid or oversized tool evidence');
  let state=false,options=false,scratchpad=false,submitted=false;
  for(const call of calls) {
    if(!object(call)||!names.has(call.name)||call.decisionId!==input.decisionId||!object(call.arguments)||!object(call.result)||typeof call.result.ok!=='boolean'||(call.result.error!==undefined&&typeof call.result.error!=='string'))throw Error('Invalid or stale tool evidence');
    if(!call.result.ok)continue;
    if(call.name==='getGameState')state=true;
    if(call.name==='getOptions')options=true;
    if(call.name==='getScratchpad')scratchpad=true;
    if(call.name==='makeMove') {
      if(input.task==='reflect'||!state||!options||call.arguments.choice!==response.choice||(call.arguments.message===undefined?'':call.arguments.message)!==response.message)throw Error('Move evidence must match output after state and options');
      submitted=true;
    }
    if(call.name==='updateScratchpad') {
      if(input.task!=='reflect'||!scratchpad||!isDeepStrictEqual(call.arguments.notes,response.notes))throw Error('Reflection evidence must match notes after scratchpad');
      submitted=true;
    }
  }
  if(required&&!submitted)throw Error('Required successful tool submission missing');
  // Persist only the defined envelope. Results need not echo observations or arbitrary
  // player-supplied data: success and a generic failure marker suffice as safe evidence.
  return calls.map(call=>({name:call.name,decisionId:call.decisionId,
    arguments:!call.result.ok?{}:call.name==='makeMove'?{choice:call.arguments.choice,message:call.arguments.message??''}:
      call.name==='updateScratchpad'?{notes:response.notes.map(({text,evidence})=>({text,evidence}))}: {},
    result:call.result.ok?{ok:true}:{ok:false,error:'Tool call failed'}}));
}
