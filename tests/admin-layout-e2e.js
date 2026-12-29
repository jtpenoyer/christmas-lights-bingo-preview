'use strict';
const assert=require('assert');
module.exports=async function adminLayoutE2E({b,ok,BASE,createBoardMock}){
 const mock=await createBoardMock();
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 const check=(name,fn)=>Promise.resolve().then(fn).then(()=>ok('ADMIN LAYOUT '+name,true),e=>ok('ADMIN LAYOUT '+name,false,e&&e.stack||String(e)));
 const FINAL='Jumps the DJ straight to the finale after two confirmations.';
 const LOCKED='Unlocks after the 3rd bingo (awards).';
 const key='0123456789abcdef0123456789abcdef';
 try{
  for(const [w,h] of [[390,844],[360,740]]){
   const ctx=await b.newContext({viewport:{width:w,height:h},deviceScaleFactor:2,isMobile:true,hasTouch:true,timezoneId:'America/Denver'});
   const tag=w+'x'+h,errs=[];
   try{
    await ctx.addInitScript(murl=>{let cfg;Object.defineProperty(window,'BOARD_CONFIG',{configurable:true,enumerable:true,get(){return cfg},set(v){cfg=Object.assign({},v||{},{provider:'supabase',supabaseUrl:'',supabaseAnonKey:'local',mockUrl:murl})}})},mock.url);
    const p=await ctx.newPage();
    p.on('pageerror',e=>errs.push(e.message));
    const open=async(ev,gated,id)=>{
     await p.goto('about:blank');await p.goto(BASE);
     await p.waitForFunction(()=>window.__bingo&&window.__bingo.cardFrag);
     const frag=await p.evaluate(async({ev,gated,id,key})=>{
       const B=window.BingoBoard,bingo=window.__bingo;
       const wt=B.mintWriteToken(),wtt=B.mintWriteToken(),at=B.mintWriteToken(),att=B.mintWriteToken();
       const c={id,event:ev,team:'Admin Host',goal:'line',theme:'sweater',free:true,items:bingo.DEFAULT_ITEMS.slice(0,24),ct:Date.now(),q:0,wt:wtt};
       const r=await B.postRegister({event:ev,adminCardId:id,adminToken:at,adminTokenTest:att,startGate:gated,cards:[{id,team:c.team,goal:c.goal,theme:c.theme,needed:5,marked:1,free:true,items:c.items,wt,wtTest:wtt}]},'mock');
       if(!r.ok)throw new Error('register failed');
       return bingo.cardFrag(c,wtt)+'&qtest=1&at='+att+'&stream='+encodeURIComponent('https://radio.example.invalid/stream.mp3')+'&sk='+key;
     },{ev,gated,id,key});
     await p.goto('about:blank');await p.goto(BASE+'?syncMs=1500#'+frag);
     await wait(900);
     await p.evaluate(()=>{document.querySelectorAll('.modal').forEach(m=>m.remove());window.__bingo.setCardFlipped(true)});
     await wait(1000);
     await p.evaluate(()=>document.querySelectorAll('.modal').forEach(m=>m.remove()));
     return frag;
    };
    const measure=()=>p.evaluate(()=>{
      const out={};
      for(const id of ['btnRadioToggle','adminSec','btnStartGame','startGameHint','btnFinale','finaleHint']){
       const e=document.getElementById(id),r=e.getBoundingClientRect(),cs=getComputedStyle(e);
       let textRect=null;
       if(id.endsWith('Hint')){
         const range=document.createRange();range.selectNodeContents(e);
         const rs=[...range.getClientRects()].filter(x=>x.width>0);
         textRect={left:Math.min(...rs.map(x=>x.left)),right:Math.max(...rs.map(x=>x.right)),top:Math.min(...rs.map(x=>x.top)),bottom:Math.max(...rs.map(x=>x.bottom))};
       }
       out[id]={x:r.x,y:r.y,right:r.right,bottom:r.bottom,w:r.width,h:r.height,visible:cs.display!=='none'&&cs.visibility!=='hidden'&&r.width>0,
        text:e.textContent.trim(),disabled:!!e.disabled,align:cs.textAlign,fontSize:parseFloat(cs.fontSize),bg:cs.backgroundImage+' '+cs.backgroundColor,
        next:e.nextElementSibling?e.nextElementSibling.id:null,textRect};
      }
      const sec=document.getElementById('adminSec');
      out.overflow=sec.scrollWidth-sec.clientWidth;
      return out;
    });
    const overlap=(a,c)=>Math.min(a.right,c.right)-Math.max(a.x,c.x)>1&&Math.min(a.bottom,c.bottom)-Math.max(a.y,c.y)>1;
    const verify=(m,started)=>{
      const radio=m.btnRadioToggle,start=m.btnStartGame,skip=m.btnFinale,sec=m.adminSec;
      assert(radio.visible&&start.visible&&skip.visible,JSON.stringify(m));
      assert.match(radio.text,/Radio Off — Tap to Listen/);
      for(const [name,btn] of [['Start',start],['Skip',skip]]){
        assert(Math.abs(btn.x-radio.x)<=1,name+' x '+btn.x+' vs radio '+radio.x);
        assert(Math.abs(btn.w-radio.w)<=1,name+' width '+btn.w+' vs radio '+radio.w);
        assert(Math.abs(btn.right-radio.right)<=1,name+' right '+btn.right+' vs radio '+radio.right);
      }
      assert(start.bottom<skip.y,'Start must be above Skip');
      for(const [bkey,hkey] of [['btnStartGame','startGameHint'],['btnFinale','finaleHint']]){
        const btn=m[bkey],hint=m[hkey];
        assert.equal(btn.next,hkey);
        assert(hint.visible);
        const gap=hint.y-btn.bottom;
        assert(gap>=0&&gap<=10,hkey+' gap '+gap);
        assert(Math.abs(hint.x-btn.x)<=1&&Math.abs(hint.textRect.left-btn.x)<=1,hkey+' not left aligned '+JSON.stringify({btn,hint}));
        assert(['left','start'].includes(hint.align));
        assert(hint.fontSize<start.fontSize,hkey+' should be smaller than button text');
        assert(hint.textRect.right<=btn.right+1,hkey+' text extends past button');
      }
      assert.equal(m.finaleHint.text,started?FINAL:LOCKED);
      assert.equal(m.btnFinale.disabled,!started);
      assert(Math.abs((m.startGameHint.y-start.bottom)-(m.finaleHint.y-skip.bottom))<=1,'helper spacing differs');
      if(started){
        assert.equal(start.text,'Game started ✓');
        assert(start.disabled);
        assert.match(m.startGameHint.text,/^Started at (?:[01][0-9]|2[0-3]):[0-5][0-9]$/);
      }else{
        assert.match(start.text,/Start the Game/);
        assert(!start.disabled);
        assert.equal(m.startGameHint.text,'Reveals every card at once. Confirm required.');
        assert(m.startGameHint.h<=m.startGameHint.fontSize*1.6,'Start helper should be one line');
      }
      const ids=['btnStartGame','startGameHint','btnFinale','finaleHint'];
      for(let i=0;i<ids.length;i++){
        const a=m[ids[i]];
        assert(a.x>=sec.x-1&&a.right<=sec.right+1&&a.y>=sec.y-1&&a.bottom<=sec.bottom+1,ids[i]+' outside admin section');
        for(let j=i+1;j<ids.length;j++)assert(!overlap(a,m[ids[j]]),ids[i]+' overlaps '+ids[j]);
      }
      assert(m.overflow<=1,'admin section has horizontal overflow');
      const groupGap=skip.y-m.startGameHint.bottom;
      assert(groupGap>=8&&groupGap<=20,'group spacing '+groupGap);
      assert(Math.abs(start.h-skip.h)<=3,'button heights differ: '+start.h+' / '+skip.h);
    };
    const shot=async name=>{
      await p.evaluate(()=>{
        const admin=document.getElementById('adminSec'),radio=document.querySelector('.backactions');
        const sc=radio.closest('.backscroll');
        if(sc)sc.scrollTop=0;
        const r=admin.getBoundingClientRect(),c=sc&&sc.getBoundingClientRect();
        if(sc&&c&&r.bottom>c.bottom)sc.scrollTop+=r.bottom-c.bottom+8;
      });
      await wait(200);
      await p.screenshot({path:'/workspace/christmas-bingo/screenshots-review/'+name});
    };
    const ev='Admin Layout '+w+' Christmas Lights';
    await open(ev,true,'ADML'+w);
    let before;
    await check(tag+' before start: full-width aligned buttons and helper lines',async()=>{before=await measure();verify(before,false)});
    if(w===390)await shot('admin-controls-before-390x844.png');
    require('./finale-fixtures.js').setMockBingos(mock.store,ev,true,3);
    await check(tag+' confirming start shows disabled full-width "Game started ✓"',async()=>{
      await p.locator('#btnStartGame').click();
      assert.match(await p.locator('.modal').last().innerText(),/Start the game for every team now\?/);
      await p.locator('#btnStartConfirm').click();
      await p.waitForFunction(()=>document.getElementById('btnStartGame').textContent==='Game started ✓',null,{timeout:5000});
      await wait(300);
      await p.waitForFunction(()=>!document.getElementById('btnFinale').disabled,null,{timeout:5000});
      const after=await measure();verify(after,true);
      assert(before&&after.btnStartGame.bg!==before.btnStartGame.bg,'disabled button should look different');
      const c=mock.store.controls().find(x=>x.event===ev&&x.test);
      const expected='Started at '+new Date(c.startedAt).toLocaleTimeString('en-GB',{timeZone:'America/Denver',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
      assert.equal(after.startGameHint.text,expected);
    });
    if(w===390){await wait(3300);await shot('admin-controls-after-390x844.png')}
    await check(tag+' Skip to Finale still requires two confirmations',async()=>{
      await p.locator('#btnFinale').click();
      await p.locator('#btnFinaleNext').click();
      await p.locator('#btnFinaleConfirm').waitFor({state:'visible'});
      await p.locator('.modal [data-act="no"]').last().click();
      assert(!mock.store.controls().find(x=>x.event===ev&&x.test).skipAt);
    });
    await check(tag+' ungated admin card hides Start; player card hides admin controls',async()=>{
      const ungated='Admin Layout Ungated '+w+' Christmas Lights';
      const frag=await open(ungated,false,'ADMU'+w);
      assert.equal(await p.locator('#finaleHint').textContent(),LOCKED);
      require('./finale-fixtures.js').setMockBingos(mock.store,ungated,true,3);
      await p.waitForFunction(()=>!document.getElementById('btnFinale').disabled,null,{timeout:5000});
      assert.equal(await p.locator('#btnStartGame').isVisible(),false);
      assert.equal(await p.locator('#startGameHint').isVisible(),false);
      assert.equal(await p.locator('#btnFinale').isVisible(),true);
      assert.equal(await p.locator('#finaleHint').textContent(),FINAL);
      const m=await measure();
      assert(Math.abs(m.btnFinale.x-m.btnRadioToggle.x)<=1&&Math.abs(m.btnFinale.w-m.btnRadioToggle.w)<=1);
      await p.goto('about:blank');
      await p.goto(BASE+'#'+frag.replace(/&at=[0-9a-f]+/,''));
      await wait(800);
      assert.equal(await p.locator('#adminSec').isVisible(),false);
      assert.equal(await p.locator('#btnStartGame').isVisible(),false);
      assert.equal(await p.locator('#btnFinale').isVisible(),false);
      assert.deepEqual(errs,[]);
    });
   }catch(e){ok('ADMIN LAYOUT '+tag+' completed',false,e&&e.stack||String(e))}
   finally{await ctx.close().catch(()=>{})}
  }
 }finally{await mock.close()}
};
