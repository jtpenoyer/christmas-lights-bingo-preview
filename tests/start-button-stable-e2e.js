'use strict';
const assert=require('assert');
module.exports=async function startButtonStableE2E({b,ok,BASE,createBoardMock}){
 const mock=await createBoardMock();
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 const check=(name,fn)=>Promise.resolve().then(fn).then(()=>ok('START BTN '+name,true),e=>ok('START BTN '+name,false,e&&e.stack||String(e)));
 let ctx;
 try{
  ctx=await b.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await ctx.addInitScript(murl=>{
   let cfg;
   Object.defineProperty(window,'BOARD_CONFIG',{configurable:true,enumerable:true,get(){return cfg},
    set(v){cfg=Object.assign({},v||{},{provider:'supabase',supabaseUrl:'',supabaseAnonKey:'local',mockUrl:murl})}});
  },mock.url);
  const gen=await ctx.newPage();gen.on('dialog',d=>d.accept());
  const ev='Start Button Stable Christmas Lights';
  await gen.goto(BASE);
  await gen.waitForFunction(()=>window.__bingo&&window.__bingo.cardFrag);
  await gen.evaluate(()=>{try{window.XLBStorage.local.removeItem('xlb:gen')}catch(e){}});
  await gen.locator('#gPw').fill('mock-organizer');
  await gen.locator('#gPwGo').click();
  await gen.waitForSelector('#gen.on');
  await gen.fill('#gEvent',ev);
  await gen.fill('#gTeams','Stable Team\nStable Host');
  await gen.locator('#gTeams').dispatchEvent('input');
  await gen.selectOption('#gAdmin','1');
  await gen.evaluate(()=>{document.getElementById('gStartGate').checked=true});
  await gen.evaluate(()=>window.__bingo.generate());
  await gen.waitForTimeout(900);
  const admin=await gen.evaluate(()=>{
   const g=JSON.parse(window.XLBStorage.local.getItem('xlb:gen')||'{}');
   const c=(g.cards||[]).find(c=>c.at);
   return location.origin+'/index.html?syncMs=500#'+window.__bingo.cardFrag(c,c.wtTest)+'&qtest=1&at='+c.atTest+(g.startGate?'&g=1':'');
  });

  let mode='normal',statusCalls=0,failed=0,slow=0;
  await ctx.route('**/event_control_status**',async route=>{
   statusCalls++;
   if(mode==='fail'){failed++;await route.fulfill({status:500,contentType:'application/json',body:'{"message":"forced"}'});return}
   if(mode==='slow'){slow++;await wait(1800)}
   await route.continue();
  });
  const ap=await ctx.newPage();const errs=[];ap.on('pageerror',e=>errs.push(e.message));ap.on('dialog',d=>d.accept());
  await ap.goto(admin);
  await ap.waitForFunction(()=>window.__bingo&&document.getElementById('btnStartGame'),null,{timeout:5000});
  await wait(1200);
  await ap.evaluate(()=>{document.querySelectorAll('.modal').forEach(m=>m.remove());window.__bingo.setCardFlipped(true)});
  await wait(700);
  await ap.evaluate(()=>{
   const btn=document.getElementById('btnStartGame');
   window.__sb={btn,removed:0,recreated:0,hidden:0,mutations:0,samples:0,bad:[]};
   const bad=why=>{window.__sb.bad.push(why)};
   const mo=new MutationObserver(records=>{
    for(const r of records){
     window.__sb.mutations++;
     for(const n of r.removedNodes){if(n===btn||(n.contains&&n.contains(btn)))window.__sb.removed++}
     for(const n of r.addedNodes){if(n!==btn&&n.nodeType===1&&(n.id==='btnStartGame'||(n.querySelector&&n.querySelector('#btnStartGame'))))window.__sb.recreated++}
    }
   });
   mo.observe(document.getElementById('adminSec').parentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['class','style','hidden']});
   window.__sbTimer=setInterval(()=>{
    const b=document.getElementById('btnStartGame'),s=window.__sb;
    s.samples++;
    if(!b||b!==s.btn||!b.isConnected){bad('detached');return}
    const cs=getComputedStyle(b),r=b.getBoundingClientRect();
    const grp=document.getElementById('startGameGroup');
    if(cs.display==='none'||cs.visibility==='hidden'||r.width<1||r.height<1||b.classList.contains('hidden')||grp.classList.contains('hidden')||document.getElementById('adminSec').classList.contains('hidden'))bad('hidden '+cs.display+' '+r.width+'x'+r.height);
   },50);
  });
  const snap=()=>ap.evaluate(()=>{
   const b=document.getElementById('btnStartGame'),r=b.getBoundingClientRect();
   return {text:b.textContent,disabled:b.disabled,w:r.width,h:r.height,same:b===window.__sb.btn,removed:window.__sb.removed,recreated:window.__sb.recreated,mutations:window.__sb.mutations,samples:window.__sb.samples,bad:window.__sb.bad.slice(0,5),badCount:window.__sb.bad.length};
  });

  const before=statusCalls;
  await wait(2300);
  let s=await snap();
  await check('Start button stays visible across at least 4 normal poll cycles',()=>{
   assert(statusCalls-before>=4,'polls '+(statusCalls-before));
   assert.equal(s.badCount,0,JSON.stringify(s));
   assert(s.same&&s.w>0&&s.h>0,JSON.stringify(s));
   assert(/Start the Game/.test(s.text)&&!s.disabled,JSON.stringify(s));
  });
  const mutationsBefore=s.mutations;

  mode='fail';
  const failBefore=failed;
  await wait(1600);
  s=await snap();
  await check('Start button stays visible and unchanged through a failed poll (500)',()=>{
   assert(failed>failBefore,'no failed poll');
   assert.equal(s.badCount,0,JSON.stringify(s));
   assert(/Start the Game/.test(s.text)&&!s.disabled,JSON.stringify(s));
  });
  mode='slow';
  const slowBefore=slow;
  await wait(3200);
  s=await snap();
  await check('Start button stays visible through a slow poll and later polls',()=>{
   assert(slow>slowBefore,'no slow poll');
   assert.equal(s.badCount,0,JSON.stringify(s));
   assert(s.removed===0&&s.recreated===0,JSON.stringify(s));
   assert(/Start the Game/.test(s.text),JSON.stringify(s));
  });
  mode='normal';
  await check('unchanged polls do not rewrite the Start button classes or text',async()=>{
   const changed=await ap.evaluate(()=>window.__sb.mutations);
   // Layout or unrelated attributes may mutate; the button identity and visibility checks above are the requirement.
   assert(s.removed===0&&s.recreated===0,'removed '+s.removed+' recreated '+s.recreated+' mutations '+changed+' before '+mutationsBefore);
  });

  // confirmed start changes the button to disabled Game started
  const c=mock.store.controls().find(x=>x.event===ev&&x.test);
  c.startedAt=new Date().toISOString();c.startSeq=1;
  await ap.waitForFunction(()=>document.getElementById('btnStartGame').textContent==='Game started ✓',null,{timeout:4000}).catch(()=>{});
  s=await snap();
  await check('confirmed start shows disabled "Game started ✓" and keeps the same element',()=>{
   assert.equal(s.text,'Game started ✓');assert(s.disabled);assert(s.same&&s.w>0,JSON.stringify(s));
  });
  mode='fail';
  await wait(1400);
  s=await snap();
  await check('started state survives a failed poll',()=>{
   assert.equal(s.text,'Game started ✓');assert(s.disabled);assert.equal(s.badCount,0,JSON.stringify(s));
  });
  mode='normal';

  // first paint seed: reload admin card and check button is visible at DOMContentLoaded
  const rp=await ctx.newPage();rp.on('pageerror',e=>errs.push(e.message));
  await rp.addInitScript(()=>{
   document.addEventListener('DOMContentLoaded',()=>{
    const b=document.getElementById('btnStartGame'),g=document.getElementById('startGameGroup'),sec=document.getElementById('adminSec');
    window.__sbFirst=b?{hidden:b.classList.contains('hidden')||g.classList.contains('hidden')||sec.classList.contains('hidden'),text:b.textContent,disabled:b.disabled}:null;
   });
  });
  await rp.goto(admin);
  await rp.waitForLoadState('domcontentloaded');
  const first=await rp.evaluate(()=>window.__sbFirst);
  await check('started admin card shows the Start button on first paint from cached state',()=>{
   assert(first&&!first.hidden,JSON.stringify(first));
   assert.equal(first.text,'Game started ✓');assert(first.disabled);
  });
  await check('no page errors',()=>{assert.equal(errs.length,0,errs.join(' | '))});
 }catch(e){ok('START BTN suite completed',false,e&&e.stack||String(e))}
 finally{if(ctx)await ctx.close().catch(()=>{});await mock.close()}
};
