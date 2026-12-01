import {test,expect} from 'bun:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
// Runs the userscript against a tiny fake page: click handling, the muzak:// attempt, the music:// fallback.
const code=readFileSync(new URL('../userscripts/open-apple-music-links-in-music-app.js',import.meta.url),'utf8');
function page(hostname='example.com'){
  const doc={listeners:{},frames:[],visibilityState:'visible',
    addEventListener(t,f){(this.listeners[t]??=[]).push(f);},removeEventListener(){},
    createElement(){const f={style:{},remove(){}};return f;},
    documentElement:{appendChild(f){doc.frames.push(f.src);}}};
  const win={listeners:{},addEventListener(t,f){(this.listeners[t]??=[]).push(f);},removeEventListener(){}};
  const timers=[];
  class A{constructor(href){this.href=href;}}
  const loc={hostname,href:''};
  vm.runInNewContext(code,{document:doc,window:win,location:loc,HTMLAnchorElement:A,URL,encodeURIComponent,setTimeout:(f)=>{timers.push(f);}});
  const click=(href,extra={})=>{let prevented=false;const e={defaultPrevented:false,button:0,composedPath:()=>[new A(href)],preventDefault(){prevented=true;},...extra};doc.listeners.click[0](e);return prevented;};
  return {doc,win,loc,timers,click};
}
const LINK='https://music.apple.com/ca/album/x/123?i=456';
test('a plain click tries muzak:// first, then falls back to music:// when nothing took focus',()=>{
  const p=page();
  expect(p.click(LINK)).toBe(true);
  expect(p.doc.frames[0]).toBe('muzak://open?url='+encodeURIComponent(LINK));
  p.timers.at(-1)();
  expect(p.loc.href).toBe('music://music.apple.com/ca/album/x/123?i=456');
});
test('no fallback when the page lost focus (Muzak opened)',()=>{
  const p=page();
  p.click(LINK);
  p.win.listeners.blur[0]();
  p.timers.at(-1)();
  expect(p.loc.href).toBe('');
});
test('after a fallback the page goes straight to music://',()=>{
  const p=page();
  p.click(LINK);p.timers.at(-1)();
  p.loc.href='';
  p.click('https://geo.music.apple.com/ca/album/y/9');
  expect(p.loc.href).toBe('music://geo.music.apple.com/ca/album/y/9');
});
test('modified, middle and non-Apple clicks keep normal behaviour',()=>{
  const p=page();
  expect(p.click(LINK,{metaKey:true})).toBe(false);
  expect(p.click(LINK,{button:1})).toBe(false);
  expect(p.click('https://example.com/music.apple.com')).toBe(false);
  expect(p.doc.frames.length).toBe(0);
});
test('also handles links on music.apple.com itself, as the old script did',()=>{
  const p=page('music.apple.com');
  expect(p.click(LINK)).toBe(true);
  expect(p.doc.frames[0]).toBe('muzak://open?url='+encodeURIComponent(LINK));
});
