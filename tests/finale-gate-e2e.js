'use strict';
const assert=require('assert');
const {setMockBingos}=require('./finale-fixtures.js');
module.exports=async function finaleGateE2E({b,ok,BASE,createBoardMock}){
 const mock=await createBoardMock();
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 const check=(name,fn)=>Promise.resolve().then(fn).then(()=>ok('FINALE GATE '+name,true),e=>ok('FINALE GATE '+name,false,e&&e.stack||String(e)));
 const LOCKED='Unlocks after the 3rd bingo (awards).';
 const READY='Jumps the DJ straight to the finale after two confirmations.';
 const OUTSIDE='Skip to Finale only works during awards.';
 let ctx;
 try{
  ctx=await b.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true});
  await ctx.addInitScript(murl=>{let cfg;Object.defineProperty(window,'BOARD_CONFIG',{configurable:true,enumerable:true,get(){return cfg},set(v){cfg=Object.assign({},v||{},{provider:'supabase',supabaseUrl:'',supabaseAnonKey:'local',mockUrl:murl})}})},mock.url);
  let mode='normal',failed=0,slow=0;
  await ctx.route('**/event_control_status**',async route=>{
   if(mode==='fail'){failed++;return route.fulfill({status:500,headers:{'Access-Control-Allow-Origin':'*'},contentType:'application/json',body:'{"message":"forced"}'})}
   if(mode==='slow'){slow++;await wait(1500)}
   try{await route.continue()}catch(e){}
  });
  const p=await ctx.newPage(),errs=[];
  p.on('pageerror',e=>errs.push(e.message));p.on('dialog',d=>d.accept());
  const make=async(ev,gated)=>{
   await p.goto('about:blank');await p.goto(BASE);
   await p.waitForFunction(()=>window.__bingo&&window.__bingo.cardFrag);
   return p.evaluate(async({ev,gated,BASE})=>{
    const B=window.BingoBoard,bingo=window.__bingo;
    const id='FINADM',wt=B.mintWriteToken(),wtt=B.mintWriteToken(),at=B.mintWriteToken(),att=B.mintWriteToken();
    const c={id,event:ev,team:'Admin Host',goal:'line',theme:'sweater',free:true,items:bingo.DEFAULT_ITEMS.slice(0,24),ct:Date.now(),q:0};
    const r=await B.postRegister({event:ev,adminCardId:id,adminToken:at,adminTokenTest:att,startGate:gated,cards:[{id,team:c.team,goal:c.goal,theme:c.theme,needed:5,marked:1,free:true,items:c.items,wt,wtTest:wtt}]},'mock');
    if(!r.ok)throw new Error('register failed');
    return {test:BASE+'?syncMs=500#'+bingo.cardFrag(c,wtt)+'&qtest=1&at='+att+(gated?'&g=1':''),
      live:BASE+'?syncMs=500#'+bingo.cardFrag(c,wt)+'&at='+at+(gated?'&g=1':'')};
   },{ev,gated,BASE});
  };
  const open=async url=>{
   await p.goto('about:blank');await p.goto(url);
   await p.waitForFunction(()=>window.__bingo&&window.__bingo.card);
   await wait(1000);
   await p.evaluate(()=>{document.querySelectorAll('.modal').forEach(m=>m.remove());window.__bingo.setCardFlipped(true)});
   await wait(700);
   await p.evaluate(()=>document.querySelectorAll('.modal').forEach(m=>m.remove()));
  };
  const state=()=>p.evaluate(()=>{
   const s=document.getElementById('btnFinale'),r=document.getElementById('btnRadioToggle'),h=document.getElementById('finaleHint');
   const a=s.getBoundingClientRect(),c=r.getBoundingClientRect(),d=h.getBoundingClientRect();
   return {visible:a.width>0&&a.height>0&&getComputedStyle(s).display!=='none',disabled:s.disabled,text:s.textContent.trim(),hint:h.textContent.trim(),
    x:a.x,w:a.width,rx:c.x,rw:c.width,hy:d.top,bottom:a.bottom};
  });
  const expect=async enabled=>{
   await p.waitForFunction(({enabled,h})=>{const b=document.getElementById('btnFinale');return b&&b.disabled===!enabled&&document.getElementById('finaleHint').textContent.trim()===h},{enabled,h:enabled?READY:LOCKED},{timeout:5000});
   const s=await state();
   assert(s.visible,JSON.stringify(s));
   assert(Math.abs(s.x-s.rx)<=1&&Math.abs(s.w-s.rw)<=1,'Skip button must remain full width: '+JSON.stringify(s));
   assert(s.hy>=s.bottom-1,'helper must be below button');
   return s;
  };
  const shot=async name=>{
   await p.evaluate(()=>{
    document.querySelectorAll('.modal').forEach(m=>m.remove());
    const admin=document.getElementById('adminSec'),sc=document.getElementById('backScroll');
    sc.scrollTop=0;
    const a=admin.getBoundingClientRect(),c=sc.getBoundingClientRect();
    if(a.bottom>c.bottom)sc.scrollTop+=a.bottom-c.bottom+8;
   });
   await wait(200);
   await p.screenshot({path:'/workspace/christmas-bingo/screenshots-review/'+name});
  };
  const ev='Finale Gate Christmas Lights';
  const links=await make(ev,true);
  await open(links.test);

  await check('0 bingos: Skip to Finale is visible, full width and disabled',async()=>{
   await expect(false);
   await p.locator('#btnFinale').dispatchEvent('click');
   assert.equal(await p.locator('#btnFinaleNext').count(),0);
  });

  await check('3 bingos still leave Skip to Finale disabled before the starting gun',async()=>{
   setMockBingos(mock.store,ev,true,3);
   await wait(1300);
   await expect(false);
   setMockBingos(mock.store,ev,true,0);
   await wait(1100);
  });
  await check('starting the game with fewer than 3 bingos keeps Skip disabled',async()=>{
   await p.locator('#btnStartGame').click();
   await p.locator('#btnStartConfirm').click();
   await p.waitForFunction(()=>document.getElementById('btnStartGame').textContent==='Game started ✓',null,{timeout:5000});
   await wait(700);
   await expect(false);
  });
  for(const n of [1,2]){
   await check(n+' bingo'+(n===1?'':'s')+': Skip to Finale remains disabled',async()=>{
    setMockBingos(mock.store,ev,true,n);
    await wait(1300);
    await expect(false);
    assert.equal(mock.store.controlStatus(ev,true)[0].bingo_count,n);
   });
  }
  await check('an unlocked-in completed card does not count as a recorded bingo',async()=>{
   const admin=mock.store._rows.find(r=>r.event===ev&&r.test&&r.id==='FINADM');
   admin.needed=0;
   await wait(1100);
   assert.equal(mock.store.controlStatus(ev,true)[0].bingo_count,2);
   await expect(false);
   admin.needed=5;
  });
  await wait(3500);
  await shot('finale-disabled-390x844.png');

  const watch=()=>p.evaluate(()=>{
   if(window.__fg)window.__fg.mo.disconnect();
   const b=document.getElementById('btnFinale');
   window.__fg={b,changes:0};
   const mo=new MutationObserver(rs=>{window.__fg.changes+=rs.length});
   mo.observe(document.getElementById('finaleGroup'),{subtree:true,childList:true,attributes:true,characterData:true});
   window.__fg.mo=mo;
   window.__fgBase=document.getElementById('finaleGroup').outerHTML;
  });
  const changes=()=>p.evaluate(()=>window.__fg.changes);
  // Admin section or other code should not rewrite the finale controls on unchanged polls.

  await check('failed and slow polls keep the disabled state without rewriting it',async()=>{
   await watch();
   mode='fail';const f=failed;await wait(1300);assert(failed>f);await expect(false);
   mode='slow';const s=slow;await wait(700);assert(slow>s);await expect(false);
   mode='normal';await wait(1800);await expect(false);
   assert.equal(await changes(),0,'finale controls changed during unchanged disabled polls');
   assert(await p.evaluate(()=>window.__fg.b===document.getElementById('btnFinale')));
  });

  await check('3 bingos unlock Skip to Finale on the existing poll',async()=>{
   setMockBingos(mock.store,ev,true,3);
   await expect(true);
   assert.equal(mock.store.controlStatus(ev,true)[0].bingo_count,3);
  });
  await shot('finale-enabled-390x844.png');

  await check('failed and slow polls keep the enabled state without rewriting it',async()=>{
   await watch();
   mode='fail';const f=failed;await wait(1300);assert(failed>f);await expect(true);
   mode='slow';const s=slow;await wait(700);assert(slow>s);await expect(true);
   mode='normal';await wait(1800);await expect(true);
   assert.equal(await changes(),0,'finale controls changed during unchanged enabled polls');
   assert(await p.evaluate(()=>window.__fg.b===document.getElementById('btnFinale')));
  });

  await check('reopening seeds Skip to Finale from the cached state before the server answers',async()=>{
   mode='slow';
   await p.goto('about:blank');await p.goto(links.test);
   await p.waitForFunction(()=>window.__bingo&&window.__bingo.card);
   await wait(100);
   const s=await state();
   assert.equal(s.disabled,false,JSON.stringify(s));
   assert.equal(s.hint,READY);
   mode='normal';await wait(1800);
   await p.evaluate(()=>{document.querySelectorAll('.modal').forEach(m=>m.remove());window.__bingo.setCardFlipped(true)});
   await wait(600);
  });

  await check('live and test bingos are separate in both directions',async()=>{
   const startLive=()=>{const c=mock.store.controls().find(c=>c.event===ev&&!c.test);c.startedAt=new Date().toISOString();c.startSeq=1};
   startLive();
   await open(links.live);
   assert.equal(mock.store.controlStatus(ev,false)[0].bingo_count,0);
   await expect(false); // three test bingos do not unlock live
   setMockBingos(mock.store,ev,true,0);
   setMockBingos(mock.store,ev,false,3);
   await expect(true);
   await open(links.test);
   assert.equal(mock.store.controlStatus(ev,true)[0].bingo_count,0);
   await expect(false); // three live bingos do not unlock test
   setMockBingos(mock.store,ev,false,0);
   setMockBingos(mock.store,ev,true,3);
   await expect(true);
  });

  await check('confirmation dialogs use neutral DJ wording and mention awards',async()=>{
   await p.locator('#btnFinale').click();
   const one=await p.locator('.modal').last().innerText();
   assert.match(one,/the DJ/);assert.match(one,/only works during awards/);assert.doesNotMatch(one,/DJ Santa|right away|immediately/);
   await p.locator('#btnFinaleNext').click();
   const two=await p.locator('.modal').last().innerText();
   assert.match(two,/the DJ/);assert.match(two,/only works during awards/);assert.doesNotMatch(two,/DJ Santa|right away|immediately/);
   await p.locator('#btnFinaleConfirm').click();
   await p.waitForFunction(()=>/Finale Triggered/.test(document.getElementById('btnFinale').textContent),null,{timeout:5000});
   const t=await p.locator('#toast').textContent();
   assert.match(t,/The DJ will skip to the finale during awards/);
   assert.doesNotMatch(t,/DJ Santa/);
  });

  await check('ignored DJ acknowledgement shows that skipping only works during awards',async()=>{
   const c=mock.store.controls().find(c=>c.event===ev&&c.test);
   assert(c.skipAt);
   c.skipAck='status=ignored';
   await p.waitForFunction(msg=>document.getElementById('finaleHint').textContent.trim()===msg,OUTSIDE,{timeout:5000});
   assert.equal(await p.locator('#toast').textContent(),OUTSIDE);
   const s=await state();assert(s.visible&&s.disabled);
  });

  await check('server rejection when bingos disappear shows the awards-only message',async()=>{
   const ev2='Finale Reject Christmas Lights';
   const l2=await make(ev2,false);
   setMockBingos(mock.store,ev2,true,3);
   await open(l2.test);
   await expect(true);
   await p.locator('#btnFinale').click();
   await p.locator('#btnFinaleNext').click();
   setMockBingos(mock.store,ev2,true,2);
   // Hold status reads so the client still believes the button is enabled.
   mode='fail';
   await p.locator('#btnFinaleConfirm').click();
   await p.waitForFunction(msg=>document.getElementById('toast').textContent===msg,OUTSIDE,{timeout:5000});
   assert(!mock.store.controls().find(c=>c.event===ev2&&c.test).skipAt);
   mode='normal';
   await expect(false);
  });
  await check('no page errors',()=>assert.deepEqual(errs,[]));
 }catch(e){ok('FINALE GATE suite completed',false,e&&e.stack||String(e))}
 finally{if(ctx)await ctx.close().catch(()=>{});await mock.close()}
};
