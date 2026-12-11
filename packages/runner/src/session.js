import { randomUUID } from 'node:crypto';
import { runSummary } from './store.js';
import { act, allocate, createGame, endTurn, getGameState, RULES, STAGES, exitTiles } from '@counterplay/game';

import { PLAYER_IDS } from './players.js';
import { validateToolCalls } from './evidence.js';
import { nextDecision, travelDecisions, survivorMessage } from './decisions.js';
export { actionOptions, nextDecision } from './decisions.js';
export { PLAYER_IDS } from './players.js';
const LIMITS={human:1500,agent:6000};
const safeClone=value=>structuredClone(value);

export async function loadPlayers(store,personas={},rosterKey='roster') {
  const players={};
  const roster=await store.get('players',rosterKey);
  for(const [index,id] of PLAYER_IDS.entries()) {
    const existing=roster?.[id];
    const persona=personas[id]||existing?.persona||(id==='infected'?'agent':'human');
    if(!Object.hasOwn(LIMITS,persona))throw Error('Persona must be human or agent');
    players[id]={...(existing||{id,name:['Mara','Ellis','June','Theo','Infected'][index],notes:[],campaigns:0}),persona};
  }
  return players;
}

export class Session {
  constructor({store,players,adapter,seed=0,adapters={},maxDecisions=1200,decisionTimeoutMs=65_000,rosterKey='roster'}) {
    if(!Number.isInteger(seed)||seed<0||seed>2147483647)throw Error('Seed must be an integer from 0 to 2147483647');
    if(!Number.isInteger(maxDecisions)||maxDecisions<1||maxDecisions>3000)throw Error('Invalid decision limit');
    this.store=store;this.adapter=adapter;this.adapters=adapters;this.maxDecisions=maxDecisions;this.decisionTimeoutMs=decisionTimeoutMs;
    this.rosterKey=rosterKey;
    for(const id of PLAYER_IDS)if(!(adapters[id]||adapter))throw Error(`Missing adapter for ${id}`);
    this.started=false;
    this.controller=new AbortController();
    this.record={id:randomUUID(),createdAt:new Date().toISOString(),status:'ready',game:createGame(seed),players:safeClone(players),transcripts:[],messages:[],frames:[],observed:Object.fromEntries(PLAYER_IDS.map(id=>[id,[]])),models:Object.fromEntries(PLAYER_IDS.map(id=>[id,(adapters[id]||adapter).metadata])),decisions:0};
  }
  async save(){await this.store.put('runs',this.record.id,this.record);await this.store.put('summaries',this.record.id,runSummary(this.record));}
  capture() {
    const r=this.record;
    for(const id of PLAYER_IDS) {
      const known=new Set(r.observed[id].map(e=>e.id));
      for(const e of r.game.events)if(e.audience.includes(id)&&!known.has(e.id)) {
        const {audience,views,...event}=e;
        event.text=views?.[id]||event.text;r.observed[id].push(safeClone(event));
      }
    }
    r.frames.push({index:r.frames.length,decision:r.decisions,game:safeClone(r.game)});
  }
  cancel(){this.controller.abort();}
  async request(decision) {
    const r=this.record,player=r.players[decision.actor];
    const immune=r.game.units.find(u=>u.immune);
    const objective=decision.actor==='infected'?'Find and kill the immune human. You do not know who is immune. All infected units are yours.':`Work with the other humans to get ${immune.name}, the immune human, to the San Francisco hospital. Their identity stays fixed for the campaign. Team victory is the objective, even at the cost of your own character.`;
    const input={runId:r.id,decisionId:randomUUID(),task:decision.task,player:safeClone(player),version:r.game.version,objective,rules:RULES,rulebook:`Each unit moves once and acts once per turn, in either order. Move orthogonally; walls block movement and sight. Coordinates are zero-based x,y (0–9), with x increasing right and y increasing down. Earlier cities allow extraction anywhere on y=9. San Francisco hospital exits are ${exitTiles({version:r.game.version,stage:2}).map(p=>`(${p.x},${p.y})`).join(" and ")}. Allies do not block sight. Medkits heal only their user and cannot be transferred. Unseen enemies may heal; missing observations are not proof of unchanged HP. Extracting costs an action. Wait ends that unit’s turn. Human health and equipment carry between cities. All human vision within one city is shared; infected vision is shared across cities. Routes delay arrival by turns. After the turn limit, remaining humans survive but leave the campaign. Character stats reset next campaign; only player notes persist. Choose an option index from the supplied list. A side’s turn ends after all its units finish. Travel decisions are sequential: later eligible teammates receive earlier messages, and all chosen moves apply together. Messages stay with living extracted humans from the same departure city, including the sender.`,stages:STAGES,unitId:decision.unitId,observation:safeClone(decision.observation),options:safeClone(decision.options),observedEvents:safeClone(r.observed[decision.actor]),messages:r.messages.filter(m=>m.recipients.includes(decision.actor)).map(({recipients,...m})=>m)};
    if(decision.actor==='infected')input.cityObservations=decision.task==='reflect'?{}:Object.fromEntries(Object.keys(r.game.cities).map(city=>[city,getGameState(r.game,'infected',city)]));
    // Identity, rules and action choices are authored by the runner; models return only an index.
    const adapter=this.adapters[decision.actor]||this.adapter;
    for(let attempt=0;attempt<2;attempt++) {
      if(this.controller.signal.aborted)throw Error('Run canceled');
      const transcript={id:r.transcripts.length+1,decisionId:input.decisionId,actor:decision.actor,task:decision.task,input:safeClone(input),attempt,model:adapter.metadata};
      r.transcripts.push(transcript);await this.save();
      try {
        const timeout=AbortSignal.timeout(this.decisionTimeoutMs);
        const signal=AbortSignal.any([timeout,this.controller.signal]);
        let abortHandler;
        const abort=new Promise((_,reject)=>{abortHandler=()=>reject(Error('Decision canceled or timed out'));signal.addEventListener('abort',abortHandler,{once:true});});
        let response;
        try { response=await Promise.race([adapter.decide(safeClone(input),signal),abort]); }
        finally {signal.removeEventListener('abort',abortHandler);}
        if(signal.aborted)throw Error('Decision canceled or timed out');
        if(decision.task==='reflect') {
          const notes=validateNotes(response,r.observed[decision.actor],player.persona,r.id).map(({text,evidence})=>({text,evidence}));
          const toolCalls=validateToolCalls(response,input,adapter.requiresToolEvidence);
          transcript.output=safeClone({notes,...(toolCalls?{toolCalls}:{})});
          return transcript.output;
        }
        if(!response||!Number.isInteger(response.choice)||response.choice<0||response.choice>=decision.options.length)throw Error('Response must select a provided option index');
        if(typeof response.message!=='string'||response.message.length>500)throw Error('Message must be a string of at most 500 characters');
        const toolCalls=validateToolCalls(response,input,adapter.requiresToolEvidence);
        transcript.output=safeClone({choice:response.choice,message:response.message,...(toolCalls?{toolCalls}:{})});
        return transcript.output;
      }catch(error){transcript.error=error.message;input.error='Previous response failed. Return a valid response using the supplied schema and choices.';}
    }
    throw Error(`Player ${decision.actor} failed two decision attempts`);
  }
  recordMessage(actor,text) {
    const message=survivorMessage(this.record.game,actor,text,this.record.messages.length+1);
    if(message)this.record.messages.push(message);
  }
  async play() {
    if(this.started)throw Error('Session already started; decisions cannot be replayed');
    this.started=true;
    const r=this.record;r.status='running';this.capture();await this.save();
    try {
      while(r.game.phase!=='finished') {
        if(this.controller.signal.aborted)throw Error('Run canceled');
        if(r.decisions>=this.maxDecisions)throw Error('Decision limit reached; run incomplete');
        if(r.game.phase==='travel') {
          const choices={};
          for(const decision of travelDecisions(r.game)) {
            if(r.decisions>=this.maxDecisions)throw Error('Decision limit reached; run incomplete');
            const response=await this.request(decision);
            this.recordMessage(decision.actor,response.message);
            choices[decision.actor]=decision.options[response.choice].city;r.decisions++;
            await this.save();
          }
          // Imported here only to keep all mutations in the runner's trusted process.
          const {travel}=await import('@counterplay/game');travel(r.game,choices);
        } else {
          const decision=nextDecision(r.game);
          if(!decision)throw Error('No available transition');
          if(decision.advanceCity)endTurn(r.game,decision.advanceCity);
          else {
            const response=await this.request(decision),choice=decision.options[response.choice];
            this.recordMessage(decision.actor,response.message);
            if(decision.task==='allocate')allocate(r.game,choice.allocations);
            else act(r.game,choice.unitId,choice.action);
            r.decisions++;
          }
        }
        this.capture();await this.save();
      }
      r.status='reflecting';await this.save();
      for(const id of PLAYER_IDS) {
        if(this.controller.signal.aborted)throw Error('Run canceled');
        // No global outcome or posthumous transcript is given to a player.
        const response=await this.request({actor:id,task:'reflect',options:[],observation:null});
        const notes=validateNotes(response,r.observed[id],r.players[id].persona,r.id);
        const player=r.players[id];
        player.notes=trimNotes([...player.notes,...notes],LIMITS[player.persona]);
        player.campaigns++;player.lastRun=r.id;
      }
      // Only completed reflections are committed. Replaying a saved run never updates memory.
      await this.store.put('players',this.rosterKey,r.players);
      r.status='completed';
    } catch(error) {r.status=this.controller.signal.aborted?'canceled':'failed';r.error=error.message;}
    r.finishedAt=new Date().toISOString();await this.save();return r;
  }
}

export function validateNotes(response,events,persona,runId) {
  if(!response||!Array.isArray(response.notes)||response.notes.length>8)throw Error('Reflection must contain at most 8 notes');
  const known=new Set(events.map(e=>e.id));let total=0;
  return response.notes.map(note=>{
    if(!note||typeof note.text!=='string'||!note.text.trim()||!Array.isArray(note.evidence)||note.evidence.length===0||note.evidence.some(id=>!known.has(id)))throw Error('Memory must cite events observed by this player');
    total+=note.text.length;if(total>LIMITS[persona])throw Error('Scratchpad exceeds persona limit');
    return {text:note.text,evidence:[...note.evidence],runId};
  });
}
function trimNotes(notes,limit) {
  const kept=[];let size=0;
  for(const note of notes.toReversed()){if(size+note.text.length>limit)break;kept.unshift(note);size+=note.text.length;}
  return kept;
}
