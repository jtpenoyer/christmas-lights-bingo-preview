'use strict';
module.exports=async function batteryE2E({b,ok,BASE,createBoardMock}){
 const mock=await createBoardMock();
 const contexts=[];
 const ev='Battery Test Christmas Lights';
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 try{
  const open=async(opt={})=>{
   const ctx=await b.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:opt.reduced?'reduce':'no-preference'});
   contexts.push(ctx);
   await ctx.addInitScript(({murl,hidden})=>{
    let cfg;
    Object.defineProperty(window,'BOARD_CONFIG',{configurable:true,enumerable:true,get(){return cfg},set(v){cfg=Object.assign({},v||{},{provider:'supabase',supabaseUrl:'',supabaseAnonKey:'local',mockUrl:murl})}});
    Object.defineProperty(document,'visibilityState',{configurable:true,get(){return window.__vis||'visible'}});
    Object.defineProperty(document,'hidden',{configurable:true,get(){return document.visibilityState==='hidden'}});
    window.__vis=hidden?'hidden':'visible';
    window.__setVis=v=>{window.__vis=v;document.dispatchEvent(new Event('visibilitychange',{bubbles:true}))};
    window.__bt={active:{},all:[]};
    const si=window.setInterval.bind(window),ci=window.clearInterval.bind(window);
    window.setInterval=function(fn,ms,...args){
      const id=si(fn,ms===60000?400:ms,...args);
      window.__bt.active[id]=ms;window.__bt.all.push(ms);return id;
    };
    window.clearInterval=function(id){delete window.__bt.active[id];return ci(id)};
    window.__req=[];
    const f=window.fetch;
    window.fetch=function(...args){
      const u=String(typeof args[0]==='string'?args[0]:(args[0]&&args[0].url)||args[0]);
      window.__req.push({u,hidden:document.visibilityState==='hidden'});
      return f.apply(this,args);
    };
    window.__count=kind=>window.__req.filter(r=>kind==='card'?r.u.includes('/rpc/read_card_state'):kind==='board'?r.u.includes('/rest/v1/board?'):kind==='write'?r.u.includes('/rpc/sync_card'):true).length;
   },{murl:mock.url,hidden:!!opt.hidden});
   const p=await ctx.newPage();
   p.on('pageerror',e=>ok('BATTERY pageerror',false,e.message));
   p.on('dialog',d=>d.accept());
   return p;
  };

  const seed=await open();
  await seed.goto(BASE);
  await seed.waitForFunction(()=>window.__bingo&&window.__bingo.cardFrag);
  const frag=await seed.evaluate(async ev=>{
   const B=window.BingoBoard,bingo=window.__bingo;
   const wt=B.mintWriteToken(),wtTest=B.mintWriteToken();
   await B.postRegister({event:ev,cards:[{id:'BATTERY1',team:'Battery Team',goal:'blackout',theme:'sweater',needed:B.squaresNeeded('blackout',B.defaultCellMarks(true)),marked:1,wt,wtTest}]});
   return bingo.cardFrag({id:'BATTERY1',event:ev,team:'Battery Team',goal:'blackout',theme:'sweater',free:true,items:bingo.DEFAULT_ITEMS.slice(0,24),ct:Date.now(),q:0,wt:wtTest},wtTest);
  },ev);
  await seed.context().close();
  const cardUrl=q=>BASE+(q||'')+'#'+frag+'&qtest=1';
  const lbUrl=BASE.replace('index.html','leaderboard.html')+'?event='+encodeURIComponent(ev)+'&test=1';
  const loadCard=async(p,q)=>{
   await p.goto(cardUrl(q));
   await p.waitForSelector('#card.on');
   await p.waitForTimeout(550);
   await p.evaluate(()=>document.querySelectorAll('.modal').forEach(m=>m.remove()));
  };
  const count=(p,k)=>p.evaluate(k=>window.__count(k),k);
  const timers=(p,ms)=>p.evaluate(ms=>Object.values(window.__bt.active).filter(x=>x===ms).length,ms);
  const snow=p=>p.evaluate(()=>({
    active:(document.querySelector('.screen.on')||{}).id,
    views:[...document.querySelectorAll('.snow')].map(s=>({id:s.closest('.screen').id,on:s.closest('.screen').classList.contains('on'),n:s.children.length,chars:[...new Set([...s.children].map(x=>x.textContent))].join('')}))
  }));
  const snowOK=(s,id,n,ch)=>s.active===id&&s.views.length===3&&s.views.every(v=>v.id===id?(v.on&&v.n===n&&(!ch||v.chars===ch)):v.n===0);

  // Default interval and immediate writes
  const d=await open();
  await loadCard(d);
  const def=await d.evaluate(()=>({ms:window.BingoBoard.CARD_POLL_MS,all:window.__bt.all}));
  ok('BATTERY: default card poll is 10000 ms',def.ms===10000&&def.all.includes(10000)&&!def.all.includes(5000),JSON.stringify(def));
  const writes=await count(d,'write');
  await d.locator('#grid .cell[data-i="0"]').tap();
  let pushed=false;
  try{await d.waitForFunction(n=>window.__count('write')>n,writes,{timeout:2000});pushed=true}catch(e){}
  ok('BATTERY: own cell tap pushes immediately with default 10 second polling',pushed);
  await d.context().close();

  const p=await open();
  await p.goto(BASE);
  await p.waitForSelector('#genGate.on');
  let s=await snow(p);
  ok('BATTERY: generator gate has snow only in the active view',s.active==='genGate'&&s.views.every(v=>v.on?v.n>0:v.n===0),JSON.stringify(s));
  await p.fill('#gPw','demo');await p.click('#gPwGo');
  await p.waitForSelector('#gen.on');
  s=await snow(p);
  ok('BATTERY: unlocking generator moves snow to generator view',s.active==='gen'&&s.views.every(v=>v.on?v.n>0:v.n===0),JSON.stringify(s));

  await p.evaluate(f=>{location.hash=f+'&qtest=1'},frag);
  await p.waitForSelector('#card.on');
  await p.waitForTimeout(550);
  await p.evaluate(()=>document.querySelectorAll('.modal').forEach(m=>m.remove()));
  s=await snow(p);
  ok('BATTERY: switching to card clears generator snow',snowOK(s,'card',14,'❄'),JSON.stringify(s));
  await p.evaluate(()=>window.__bingo.setTheme('wonderland'));
  s=await snow(p);
  ok('BATTERY: theme change keeps theme-specific snow only on active view',snowOK(s,'card',28,'❄'),JSON.stringify(s));
  await p.evaluate(()=>window.__bingo.setTheme('rudolph'));
  s=await snow(p);
  ok('BATTERY: Rudolph snow uses its own particles on active view',snowOK(s,'card',12,'✦'),JSON.stringify(s));
  await p.evaluate(()=>{location.hash=''});
  await p.waitForSelector('#gen.on');
  s=await snow(p);
  ok('BATTERY: returning to generator clears card snow',s.active==='gen'&&s.views.every(v=>v.on?v.n>0:v.n===0),JSON.stringify(s));

  await loadCard(p,'?syncMs=200');
  ok('BATTERY: ?syncMs= override still sets card polling',await timers(p,200)===1&&await timers(p,10000)===0);

  async function cycle(pg,kind,label,ms){
    await pg.waitForFunction(k=>window.__count(k)>0,kind,{timeout:3000});
    await wait(100);
    await pg.evaluate(()=>window.__setVis('hidden'));
    await wait(80);
    const hiddenStart=await count(pg,kind);
    const hiddenTimers=await timers(pg,ms);
    await wait(900);
    const hiddenEnd=await count(pg,kind);
    const hiddenRequests=await pg.evaluate(()=>window.__req.filter(r=>r.hidden&&(r.u.includes('/rpc/read_card_state')||r.u.includes('/rest/v1/board?'))).length);
    ok('BATTERY: '+label+' clears polling timer and sends no polls while hidden',hiddenTimers===0&&hiddenStart===hiddenEnd&&hiddenRequests===0,JSON.stringify({hiddenTimers,hiddenStart,hiddenEnd,hiddenRequests}));
    const resumed=await pg.evaluate(({kind,ms})=>{
      const before=window.__count(kind);
      window.__setVis('visible');
      return {delta:window.__count(kind)-before,timers:Object.values(window.__bt.active).filter(x=>x===ms).length};
    },{kind,ms});
    ok('BATTERY: '+label+' polls immediately and re-arms when visible',resumed.delta===1&&resumed.timers===1,JSON.stringify(resumed));
    const after=await count(pg,kind);
    let periodic=false;
    try{await pg.waitForFunction(({kind,after})=>window.__count(kind)>after,{kind,after},{timeout:3000});periodic=true}catch(e){}
    ok('BATTERY: '+label+' periodic polling resumes',periodic);
  }
  await cycle(p,'card','card sync',200);

  async function animations(pg,label){
    await pg.evaluate(()=>{
      window.__bingo&&window.__bingo.setTheme('rudolph');
      if(!window.__bingo)document.body.setAttribute('data-theme','rudolph');
    });
    const read=()=>pg.evaluate(()=>{
      const bulb=document.querySelector('.screen.on .bulb')||document.querySelector('.bulb');
      const bg=document.querySelector('.screen.on .bgpat')||document.querySelector('.bgpat');
      const probe=document.createElement('div');probe.id='batteryProbe';
      document.body.appendChild(probe);
      const style=document.createElement('style');
      style.textContent='#batteryProbe::before,#batteryProbe::after{content:"";animation:shpulse 1s infinite}';
      document.head.appendChild(style);
      const r={hidden:document.body.classList.contains('page-hidden'),bulb:getComputedStyle(bulb).animationPlayState,bg:getComputedStyle(bg,'::before').animationPlayState,before:getComputedStyle(probe,'::before').animationPlayState,after:getComputedStyle(probe,'::after').animationPlayState};
      probe.remove();style.remove();return r;
    });
    await pg.evaluate(()=>window.__setVis('hidden'));
    const h=await read();
    ok('BATTERY: '+label+' hidden state pauses CSS animations and pseudo-elements',h.hidden&&[h.bulb,h.bg,h.before,h.after].every(x=>x==='paused'),JSON.stringify(h));
    await pg.evaluate(()=>window.__setVis('visible'));
    const v=await read();
    ok('BATTERY: '+label+' visible state resumes CSS animations',!v.hidden&&[v.bulb,v.bg,v.before,v.after].every(x=>x==='running'),JSON.stringify(v));
  }
  await animations(p,'index');

  await p.locator('#btnInfo').tap();
  await p.waitForTimeout(750);
  ok('BATTERY: embedded leaderboard uses 60 second polling',await timers(p,60000)===1);
  await cycle(p,'board','embedded leaderboard',60000);
  await p.locator('#btnBackToCard').tap();
  await p.waitForTimeout(750);

  const lb=await open();
  await lb.goto(lbUrl);
  await lb.waitForSelector('.lb-row');
  ok('BATTERY: standalone leaderboard uses 60 second polling',await timers(lb,60000)===1);
  await cycle(lb,'board','standalone leaderboard',60000);
  await animations(lb,'leaderboard');

  // Initial hidden loads and unsubscribe cleanup
  for(const kind of ['card','leaderboard']){
    const h=await open({hidden:true});
    await h.goto(kind==='card'?cardUrl('?syncMs=200'):lbUrl);
    await h.waitForTimeout(700);
    const initial=await h.evaluate(()=>({hidden:document.body.classList.contains('page-hidden'),card:window.__count('card'),board:window.__count('board'),timers:Object.values(window.__bt.active).filter(x=>x===200||x===60000).length}));
    ok('BATTERY: '+kind+' loaded hidden starts with polling and animations paused',initial.hidden&&initial.card===0&&initial.board===0&&initial.timers===0,JSON.stringify(initial));
    await h.evaluate(()=>window.__setVis('visible'));
    const k=kind==='card'?'card':'board';
    let got=false;
    try{await h.waitForFunction(k=>window.__count(k)>0,k,{timeout:3000});got=true}catch(e){}
    ok('BATTERY: '+kind+' loaded hidden polls after becoming visible',got&&!(await h.evaluate(()=>document.body.classList.contains('page-hidden'))));
    await h.context().close();
  }

  const cleanup=await p.evaluate(async()=>{
    const listeners=new Set();
    const add=document.addEventListener.bind(document),remove=document.removeEventListener.bind(document);
    document.addEventListener=function(t,f,...rest){if(t==='visibilitychange')listeners.add(f);return add(t,f,...rest)};
    document.removeEventListener=function(t,f,...rest){if(t==='visibilitychange')listeners.delete(f);return remove(t,f,...rest)};
    try{
      const B=window.BingoBoard,c=window.__bingo.card;
      const a=B.subscribeCardState(c,true,c.wt,()=>{},{intervalMs:250});
      const z=B.subscribe(c.event,true,()=>{},{intervalMs:250});
      const added=listeners.size;
      a();z();
      const remaining=listeners.size;
      const timers=Object.values(window.__bt.active).filter(x=>x===250).length;
      return {added,remaining,timers};
    }finally{delete document.addEventListener;delete document.removeEventListener}
  });
  ok('BATTERY: unsubscribe removes card and leaderboard visibility listeners and timers',cleanup.added===2&&cleanup.remaining===0&&cleanup.timers===0,JSON.stringify(cleanup));

  // Flip visibility and uninterrupted audio
  await loadCard(p,'?syncMs=1000');
  const faces=pg=>pg.evaluate(()=>{
    const f=document.querySelector('#cardFront'),bk=document.querySelector('#cardBack'),a=document.querySelector('#radioAudio');
    return {front:getComputedStyle(f).visibility,back:getComputedStyle(bk).visibility,frontOpacity:getComputedStyle(f).opacity,backOpacity:getComputedStyle(bk).opacity,flipping:document.querySelector('#flipScene').classList.contains('flipping'),audioOutside:!!a&&!a.closest('#flipScene')&&a.parentElement===document.body};
  });
  let f=await faces(p);
  ok('BATTERY: initial card shows front and hides back',f.front==='visible'&&f.back==='hidden',JSON.stringify(f));

  const rate=8000,n=rate*20,buf=Buffer.alloc(44+n*2);
  buf.write('RIFF',0);buf.writeUInt32LE(36+n*2,4);buf.write('WAVE',8);buf.write('fmt ',12);buf.writeUInt32LE(16,16);buf.writeUInt16LE(1,20);buf.writeUInt16LE(1,22);buf.writeUInt32LE(rate,24);buf.writeUInt32LE(rate*2,28);buf.writeUInt16LE(2,32);buf.writeUInt16LE(16,34);buf.write('data',36);buf.writeUInt32LE(n*2,40);
  await p.route('**/__battery_audio.wav',route=>route.fulfill({status:200,contentType:'audio/wav',body:buf}));
  await p.evaluate(async()=>{
    const a=document.querySelector('#radioAudio');
    window.__batteryAudio=a;window.__batteryAudioEvents=[];
    for(const t of ['pause','emptied','abort'])a.addEventListener(t,()=>window.__batteryAudioEvents.push(t));
    a.muted=true;a.src='/__battery_audio.wav';await a.play();
  });

  await p.locator('#btnInfo').tap();
  f=await faces(p);
  ok('BATTERY: flipping to back immediately shows both faces',f.front==='visible'&&f.back==='visible'&&f.flipping,JSON.stringify(f));
  await p.waitForTimeout(250);
  f=await faces(p);
  ok('BATTERY: both faces remain visible during flip to back',f.front==='visible'&&f.back==='visible',JSON.stringify(f));
  await p.waitForTimeout(500);
  f=await faces(p);
  ok('BATTERY: completed flip to back hides front',f.front==='hidden'&&f.back==='visible'&&!f.flipping,JSON.stringify(f));

  await p.locator('#btnBackToCard').tap();
  f=await faces(p);
  ok('BATTERY: flipping to front immediately shows both faces',f.front==='visible'&&f.back==='visible'&&f.flipping,JSON.stringify(f));
  await p.waitForTimeout(750);
  f=await faces(p);
  ok('BATTERY: completed flip to front hides back',f.front==='visible'&&f.back==='hidden'&&!f.flipping,JSON.stringify(f));

  await p.evaluate(()=>window.__bingo.setCardFlipped(true));
  await p.waitForTimeout(400);
  await p.evaluate(()=>window.__bingo.setCardFlipped(false));
  await p.waitForTimeout(350);
  f=await faces(p);
  ok('BATTERY: rapid double-flip keeps both faces visible until the latest transition ends',f.front==='visible'&&f.back==='visible',JSON.stringify(f));
  await p.waitForTimeout(450);
  f=await faces(p);
  ok('BATTERY: rapid double-flip leaves front visible and back hidden',f.front==='visible'&&f.back==='hidden',JSON.stringify(f));

  await p.evaluate(()=>{window.__bingo.setCardFlipped(true);window.__bingo.setCardFlipped(false);window.__bingo.setCardFlipped(true)});
  await p.waitForTimeout(750);
  f=await faces(p);
  ok('BATTERY: rapid triple-flip leaves back visible and front hidden',f.front==='hidden'&&f.back==='visible',JSON.stringify(f));

  const audio=await p.evaluate(()=>{
    const a=document.querySelector('#radioAudio');
    window.__setVis('hidden');window.__setVis('visible');
    return {same:a===window.__batteryAudio,outside:!a.closest('#flipScene')&&a.parentElement===document.body,paused:a.paused,time:a.currentTime,events:window.__batteryAudioEvents,src:a.getAttribute('src')};
  });
  ok('BATTERY: radio audio stays outside flip container and keeps playing across flips and visibility changes',audio.same&&audio.outside&&!audio.paused&&audio.time>0&&audio.events.length===0&&audio.src==='/__battery_audio.wav',JSON.stringify(audio));

  await p.evaluate(()=>{window.__bingo.setCardFlipped(false);window.__bingo.setCardFlipped(true);location.hash=''});
  await p.waitForSelector('#genGate.on, #gen.on');
  ok('BATTERY: leaving card removes embedded leaderboard polling timer',await timers(p,60000)===0);
  await p.evaluate(f=>{location.hash=f+'&qtest=1'},frag);
  await p.waitForSelector('#card.on');
  await p.waitForTimeout(750);
  f=await faces(p);
  ok('BATTERY: navigating away mid-flip resets to a visible front',f.front==='visible'&&f.back==='hidden'&&!f.flipping,JSON.stringify(f));

  const r=await open({reduced:true});
  await loadCard(r,'?syncMs=1000');
  s=await snow(r);
  ok('BATTERY: reduced motion still disables snow in every view',s.views.every(v=>v.n===0),JSON.stringify(s));
  f=await faces(r);
  ok('BATTERY: reduced motion starts with back hidden',f.front==='visible'&&f.back==='hidden',JSON.stringify(f));
  await r.evaluate(()=>window.__bingo.setCardFlipped(true));
  await r.waitForTimeout(100);
  f=await faces(r);
  ok('BATTERY: reduced-motion crossfade keeps both faces visible',f.front==='visible'&&f.back==='visible'&&+f.backOpacity>0&&+f.backOpacity<1,JSON.stringify(f));
  await r.waitForTimeout(250);
  f=await faces(r);
  ok('BATTERY: reduced-motion crossfade hides front after completing',f.front==='hidden'&&f.back==='visible'&&f.backOpacity==='1',JSON.stringify(f));
  await r.evaluate(()=>window.__bingo.setCardFlipped(false));
  await r.waitForTimeout(80);
  await r.evaluate(()=>window.__bingo.setCardFlipped(true));
  await r.waitForTimeout(80);
  await r.evaluate(()=>window.__bingo.setCardFlipped(false));
  await r.waitForTimeout(350);
  f=await faces(r);
  ok('BATTERY: reduced-motion rapid flips settle on visible front',f.front==='visible'&&f.back==='hidden'&&f.frontOpacity==='1',JSON.stringify(f));
 }catch(e){
   ok('BATTERY: e2e tests completed without exception',false,String(e&&e.stack||e));
 }finally{
   for(const c of contexts)await c.close().catch(()=>{});
   if(mock.server.closeAllConnections)mock.server.closeAllConnections();
   await mock.close();
 }
};
