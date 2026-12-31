'use strict';
const assert=require('assert');
module.exports=async function startGatePaintE2E({b,ok,BASE,createBoardMock}){
 const mock=await createBoardMock();
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 const check=(name,fn)=>Promise.resolve().then(fn).then(()=>ok('GATE PAINT '+name,true),e=>ok('GATE PAINT '+name,false,e&&e.stack||String(e)));
 let ctx;
 try{
  ctx=await b.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true,timezoneId:'America/Denver'});
  await ctx.addInitScript(murl=>{
   let cfg;
   Object.defineProperty(window,'BOARD_CONFIG',{configurable:true,enumerable:true,get(){return cfg},
    set(v){cfg=Object.assign({},v||{},{provider:'supabase',supabaseUrl:'',supabaseAnonKey:'local',mockUrl:murl})}});
  },mock.url);
  /* Record, from the very first DOM mutations, every moment grid labels are actually visible. */
  await ctx.addInitScript(()=>{
   window.__gp={samples:[],seenVisible:false,firstLabels:null,statusDone:false};
   const visible=el=>{
    if(!el)return false;
    const cs=getComputedStyle(el);
    if(cs.visibility==='hidden'||cs.display==='none'||+cs.opacity===0)return false;
    const r=el.getBoundingClientRect();
    return r.width>0&&r.height>0;
   };
   const sample=why=>{
    const grid=document.getElementById('grid');
    if(!grid)return;
    const labels=[...grid.querySelectorAll('.lbl')];
    if(!labels.length)return;
    if(window.__gp.firstLabels===null)window.__gp.firstLabels=performance.now();
    const shown=visible(grid)&&labels.some(visible);
    window.__gp.samples.push({why,t:performance.now(),shown,sg:document.documentElement.classList.contains('sg-wait')});
    if(shown)window.__gp.seenVisible=true;
   };
   window.__gpSample=sample;
   const mo=new MutationObserver(()=>sample('mutation'));
   mo.observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['class','style','hidden']});
   document.addEventListener('DOMContentLoaded',()=>sample('dcl'));
   document.addEventListener('readystatechange',()=>sample('ready'));
   addEventListener('load',()=>sample('load'));
   addEventListener('pageshow',()=>sample('pageshow'));
   const tick=()=>{sample('raf');if(performance.now()<20000)requestAnimationFrame(tick)};
   requestAnimationFrame(tick);
  });
  let delayStatus=0;
  await ctx.route('**/event_control_status**',async route=>{
   if(delayStatus)await wait(delayStatus);
   await route.continue();
  });

  const gen=await ctx.newPage();
  gen.on('dialog',d=>d.accept());
  const genEvent=async(ev,teams,admin,gate)=>{
   await gen.goto('about:blank');
   await gen.goto(BASE);
   await gen.waitForFunction(()=>window.__bingo&&window.__bingo.cardFrag);
   await gen.evaluate(()=>{try{window.XLBStorage.local.removeItem('xlb:gen')}catch(e){}});
   await gen.locator('#gPw').fill('mock-organizer');
   await gen.locator('#gPwGo').click();
   await gen.waitForSelector('#gen.on');
   await gen.fill('#gEvent',ev);
   await gen.fill('#gTeams',teams.join('\n'));
   await gen.locator('#gTeams').dispatchEvent('input');
   await gen.selectOption('#gAdmin',admin);
   await gen.evaluate(g=>{document.getElementById('gStartGate').checked=g},gate);
   await gen.evaluate(()=>window.__bingo.generate());
   await gen.waitForTimeout(900);
   return gen.evaluate(()=>{
    const g=JSON.parse(window.XLBStorage.local.getItem('xlb:gen')||'{}');
    return (g.cards||[]).map(c=>({id:c.id,team:c.team,admin:!!c.at,
      live:window.__bingo.linkFor(c),
      test:location.origin+'/index.html?syncMs=1500#'+window.__bingo.cardFrag(c,c.wtTest)+'&qtest=1'+(c.atTest?'&at='+c.atTest:'')+(g.startGate?'&g=1':''),
      legacyTest:location.origin+'/index.html?syncMs=1500#'+window.__bingo.cardFrag(c,c.wtTest)+'&qtest=1'+(c.atTest?'&at='+c.atTest:'')}));
   });
  };
  const gridState=p=>p.evaluate(()=>{
   const grid=document.getElementById('grid'),board=document.getElementById('board'),panel=document.getElementById('startWait');
   const cs=getComputedStyle(grid);
   return {visible:cs.visibility!=='hidden'&&cs.display!=='none',waiting:board.classList.contains('start-waiting'),
    sg:document.documentElement.classList.contains('sg-wait'),panelShown:getComputedStyle(panel).display!=='none',
    panelText:panel.innerText,labels:grid.querySelectorAll('.lbl').length,seen:window.__gp?window.__gp.seenVisible:null,
    samples:window.__gp?window.__gp.samples.length:0,tamperHidden:document.getElementById('tamperBanner').classList.contains('hidden')};
  });
  const shot=async(p,name)=>{
   await p.evaluate(()=>document.querySelectorAll('.modal').forEach(m=>m.remove()));
   await wait(250);
   await p.screenshot({path:'/workspace/christmas-bingo/screenshots-review/'+name});
  };

  const ev='Gate Paint Christmas Lights';
  const cards=await genEvent(ev,['Paint Team A','Paint Team B','Paint Host'],'2',true);
  const player=cards.find(c=>!c.admin),admin=cards.find(c=>c.admin);
  await check('newly generated gated links carry g=1 outside the signed payload',()=>{
   assert(player&&admin);
   for(const c of cards){assert(/[&#]g=1(?:&|$)/.test(c.live),c.live);assert(/&g=1(?:&|$)/.test(c.test),c.test)}
  });

  delayStatus=1500;
  const pp=await ctx.newPage();const errs=[];pp.on('pageerror',e=>errs.push(e.message));pp.on('dialog',d=>d.accept());
  await pp.goto(player.test);
  await pp.waitForFunction(()=>document.querySelectorAll('#grid .lbl').length>=24,null,{timeout:5000});
  await wait(900);
  let st=await gridState(pp);
  await check('gated player card never shows grid labels before the delayed status response',()=>{
   assert(st.samples>0,'no samples');
   assert.equal(st.seen,false,JSON.stringify(st));
   assert(!st.visible&&st.sg,JSON.stringify(st));
  });
  await wait(1400);
  st=await gridState(pp);
  await check('gated player card stays hidden and shows the waiting panel after status says not started',()=>{
   assert.equal(st.seen,false,JSON.stringify(st));
   assert(!st.visible&&st.waiting&&st.panelShown,JSON.stringify(st));
   assert(/Waiting for the starting gun/.test(st.panelText),st.panelText);
   assert(st.tamperHidden,'signature rejected');
  });

  const ap=await ctx.newPage();ap.on('pageerror',e=>errs.push(e.message));ap.on('dialog',d=>d.accept());
  await ap.goto(admin.test);
  await ap.waitForFunction(()=>document.querySelectorAll('#grid .lbl').length>=24,null,{timeout:5000});
  await wait(2400);
  await ap.evaluate(()=>document.querySelectorAll('.modal').forEach(m=>m.remove()));
  st=await gridState(ap);
  await check('gated admin card never shows grid labels before the start',()=>{
   assert.equal(st.seen,false,JSON.stringify(st));
   assert(!st.visible&&st.waiting&&st.panelShown,JSON.stringify(st));
   assert(/Waiting for the starting gun/.test(st.panelText),st.panelText);
   assert(st.tamperHidden,'signature rejected');
  });
  await shot(ap,'gate-admin-front-before-390x844.png');
  await ap.evaluate(()=>window.__bingo.setCardFlipped(true));
  await wait(800);
  const adminUi=await ap.evaluate(()=>{
   const vis=el=>{if(!el)return false;const r=el.getBoundingClientRect(),cs=getComputedStyle(el);return r.width>0&&r.height>0&&cs.visibility!=='hidden'&&cs.display!=='none'};
   const start=document.getElementById('btnStartGame'),fin=document.getElementById('btnFinale');
   return {start:vis(start),startDisabled:start.disabled,startText:start.textContent,finale:vis(fin),
    radio:vis(document.getElementById('btnRadioToggle')),menu:!!document.getElementById('btnMenu'),
    flipped:document.getElementById('card').classList.contains('flipped')||!!document.querySelector('.flip.flipped,#cardInner.flipped')};
  });
  await check('gated admin back keeps Start the Game, Skip to Finale and radio usable before the start',()=>{
   assert(adminUi.start&&!adminUi.startDisabled&&/Start the Game/.test(adminUi.startText),JSON.stringify(adminUi));
   assert(adminUi.finale&&adminUi.radio,JSON.stringify(adminUi));
  });
  await shot(ap,'gate-admin-back-before-390x844.png');
  await ap.evaluate(()=>window.__bingo.setCardFlipped(false));
  await wait(500);

  delayStatus=0;
  const legacyEv='Gate Paint Legacy Christmas Lights';
  const legacyCards=await genEvent(legacyEv,['Legacy Team','Legacy Host'],'1',false);
  const lp=await ctx.newPage();lp.on('pageerror',e=>errs.push(e.message));lp.on('dialog',d=>d.accept());
  const legacy=legacyCards.find(c=>!c.admin);
  await check('ungated generated links have no g=1 hint',()=>{assert(!/[&#]g=1(?:&|$)/.test(legacy.live),legacy.live)});
  delayStatus=1500;
  await lp.goto(legacy.legacyTest);
  await lp.waitForFunction(()=>document.querySelectorAll('#grid .lbl').length>=24,null,{timeout:5000});
  await wait(500);
  st=await gridState(lp);
  await check('legacy ungated link shows the grid promptly, before the delayed status response',()=>{
   assert(st.visible&&st.seen&&!st.waiting&&!st.sg,JSON.stringify(st));
  });

  // legacy gated link without hint: renders first, then hides once the server says gated and not started
  const legacyGated=player.legacyTest;
  const lgCtx=await b.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await lgCtx.addInitScript(murl=>{let cfg;Object.defineProperty(window,'BOARD_CONFIG',{configurable:true,enumerable:true,get(){return cfg},set(v){cfg=Object.assign({},v||{},{provider:'supabase',supabaseUrl:'',supabaseAnonKey:'local',mockUrl:murl})}})},mock.url);
  await lgCtx.route('**/event_control_status**',async route=>{await wait(1500);await route.continue()});
  const lg=await lgCtx.newPage();lg.on('pageerror',e=>errs.push(e.message));lg.on('dialog',d=>d.accept());
  await lg.goto(legacyGated);
  await lg.waitForFunction(()=>document.querySelectorAll('#grid .lbl').length>=24,null,{timeout:5000});
  await wait(400);
  const early=await gridState(lg);
  await wait(2200);
  const late=await gridState(lg);
  await check('legacy gated link without hint renders first, then hides after the server says not started',()=>{
   assert(early.visible,JSON.stringify(early));
   assert(!late.visible&&late.waiting,JSON.stringify(late));
  });
  await lgCtx.close();

  // bfcache-style restore of a not-started hinted card
  await pp.evaluate(()=>{
   window.__gp.seenVisible=false;
   const grid=document.getElementById('grid');
   window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
  });
  await wait(300);
  const restoredEarly=await gridState(pp);
  await wait(1800);
  st=await gridState(pp);
  await check('bfcache-style pageshow restore keeps a not-started card hidden',()=>{
   assert(!restoredEarly.visible&&!st.visible&&st.waiting,JSON.stringify({restoredEarly,st}));
   assert.equal(st.seen,false,'grid became visible during restore');
  });
  await pp.evaluate(()=>{
   window.__gp.seenVisible=false;
   Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>window.__vis||'visible'});
   Object.defineProperty(document,'hidden',{configurable:true,get:()=>window.__vis==='hidden'});
   window.__vis='hidden';document.dispatchEvent(new Event('visibilitychange'));
   window.__vis='visible';document.dispatchEvent(new Event('visibilitychange'));
  });
  await wait(2000);
  st=await gridState(pp);
  await check('tab resume keeps a not-started card hidden',()=>{
   assert(!st.visible&&st.waiting,JSON.stringify(st));
   assert.equal(st.seen,false,'grid became visible during resume');
  });

  // start flip
  delayStatus=0;
  await ap.evaluate(()=>window.__bingo.setCardFlipped(true));
  await wait(600);
  await ap.locator('#btnStartGame').click();
  await wait(250);
  await ap.locator('#btnStartConfirm').click();
  await ap.waitForFunction(()=>document.getElementById('btnStartGame').textContent==='Game started ✓',null,{timeout:5000});
  await pp.bringToFront();
  await pp.waitForFunction(()=>getComputedStyle(document.getElementById('grid')).visibility!=='hidden',null,{timeout:4000}).catch(()=>{});
  await ap.bringToFront();
  await ap.evaluate(()=>window.__bingo.setCardFlipped(false));
  await wait(400);
  const pst=await gridState(pp),ast=await gridState(ap);
  await check('start reveals player and admin grids within one poll',()=>{
   assert(pst.visible&&!pst.waiting&&!pst.sg,JSON.stringify(pst));
   assert(ast.visible&&!ast.waiting&&!ast.sg,JSON.stringify(ast));
  });

  // started card reopens instantly revealed from the per-event cache, even with status delayed
  delayStatus=1500;
  const rp=await ctx.newPage();rp.on('pageerror',e=>errs.push(e.message));rp.on('dialog',d=>d.accept());
  await rp.goto(player.test);
  await rp.waitForFunction(()=>document.querySelectorAll('#grid .lbl').length>=24,null,{timeout:5000});
  await wait(300);
  st=await gridState(rp);
  await check('started card reopens instantly revealed from the cached event state',()=>{
   assert(st.visible&&!st.waiting&&!st.sg,JSON.stringify(st));
  });
  await rp.close();

  // visibilitychange reveal for a fresh gated event
  delayStatus=0;
  const ev2='Gate Paint Vis Christmas Lights';
  const cards2=await genEvent(ev2,['Vis Paint','Vis Host'],'1',true);
  const vp=await ctx.newPage();vp.on('pageerror',e=>errs.push(e.message));vp.on('dialog',d=>d.accept());
  await vp.goto(cards2.find(c=>!c.admin).test.replace('syncMs=1500','syncMs=60000'));
  await wait(1600);
  await vp.evaluate(()=>document.querySelectorAll('.modal').forEach(m=>m.remove()));
  st=await gridState(vp);
  await check('fresh gated player starts hidden',()=>{assert(!st.visible&&st.waiting,JSON.stringify(st))});
  await vp.evaluate(()=>{Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>window.__vis||'visible'});Object.defineProperty(document,'hidden',{configurable:true,get:()=>window.__vis==='hidden'});window.__vis='hidden';document.dispatchEvent(new Event('visibilitychange'))});
  const c2=mock.store.controls().find(x=>x.event===ev2&&x.test);
  c2.startedAt=new Date().toISOString();c2.startSeq=1;
  await wait(250);
  const hiddenStill=await gridState(vp);
  await vp.evaluate(()=>{window.__vis='visible';document.dispatchEvent(new Event('visibilitychange'))});
  await vp.waitForFunction(()=>getComputedStyle(document.getElementById('grid')).visibility!=='hidden',null,{timeout:2500}).catch(()=>{});
  st=await gridState(vp);
  await check('visibilitychange reveals a started card immediately',()=>{
   assert(!hiddenStill.visible,JSON.stringify(hiddenStill));
   assert(st.visible&&!st.waiting,JSON.stringify(st));
  });
  await check('no page errors',()=>{assert.equal(errs.length,0,errs.join(' | '))});
 }catch(e){ok('GATE PAINT suite completed',false,e&&e.stack||String(e))}
 finally{if(ctx)await ctx.close().catch(()=>{});await mock.close()}
};
