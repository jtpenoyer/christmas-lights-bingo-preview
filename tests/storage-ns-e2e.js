'use strict';
const assert=require('assert');
const fs=require('fs');
const path=require('path');
const {pathToFileURL}=require('url');

module.exports=async function storageNsE2E({b,ok}){
 const root=path.join(__dirname,'..');
 const origin='http://localhost:8765';
 const preview=origin+'/christmas-lights-bingo-preview/';
 const official=origin+'/christmas-lights-bingo/';
 const PP='xlb@/christmas-lights-bingo-preview/::';
 const OP='xlb@/christmas-lights-bingo/::';
 const check=async(name,fn)=>{
   try{await fn();ok('STORAGE NS '+name,true)}
   catch(e){ok('STORAGE NS '+name,false,e&&e.stack||String(e))}
 };
 const contexts=[];
 const errors=[];
 async function context(){
   const ctx=await b.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
   contexts.push(ctx);
   await ctx.addInitScript(()=>{
     let cfg;
     Object.defineProperty(window,'BOARD_CONFIG',{configurable:true,enumerable:true,get(){return cfg},set(v){cfg=Object.assign({},v||{},{provider:'demo',supabaseUrl:'',supabaseAnonKey:'',mockUrl:''})}});
     document.addEventListener('DOMContentLoaded',()=>{
       const unlock=()=>{
         const g=document.getElementById('genGate'),i=document.getElementById('gPw'),bt=document.getElementById('gPwGo');
         if(g&&g.classList.contains('on')&&i&&bt&&!window.__nsUnlock){window.__nsUnlock=1;i.value='demo';bt.click();setTimeout(()=>{window.__nsUnlock=0},200)}
       };
       unlock();
       new MutationObserver(unlock).observe(document.body,{attributes:true,subtree:true,attributeFilter:['class']});
     });
   });
   await ctx.route(origin+'/**',async route=>{
     const u=new URL(route.request().url());
     if(u.pathname==='/__seed')return route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><title>seed</title>'});
     const m=u.pathname.match(/^\/christmas-lights-bingo(?:-preview)?\/(.*)$/);
     if(m){
       const f=m[1]||'index.html';
       if(f==='index.html'||f==='leaderboard.html')
         return route.fulfill({status:200,contentType:'text/html',body:fs.readFileSync(path.join(root,f),'utf8')});
     }
     return route.continue();
   });
   const p=await ctx.newPage();
   p.on('pageerror',e=>errors.push(e.message));
   p.on('dialog',d=>d.accept());
   return p;
 }
 const go=async(p,url)=>{
   await p.goto('about:blank');
   await p.goto(url);
   await p.waitForFunction(()=>window.__bingo&&window.__bingo.cardFrag);
   await p.waitForTimeout(150);
 };
 const dump=p=>p.evaluate(()=>{
   const out={local:{},session:{}};
   for(const [name,s] of [['local',localStorage],['session',sessionStorage]])
     for(let i=0;i<s.length;i++){const k=s.key(i);out[name][k]=s.getItem(k)}
   return out;
 });
 const generate=async(p,ungated=false)=>{
   await p.waitForSelector('#gGen',{state:'visible'});
   await p.fill('#gTeams','Storage Test One\nStorage Test Two');
   if(ungated)await p.locator('#gStartGate').uncheck();
   await p.locator('#gGen').click();
   await p.waitForFunction(()=>document.querySelectorAll('#cardList .cardrow').length===2);
 };
 const links=p=>p.evaluate(()=>{
   const g=JSON.parse(localStorage.getItem(window.XLBStorage.prefix+'xlb:gen'));
   return g.cards.map(c=>window.__bingo.linkFor(c));
 });

 try{
  await check('legacy official base does not affect newly generated preview links',async()=>{
   const p=await context();
   await p.goto(origin+'/__seed');
   const legacy=JSON.stringify({event:'2026 Storage Test',teams:'Storage Test One\nStorage Test Two',goal:'line',theme:'sweater',free:true,base:'https://jtpenoyer.github.io/christmas-lights-bingo/index.html',cards:[]});
   await p.evaluate(v=>localStorage.setItem('xlb:gen',v),legacy);
   await go(p,preview+'index.html?from=test');
   assert.equal(await p.locator('#gBase').count(),0);
   await generate(p);
   const ls=await links(p);
   assert.equal(ls.length,2);
   for(const l of ls)assert(l.startsWith(preview+'#c='),l);
   await p.evaluate(()=>{window.__copied=[];navigator.clipboard.writeText=async t=>{window.__copied.push(t)}});
   await p.locator('[data-gact=copy]').first().click();
   await p.waitForFunction(()=>window.__copied.length>0);
   assert((await p.evaluate(()=>window.__copied[0])).startsWith(preview+'#c='));
   const d=await dump(p);
   assert.equal(d.local['xlb:gen'],legacy);
   assert(!('base' in JSON.parse(d.local[PP+'xlb:gen'])));

   // A previously saved namespaced value is ignored too.
   await p.evaluate(({PP,official})=>{
     const g=JSON.parse(localStorage.getItem(PP+'xlb:gen'));g.base=official;localStorage.setItem(PP+'xlb:gen',JSON.stringify(g));
   },{PP,official});
   await go(p,preview);
   for(const l of await links(p))assert(l.startsWith(preview+'#c='),l);
   assert(!('base' in JSON.parse((await dump(p)).local[PP+'xlb:gen'])));

   await p.fill('#gTeams','Changed Team');
   await p.locator('#gTeams').dispatchEvent('change');
   assert(!('base' in JSON.parse((await dump(p)).local[PP+'xlb:gen'])));

   const override=origin+'/internal-host/index.html';
   await go(p,preview+'?linkBase='+encodeURIComponent(override));
   for(const l of await links(p))assert(l.startsWith(origin+'/internal-host/#c='),l);
   await go(p,preview+'?linkBase=javascript:alert(1)');
   for(const l of await links(p))assert(l.startsWith(preview+'#c='),l);
   await go(p,preview);
   for(const l of await links(p))assert(l.startsWith(preview+'#c='),l);
   await go(p,official);
   await generate(p);
   for(const l of await links(p))assert(l.startsWith(official+'#c='),l);
  });

  await check('writes under one app path are isolated from the other',async()=>{
   const p=await context();
   await go(p,preview);
   await generate(p,true);
   const card=await p.evaluate(()=>{
     const g=JSON.parse(localStorage.getItem(window.XLBStorage.prefix+'xlb:gen'));
     return window.__bingo.cardFrag(g.cards[0],g.cards[0].wtTest);
   });
   const radio='&stream='+encodeURIComponent('https://radio.example/preview.mp3');
   await go(p,preview+'#'+card+'&qtest=1'+radio);
   await p.waitForFunction(()=>window.__bingo.card);
   await p.evaluate(()=>document.querySelectorAll('.modal').forEach(m=>m.remove()));
   await p.locator('#grid .cell[data-i="0"]').click({force:true});
   await p.waitForFunction(()=>window.__bingo.state&&window.__bingo.state.marks[0]);
   const id=await p.evaluate(()=>window.__bingo.card.id);
   const before=await dump(p);
   assert.equal(JSON.parse(before.local[PP+'xlb:card:'+id+':test']).marks[0],true);
   assert.equal(before.local[PP+'clbRadioStreamUrl'],'https://radio.example/preview.mp3');
   const unprefixed=Object.keys(before.local).filter(k=>!k.startsWith(PP));
   assert.deepEqual(unprefixed,[]);

   await p.evaluate(()=>sessionStorage.setItem(window.XLBStorage.prefix+'xlb:q:TEST','1'));
   await go(p,official+'#'+card+'&qtest=1');
   await p.waitForFunction(()=>window.__bingo.card);
   let d=await dump(p);
   assert.equal(d.local[OP+'xlb:gen'],undefined);
   assert.equal(d.local[OP+'clbRadioStreamUrl'],undefined);
   const other=JSON.parse(d.local[OP+'xlb:card:'+id+':test']||'null');
   assert(!(other&&other.marks[0]));
   assert.notEqual(await p.evaluate(()=>window.__bingo.eventConfig().stream_url),'https://radio.example/preview.mp3');
   assert.notEqual(d.local[OP+'xlb:deviceId'],d.local[PP+'xlb:deviceId']);

   await p.evaluate(()=>document.querySelectorAll('.modal').forEach(m=>m.remove()));
   await p.locator('#grid .cell[data-i="1"]').click({force:true});
   await p.waitForFunction(()=>window.__bingo.state&&window.__bingo.state.marks[1]);
   d=await dump(p);
   assert.equal(JSON.parse(d.local[OP+'xlb:card:'+id+':test']).marks[1],true);
   assert.equal(JSON.parse(d.local[PP+'xlb:card:'+id+':test']).marks[1],false);

   await go(p,preview+'#'+card+'&qtest=1');
   await p.waitForFunction(()=>window.__bingo.card);
   const marks=await p.evaluate(()=>window.__bingo.state.marks);
   assert.equal(marks[0],true);assert.equal(marks[1],false);
   assert.equal(await p.evaluate(()=>sessionStorage.getItem('xlb:q:TEST')),null);

   // The leaderboard in the same directory shares that directory's namespace.
   await p.goto(preview+'leaderboard.html');
   await p.waitForFunction(()=>window.BingoBoard);
   const dev=await p.evaluate(()=>window.BingoBoard.getDeviceId());
   d=await dump(p);
   assert.equal(dev,d.local[PP+'xlb:deviceId']);
  });

  await check('legacy migration keeps card marks, lock state and caches without changing legacy keys',async()=>{
   const p=await context();
   await go(p,preview);
   const made=await p.evaluate(async()=>{
     const B=window.BingoBoard,bingo=window.__bingo;
     const wt=B.mintWriteToken(),id='LEGACY1',event='Legacy Storage Test';
     const c={id,event,team:'Legacy Team',goal:'line',theme:'sweater',free:true,items:bingo.DEFAULT_ITEMS.slice(0,24),ct:Date.now(),q:0,wt};
     return {id,event,frag:bingo.cardFrag(c,wt)};
   });
   await p.goto(origin+'/__seed');
   const seeded=await p.evaluate(({made,PP,OP})=>{
     localStorage.clear();sessionStorage.clear();
     const now=Date.now();
     const marks=Array(25).fill(false);marks[0]=true;marks[3]=true;marks[12]=true;
     const state={marks,cellTs:Array(25).fill(now),locked:null,theme:'sweater',seenHelp:true,markOrder:[0,3],items:null,qAttempt:0,qStart:null,qClosed:false};
     const locked={...state,locked:{ms:now,iso:new Date(now).toISOString(),local:'now'}};
     localStorage.setItem('xlb:card:'+made.id+':test',JSON.stringify(state));
     localStorage.setItem('xlb:card:'+made.id,JSON.stringify(locked));
     localStorage.setItem('xlb:start:ev:'+made.event+':test',JSON.stringify({gated:false,started:true}));
     localStorage.setItem('xlb:finale:'+made.event+':test',JSON.stringify({count:2,gated:false,started:true,ack:null}));
     localStorage.setItem('xlb:deviceId','dev_legacy_device');
     localStorage.setItem('clbRadioStreamUrl','https://radio.example/legacy.mp3');
     localStorage.setItem('xlb:gen',JSON.stringify({base:'https://jtpenoyer.github.io/christmas-lights-bingo/',teams:'Legacy Team',cards:[]}));
     localStorage.setItem('unrelated-key','keep');
     sessionStorage.setItem('xlb:q:'+made.id+':test','1');

     // An existing namespaced value must win over the legacy copy.
     const existing=JSON.stringify({count:3,gated:false,started:true,ack:null});
     localStorage.setItem(PP+'xlb:finale:'+made.event+':test',existing);
     return {existing,marks};
   },{made,PP,OP});
   const before=await dump(p);
   await go(p,preview+'#'+made.frag+'&qtest=1');
   await p.waitForFunction(()=>window.__bingo.card);
   let st=await p.evaluate(()=>window.__bingo.state);
   assert.equal(st.marks[0],true);assert.equal(st.marks[3],true);
   assert.equal(await p.locator('#grid .cell[data-i="0"]').evaluate(e=>e.classList.contains('marked')),true);

   let d=await dump(p);
   for(const [k,v] of Object.entries(before.local))if(!k.startsWith(PP))assert.equal(d.local[k],v,'legacy changed: '+k);
   for(const [k,v] of Object.entries(before.session))assert.equal(d.session[k],v,'legacy session changed: '+k);
   assert.equal(d.local[PP+'xlb:finale:'+made.event+':test'],seeded.existing);
   assert.equal(d.local[PP+'xlb:deviceId'],'dev_legacy_device');
   assert.equal(d.local[PP+'clbRadioStreamUrl'],'https://radio.example/legacy.mp3');
   assert.equal(d.session[PP+'xlb:q:'+made.id+':test'],before.session['xlb:q:'+made.id+':test']);
   assert.deepEqual(JSON.parse(d.local[PP+'xlb:gen']),{teams:'Legacy Team',cards:[]});
   assert.equal(d.local[PP+'unrelated-key'],undefined);

   await go(p,preview+'#'+made.frag);
   await p.waitForFunction(()=>window.__bingo.card);
   st=await p.evaluate(()=>window.__bingo.state);
   assert(st.locked,'migrated card lost its lock');
   assert.equal(st.marks[0],true);

   // Migration is one-time: removing a namespaced value must not restore the legacy value.
   await p.evaluate(PP=>{
     localStorage.removeItem(PP+'xlb:finale:Legacy Storage Test:test');
     localStorage.setItem('xlb:card:LATER','{}');
   },PP);
   await go(p,preview);
   d=await dump(p);
   assert.equal(d.local[PP+'xlb:finale:Legacy Storage Test:test'],undefined);
   assert.equal(d.local[PP+'xlb:card:LATER'],undefined);
  });

  await check('local files show the warning and use the local file',async()=>{
   const p=await context();
   const url=pathToFileURL(path.join(root,'index.html')).href;
   await go(p,url);
   await p.waitForSelector('#gGen',{state:'visible'});
   assert.equal(await p.locator('#fileWarn').isVisible(),true);
   await generate(p);
   for(const l of await links(p))assert(l.startsWith(url+'#c='),l);
   await go(p,url+'?linkBase='+encodeURIComponent(preview));
   await p.waitForSelector('#gGen',{state:'visible'});
   assert.equal(await p.locator('#fileWarn').isVisible(),false);
   for(const l of await links(p))assert(l.startsWith(preview+'#c='),l);
   await go(p,preview);
   await p.waitForSelector('#gGen',{state:'visible'});
   assert.equal(await p.locator('#fileWarn').isVisible(),false);
  });

  await check('current settings re-render card rows, including radio input without a change event',async()=>{
   const p=await context();
   await go(p,preview);
   await generate(p,true);
   const stream='https://radio.example/'+'a'.repeat(850)+'.mp3';
   const result=await p.evaluate(stream=>{
     const el=document.getElementById('gStream');
     const before=document.querySelector('[data-gact=copy]');
     el.value=stream;
     el.dispatchEvent(new Event('input',{bubbles:true}));
     return {
       warning:document.querySelectorAll('#cardList .qrwarn').length,
       preserved:before===document.querySelector('[data-gact=copy]'),
       saved:JSON.parse(localStorage.getItem(window.XLBStorage.prefix+'xlb:gen')).stream
     };
   },stream);
   assert.equal(result.warning,2);
   assert.equal(result.saved,stream);
   assert.equal(result.preserved,true);

   await p.evaluate(()=>{
     const el=document.getElementById('gStream');el.value='';
     el.dispatchEvent(new Event('change',{bubbles:true}));
   });
   assert.equal(await p.locator('#cardList .qrwarn').count(),0);

   // Changing the base or any other generator setting refreshes rendered rows.
   for(const id of ['gEvent','gTeams','gGoal','gTheme','gCode','gFree','gItems','gStreamLock','gStartGate','gAdmin']){
     const warning=await p.evaluate(async id=>{
       history.replaceState(null,'',location.pathname+'?linkBase='+encodeURIComponent('http://localhost:8765/'+'x'.repeat(850)+'/'));
       document.getElementById(id).dispatchEvent(new Event('change',{bubbles:true}));
       return document.querySelectorAll('#cardList .qrwarn').length;
     },id);
     assert.equal(warning,2,id+' should re-render');
     await p.evaluate(()=>{
       history.replaceState(null,'',location.pathname);
       window.dispatchEvent(new PopStateEvent('popstate'));
     });
     assert.equal(await p.locator('#cardList .qrwarn').count(),0,id+' reset');
   }
   await p.evaluate(()=>{
     history.replaceState(null,'',location.pathname+'?linkBase='+encodeURIComponent('http://localhost:8765/'+'x'.repeat(850)+'/'));
     const e=new Event('pageshow');Object.defineProperty(e,'persisted',{value:true});
     window.dispatchEvent(e);
   });
   assert.equal(await p.locator('#cardList .qrwarn').count(),2);
  });

  await check('Share, Link, QR, Share all, Open and test Open build fresh links at click time',async()=>{
   const p=await context();
   await go(p,preview);
   await generate(p,true);
   let n=0;
   for(const action of ['share','copy','qr','shareAll','open','opentest']){
     n++;
     const base=origin+'/fresh-'+n+'/';
     const stream='https://radio.example/click-'+n+'.mp3';
     const out=await p.evaluate(async({action,base,stream})=>{
       window.__shares=[];window.__copies=[];
       Object.defineProperty(navigator,'share',{configurable:true,value:async d=>{window.__shares.push(d)}});
       Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async t=>{window.__copies.push(t)}}});
       // Change values silently: no render or change event occurs before the click.
       history.replaceState(null,'',location.pathname+'?linkBase='+encodeURIComponent(base));
       document.getElementById('gStream').value=stream;
       let encoded=null;
       const original=window.QR&&window.QR.svg;
       if(action==='qr'&&original)window.QR.svg=function(u){encoded=u;return original.apply(this,arguments)};
       try{
         if(action==='shareAll')document.getElementById('gShareAll').click();
         else document.querySelector('[data-gact="'+action+'"][data-i="0"]').click();
         await new Promise(r=>setTimeout(r,150));
       }finally{if(original)window.QR.svg=original}
       return {shares:window.__shares,copies:window.__copies,encoded,hash:location.hash,
         qrHtml:document.querySelector('.modal')?document.querySelector('.modal').innerHTML:''};
     },{action,base,stream});
     const verify=u=>{
       assert(u.startsWith(base+'#c='),action+': '+u);
       assert.equal(new URLSearchParams(u.split('#')[1]).get('stream'),stream,action+' stream');
     };
     if(action==='share')verify(out.shares[0].url);
     else if(action==='copy')verify(out.copies[0]);
     else if(action==='qr'){
       verify(out.encoded);
       assert(out.qrHtml.includes('<svg'));
     }else if(action==='shareAll'){
       const urls=out.shares[0].text.split('\n').filter(l=>l.startsWith('http'));
       assert.equal(urls.length,2);urls.forEach(verify);
     }else{
       assert(out.hash.startsWith('#c='),action);
       const q=new URLSearchParams(out.hash.slice(1));
       assert.equal(q.get('stream'),stream,action+' stream');
       if(action==='opentest')assert.equal(q.get('qtest'),'1');
     }
     if(action==='qr')await p.evaluate(()=>document.querySelectorAll('.modal').forEach(m=>m.remove()));
     if(action==='open'||action==='opentest')await go(p,preview);
   }
  });

  await check('reloading keeps the same saved cards and rebuilds preview links',async()=>{
   const p=await context();
   await go(p,preview);
   await generate(p,true);
   const before=JSON.parse((await dump(p)).local[PP+'xlb:gen']).cards;
   await p.goto(origin+'/__seed');
   await p.evaluate(({PP,before})=>{
     localStorage.clear();
     localStorage.setItem('xlb:gen',JSON.stringify({base:'https://jtpenoyer.github.io/christmas-lights-bingo/',teams:'Storage Test One\nStorage Test Two',goal:'line',theme:'sweater',free:true,cards:before}));
   },{PP,before});
   await go(p,preview);
   await p.waitForSelector('#cardList .cardrow');
   const after=JSON.parse((await dump(p)).local[PP+'xlb:gen']).cards;
   assert.deepEqual(after,before);
   for(const l of await links(p))assert(l.startsWith(preview+'#c='),l);
  });

  await check('no page errors',async()=>assert.deepEqual(errors,[]));
 }finally{
   for(const c of contexts)await c.close();
 }
}
