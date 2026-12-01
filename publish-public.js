import {sourceScripts} from './script-source.js';
export function publicPayload(scripts) {
  for(const s of scripts) if(/mattmurphy\.ca|ualberta|127\.0\.0\.1/i.test(s.code)) throw Error(`Refusing to publish ${s.id}: personal endpoint in source`);
  return scripts.map(({noframes,...s})=>s);
}
export async function publish({url=process.env.SLUB_API_URL || 'https://vps.mattmurphy.ca/slub-userscripts/api/scripts',token=process.env.SLUB_PUBLISH_TOKEN,fetcher=fetch,root}={}) {
  if(!token) throw Error('SLUB_PUBLISH_TOKEN is required');
  const parsed=new URL(url);
  if(parsed.protocol!=='https:' && !(parsed.protocol==='http:' && ['127.0.0.1','localhost'].includes(parsed.hostname))) throw Error('Publish requires HTTPS (or loopback HTTP for testing)');
  const scripts=publicPayload(await sourceScripts({root,publicOnly:true}));
  const response=await fetcher(url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify(scripts),signal:AbortSignal.timeout(30000)});
  if(!response.ok) throw Error(`Publish failed (${response.status})`);
  return scripts.length;
}
if(import.meta.main) publish().then(count=>console.log(`Published ${count} curated script(s)`)).catch(e=>{console.error(e.message);process.exitCode=1;});
