import {mkdir, readFile, realpath, writeFile} from 'node:fs/promises';
import {resolve, sep} from 'node:path';
export const ROOT = import.meta.dir;
export function validMatch(m) {
  return m === '<all_urls>' || /^(https?|\*):\/\/(\*|(?:\*\.)?[a-zA-Z0-9.-]+)\/.*$/.test(m);
}
// @require libraries, fetched once and kept in tmp/requires (their addresses carry fixed versions).
async function library(root,url) {
  if(!/^https:\/\/cdn\.jsdelivr\.net\/npm\/[^@]+@\d+\.\d+\.\d+\//.test(url)) throw Error(`Unsupported @require: ${url}`);
  const dir=resolve(root,'tmp/requires'), file=resolve(dir,url.slice(url.indexOf('/npm/')+5).replace(/[^\w.@-]/g,'_'));
  try{return await readFile(file,'utf8');}catch{}
  const response=await fetch(url,{signal:AbortSignal.timeout(20000)});
  if(!response.ok) throw Error(`${url} returned ${response.status}`);
  const code=await response.text();
  await mkdir(dir,{recursive:true}); await writeFile(file,code);
  return code;
}
// Same timing as the bundle: document-start at once, otherwise when the page's HTML is in.
const RUN_AT={'document-start':'document_start','document-end':'document_end','document-idle':'document_idle'};
export async function sourceScripts({root=ROOT, publicOnly=false}={}) {
  const manifest=JSON.parse(await readFile(resolve(root,'script_manifest.json'),'utf8'));
  const base=await realpath(resolve(root,'userscripts'));
  const read=async file=> {
    if (typeof file!=='string' || !file.endsWith('.js')) throw Error('Invalid source file');
    const declared=resolve(base,file);
    if(!declared.startsWith(base+sep)) throw Error('Source escapes userscripts directory');
    // Manifest-owned symlinks are intentional (shared chart sources). No request path is accepted.
    const path=await realpath(declared);
    return readFile(path,'utf8');
  };
  const compat=await read('compat.js');
  const load=async entry=> {
    const files=entry.files || [entry.file];
    const chunks=await Promise.all([...new Set([...(entry.sharedFiles||[]),...files])].map(read));
    const source=chunks.join('\n;\n');
    const headers=source.match(/\/\/ ==UserScript==[\s\S]*?\/\/ ==\/UserScript==/g)?.join('\n') || '';
    const metadata=key=>[...headers.matchAll(new RegExp('^//\\s*@'+key+'\\s+(.+)$','gm'))].map(m=>m[1].trim());
    const matches=[...new Set((entry.matches?.length ? entry.matches : metadata('match')).filter(validMatch))];
    if(!matches.length) throw Error(`No supported Chrome matches for ${entry.id}`);
    const libraries=publicOnly ? [] : await Promise.all(metadata('require').map(url=>library(root,url)));
    const local=publicOnly ? {} : {public:entry.public===true,runAt:RUN_AT[metadata('run-at')[0]]||'document_end',world:entry.world,defaultOff:!!entry.defaultOff};
    return {...local,id:entry.id,name:entry.name,description:entry.description||'',version:metadata('version')[0]||'0.0.0',matches,grants:[...new Set(metadata('grant'))],noframes:!!entry.noframes,code:[...libraries,compat,source].join('\n;\n'),updated_at:new Date().toISOString()};
  };
  const wanted=manifest.filter(s=>!publicOnly || s.public===true);
  if(publicOnly) return Promise.all(wanted.map(load));
  // One broken or missing script must not take the others down.
  return (await Promise.all(wanted.map(entry=>load(entry).catch(e=>{console.error(`Skipped ${entry.id}: ${e.code||e.message}`);})))).filter(Boolean);
}
export function sourceHandler(options={}) {
  return async req=> {
    const url=new URL(req.url), origin=req.headers.get('origin');
    if(!['127.0.0.1','localhost'].includes(url.hostname) || (origin && !origin.startsWith('chrome-extension://'))) return new Response('Forbidden',{status:403});
    if(req.method!=='GET') return new Response('Read only',{status:405});
    if(url.pathname!=='/api/userscripts/source') return new Response('Not found',{status:404});
    try{return Response.json(await sourceScripts(options),{headers:{'Cache-Control':'no-store'}});}
    catch{return Response.json({error:'Could not read script sources'},{status:500});}
  };
}
if(import.meta.main){Bun.serve({hostname:'127.0.0.1',port:3034,fetch:sourceHandler()});console.log('Read-only userscript source adapter listening on loopback :3034');}
