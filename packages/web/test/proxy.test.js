import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/[...path].js';

const response = () => ({ code: 200, headers: {}, status(n) { this.code=n; return this; }, json(v) { this.value=v; return this; }, send(v) { this.value=v; return this; }, setHeader(k,v) { this.headers[k]=v; } });
test('Vercel proxy reports missing backend and rejects unauthenticated or foreign-origin callers', async t => {
  const previous=process.env.RUNNER_URL;
  t.after(()=>{if(previous===undefined)delete process.env.RUNNER_URL;else process.env.RUNNER_URL=previous;});
  delete process.env.RUNNER_URL;
  let res=response();await handler({headers:{host:'game.example'},url:'/api/config',method:'GET'},res);assert.equal(res.code,503);
  process.env.RUNNER_URL='https://runner.example';
  res=response();await handler({headers:{host:'game.example'},url:'/api/config',method:'GET'},res);assert.equal(res.code,401);
  res=response();await handler({headers:{host:'game.example',origin:'https://foreign.example',authorization:'Bearer user-token'},url:'/api/config',method:'GET'},res);assert.equal(res.code,403);
});
test('Vercel proxy forwards only the operator credential and preserves API path/query', async t => {
  const previous=process.env.RUNNER_URL, originalFetch=globalThis.fetch;
  t.after(()=>{globalThis.fetch=originalFetch;if(previous===undefined)delete process.env.RUNNER_URL;else process.env.RUNNER_URL=previous;});
  process.env.RUNNER_URL='https://runner.example';
  globalThis.fetch=async (url,options)=>{
    assert.equal(String(url),'https://runner.example/api/runs/example/frames?index=2');
    assert.equal(options.headers.Authorization,'Bearer operator');
    assert.equal(options.headers.origin,undefined);
    assert.equal(options.redirect,'error');
    return new Response('{"frame":2}',{status:200});
  };
  const res=response();await handler({headers:{host:'game.example',authorization:'Bearer operator',origin:'https://game.example'},url:'/api/runs/example/frames?index=2',method:'GET'},res);
  assert.equal(res.code,200);assert.equal(res.value,'{"frame":2}');assert.equal(res.headers['Cache-Control'],'no-store');
});
