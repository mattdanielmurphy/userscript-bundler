import {test,expect} from 'bun:test';
import {publicPayload,publish} from '../publish-public.js';
import {sourceScripts,sourceHandler} from '../script-source.js';
test('only the vetted Amazon script is public and its source passes privacy filter',async()=>{
  const scripts=await sourceScripts({publicOnly:true});
  expect(scripts.map(s=>s.id)).toEqual(['amazon-filter']);
  expect(publicPayload(scripts)).toHaveLength(1);
  expect(scripts[0].matches).not.toContain('https://www.amazon.*/*');
});
test('personal endpoints are rejected case insensitively',()=>{
  for(const code of ['https://yt.mattmurphy.ca','UALBERTA','http://127.0.0.1:3033']) expect(()=>publicPayload([{id:'x',code}])).toThrow('Refusing');
});
test('publishing sends only public scripts with bearer auth',async()=>{
  let sent;
  expect(await publish({url:'http://127.0.0.1:9999/api/scripts',token:'test-only',fetcher:async(url,options)=>{sent=options;return new Response('{}');}})).toBe(1);
  expect(sent.headers.Authorization).toBe('Bearer test-only');
  expect(JSON.parse(sent.body).map(s=>s.id)).toEqual(['amazon-filter']);
});
test('publishing requires a token and refuses plaintext non-loopback URLs',async()=>{
  await expect(publish({token:''})).rejects.toThrow('required');
  await expect(publish({token:'test',url:'http://example.com'})).rejects.toThrow('HTTPS');
});
test('read-only local source API has all manifest scripts and blocks website origins',async()=>{
  const handler=sourceHandler();
  const r=await handler(new Request('http://127.0.0.1:3034/api/userscripts/source'));
  expect(r.status).toBe(200);expect((await r.json()).length).toBeGreaterThan(1);
  expect((await handler(new Request('http://127.0.0.1:3034/api/userscripts/source',{method:'POST'}))).status).toBe(405);
  expect((await handler(new Request('http://127.0.0.1:3034/api/userscripts/source',{headers:{Origin:'https://evil.example'}}))).status).toBe(403);
  expect((await handler(new Request('http://evil.example/api/userscripts/source'))).status).toBe(403);
});
test('assembled scripts parse as standalone execution units',async()=>{
  for(const script of await sourceScripts()) expect(()=>new Function(script.code)).not.toThrow();
});
