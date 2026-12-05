import test from 'node:test';
import assert from 'node:assert/strict';
import { conversationId, parseDecisionRequest, parseReply } from '../src/protocol.ts';
import { defaultModel, modelSpecifier } from '../src/model.ts';
const request = {runId:'campaign-1', decisionId:'decision-1', player:{id:'h0',persona:'human'},task:'action',options:[{action:'wait'}],observedEvents:[{id:1}]} as const;
const input = () => parseDecisionRequest(structuredClone(request));
test('conversations partition campaigns, identities and models',()=>{
 const id=conversationId('a','h0',defaultModel);
 assert.equal(id,conversationId('a','h0',defaultModel));
 for(const args of [['b','h0',defaultModel],['a','h1',defaultModel],['a','h0','other']])assert.notEqual(id,conversationId(...args as [string,string,string]));
 assert.equal(modelSpecifier(defaultModel),'vercel-ai-gateway/anthropic/claude-opus-5.5');
 assert.throws(()=>modelSpecifier('anthropic/claude-opus-5-5'));
});
test('player bridge rejects research and invalid identities',()=>{
 for(const patch of [{task:'research'},{runId:undefined},{player:{id:'observer',persona:'agent'}},{options:[]}])assert.throws(()=>parseDecisionRequest({...request,...patch}));
});
test('actions must select offered options',()=>{
 assert.deepEqual(parseReply('{"choice":0,"message":"ok"}',input()),{choice:0,message:'ok'});
 for(const value of [{choice:1,message:''},{choice:-1,message:''},{choice:0,message:'x'.repeat(501)}])assert.throws(()=>parseReply(JSON.stringify(value),input()));
});
test('memory cannot cite events absent from player observation',()=>{
 const r={...input(),task:'reflect' as const};
 assert.deepEqual(parseReply('{"notes":[{"text":"Waited","evidence":[1]}]}',r),{notes:[{text:'Waited',evidence:[1]}]});
 assert.throws(()=>parseReply('{"notes":[{"text":"Won elsewhere","evidence":[2]}]}',r));
});
