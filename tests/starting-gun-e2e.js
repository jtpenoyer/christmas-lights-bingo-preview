
'use strict';
const assert=require('assert');
module.exports=async function startingGunE2E({b,ok,BASE,createBoardMock}){
 const mock=await createBoardMock();
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 const check=(name,fn)=>Promise.resolve().then(fn).then(()=>ok('START GUN '+name,true),e=>ok('START GUN '+name,false,e&&e.stack||String(e)));
 let ctx;
 try{
  ctx=await b.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await ctx.addInitScript(murl=>{
   let cfg;
   Object.defineProperty(window,'BOARD_CONFIG',{configurable:true,enumerable:true,get(){return cfg},
    set(v){cfg=Object.assign({},v||{},{provider:'supabase',supabaseUrl:'',supabaseAnonKey:'local',mockUrl:murl})}});
  },mock.url);
  const STREAM='http://127.0.0.1:8765/__sg_stream.wav';
  const rate=8000,n=rate*5,wav=Buffer.alloc(44+n*2);
  wav.write('RIFF',0);wav.writeUInt32LE(36+n*2,4);wav.write('WAVE',8);wav.write('fmt ',12);
  wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);
  wav.writeUInt32LE(rate,24);wav.writeUInt32LE(rate*2,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);
  wav.write('data',36);
  await ctx.route('**/__sg_stream.wav*',route=>route.fulfill({status:200,headers:{'Access-Control-Allow-Origin':'*'},contentType:'audio/wav',body:wav}));
  const p=await ctx.newPage();
  const errs=[];p.on('pageerror',e=>errs.push(e.message));
  p.on('dialog',d=>d.accept());
  await p.goto(BASE);
  await p.waitForFunction(()=>window.__bingo&&window.__bingo.cardFrag);
  const gateDefault=await p.evaluate(()=>{const el=document.getElementById('gStartGate');return el?{checked:el.checked,label:el.parentElement.textContent.trim()}:null});
  await check('generator checkbox "Require starting gun" exists and is checked by default',()=>{
    assert(gateDefault&&gateDefault.checked);assert(/Require starting gun \(cards hidden until host starts\)/.test(gateDefault.label),gateDefault.label);
  });
  const genEvent=async(ev,teams,admin,gate)=>{
    await p.goto('about:blank');
    await p.goto(BASE);
    await p.waitForFunction(()=>window.__bingo&&window.__bingo.cardFrag);
    await p.evaluate(()=>{try{window.XLBStorage.local.removeItem('xlb:gen')}catch(e){}});
    await p.locator('#gPw').fill('mock-organizer');
    await p.locator('#gPwGo').click();
    await p.waitForSelector('#gen.on');
    await p.fill('#gEvent',ev);
    await p.fill('#gTeams',teams.join('\n'));
    await p.locator('#gTeams').dispatchEvent('input');
    await p.selectOption('#gAdmin',admin);
    await p.fill('#gStream',STREAM);
    await p.evaluate(g=>{document.getElementById('gStartGate').checked=g},gate);
    await p.evaluate(()=>window.__bingo.generate());
    await p.waitForTimeout(800);
    return p.evaluate(()=>{
      const g=JSON.parse(window.XLBStorage.local.getItem('xlb:gen')||'{}');
      return (g.cards||[]).map(c=>({id:c.id,team:c.team,items:c.items,admin:!!c.at,atTest:c.atTest||'',
        test:location.origin+'/index.html?syncMs=1500#'+window.__bingo.cardFrag(c,c.wtTest)+'&qtest=1'+(c.atTest?'&at='+c.atTest:'')+
          '&stream='+encodeURIComponent(g.stream)+(c.skTest?'&sk='+c.skTest:''),
        live:window.__bingo.linkFor(c)}));
    });
  };
  const ev='Starting Gun E2E Christmas Lights';
  const cards=await genEvent(ev,['Gun Team A','Gun Team B','Gun Host'],'2',true);
  const player=cards.find(c=>!c.admin),admin=cards.find(c=>c.admin);
  await check('generated three cards with one admin card',()=>{assert.equal(cards.length,3);assert(player&&admin)});
  const ctl=mock.store.controls().filter(c=>c.event===ev);
  await check('generator registers the event gated (start_gate_enabled=true, not started)',()=>{
    assert.equal(ctl.length,2);assert(ctl.every(c=>c.gate===true&&!c.startedAt),JSON.stringify(ctl.map(c=>({t:c.test,g:c.gate}))));
  });

  const state=pg=>pg.evaluate(()=>{
    const board=document.getElementById('board'),panel=document.getElementById('startWait'),grid=document.getElementById('grid');
    const labels=[...grid.querySelectorAll('.lbl')].map(x=>x.dataset.p);
    return {waiting:board.classList.contains('start-waiting'),panelHidden:panel.classList.contains('hidden'),
      panelText:panel.classList.contains('hidden')?'':panel.innerText,gridVisible:getComputedStyle(grid).visibility!=='hidden',
      labels,visibleText:document.getElementById('card').innerText,team:document.getElementById('cTeam').textContent,
      radio:!!document.getElementById('btnRadioToggle'),marked:[...grid.querySelectorAll('.cell.marked')].length,
      lockHidden:document.getElementById('btnLock').classList.contains('hidden'),
      startBtn:(()=>{const b=document.getElementById('btnStartGame');return b?{hidden:b.classList.contains('hidden'),text:b.textContent,disabled:b.disabled}:null})(),
      finaleHidden:document.getElementById('btnFinale').classList.contains('hidden'),
      syncPill:!!document.getElementById('syncHealth')};
  });
  const dismiss=async pg=>{for(let i=0;i<3;i++){const m=pg.locator('.modal [data-act]').first();if(await pg.locator('.modal').count()){await pg.locator('.modal button').last().click().catch(()=>{});await wait(150)}else break}};

  const pp=await ctx.newPage();pp.on('pageerror',e=>errs.push(e.message));pp.on('dialog',d=>d.accept());
  await pp.goto(player.test);await wait(1200);await dismiss(pp);
  let st=await state(pp);
  await check('gated player card shows the waiting panel and hides the grid',()=>{
    assert(st.waiting&&!st.panelHidden,JSON.stringify(st));assert(!st.gridVisible);
    assert(/Waiting for the starting gun/.test(st.panelText),st.panelText);
  });
  await check('no grid labels appear in the visible text before the start',()=>{
    const leaked=st.labels.filter(t=>t&&st.visibleText.includes(t)&&!st.panelText.includes(t));assert(st.labels.length>=24);
    assert.equal(leaked.length,0,'leaked '+leaked.join('|'));
  });
  await check('team name, sync pill and radio are still shown before the start',()=>{
    assert.equal(st.team,player.team);assert(st.radio);assert(st.syncPill);
  });
  const radioOk=await pp.evaluate(async()=>{const b=document.getElementById('btnRadioToggle');return {text:b.textContent,disabled:b.disabled}});
  await check('radio control is available pre-game',()=>{assert(!radioOk.disabled&&/Radio/.test(radioOk.text),JSON.stringify(radioOk))});
  const before=st.marked;
  await pp.evaluate(()=>{document.querySelectorAll('#grid .cell').forEach(c=>c.dispatchEvent(new MouseEvent('click',{bubbles:true})))});
  await pp.locator('#grid').click({force:true}).catch(()=>{});
  await wait(400);
  st=await state(pp);
  const stored=await pp.evaluate(id=>{const pre='xlb@'+location.pathname.slice(0,location.pathname.lastIndexOf('/')+1)+'::';const k=Object.keys(localStorage).find(k=>k.startsWith(pre+'xlb:card:'+id));return k?JSON.parse(localStorage.getItem(k)):null},player.id);
  const q=await pp.evaluate(()=>JSON.parse(window.XLBStorage.local.getItem('xlb:board:queue')||'[]'));
  await check('taps before the start make no marks and queue nothing',()=>{
    assert.equal(st.marked,before);
    if(stored)assert(stored.marks.filter(Boolean).length<=1,'marks '+JSON.stringify(stored.marks));
    assert.equal(q.length,0,'queue '+JSON.stringify(q));
    assert(st.lockHidden);
  });
  const layout=await pp.evaluate(()=>{
    const panel=document.getElementById('startWait').getBoundingClientRect(),board=document.getElementById('board').getBoundingClientRect();
    const title=document.getElementById('startWaitTitle').getBoundingClientRect();
    return {panel:{l:panel.left,r:panel.right,t:panel.top,b:panel.bottom},board:{l:board.left,r:board.right,t:board.top,b:board.bottom},title:{t:title.top,b:title.bottom},vw:innerWidth,scrollW:document.documentElement.scrollWidth};
  });
  await pp.screenshot({path:'/workspace/christmas-bingo/screenshots-review/starting-gun-waiting-390x844.png'});
  await check('390x844 waiting state fits the board with no horizontal overflow',()=>{
    assert(layout.panel.l>=layout.board.l-1&&layout.panel.r<=layout.board.r+1&&layout.panel.t>=layout.board.t-1&&layout.panel.b<=layout.board.b+1,JSON.stringify(layout));
    assert(layout.panel.l>=0&&layout.panel.r<=layout.vw+1,JSON.stringify(layout));
    assert(layout.scrollW<=layout.vw+1,'scroll '+layout.scrollW);
  });

  // existing signed link still verifies
  await check('existing signed link still verifies (no tamper banner)',async()=>{
    const t=await pp.evaluate(()=>document.getElementById('tamperBanner').classList.contains('hidden'));
    assert(t);
  });

  // admin card sees its grid, marks blocked, Start button visible
  const ap=await ctx.newPage();ap.on('pageerror',e=>errs.push(e.message));
  const dialogs=[];
  ap.on('dialog',d=>{dialogs.push(d.message());d.accept()});
  await ap.goto(admin.test);await wait(1200);await dismiss(ap);
  let ast=await state(ap);
  await check('admin card shows the waiting panel and hides its grid before the start',()=>{assert(ast.waiting&&!ast.gridVisible&&ast.labels.length>=24,JSON.stringify({w:ast.waiting,v:ast.gridVisible,n:ast.labels.length}))});
  await check('admin card shows Start the Game next to Skip to Finale while gated and not started',()=>{
    assert(ast.startBtn&&!ast.startBtn.hidden,JSON.stringify(ast.startBtn));assert(/Start the Game/.test(ast.startBtn.text));assert(!ast.finaleHidden);
  });
  const amBefore=ast.marked;
  await ap.evaluate(()=>{const c=document.querySelector('#grid .cell[data-i="0"]');c.dispatchEvent(new MouseEvent('click',{bubbles:true}))});
  await wait(300);
  ast=await state(ap);
  await check('admin card marks are blocked before the start',()=>{assert.equal(ast.marked,amBefore)});

  // flip admin to back to reach buttons
  await ap.evaluate(()=>window.__bingo.setCardFlipped(true));await wait(700);
  await ap.locator('#btnStartGame').click();
  await wait(300);
  const modalText=await ap.evaluate(()=>{const m=document.querySelector('.modal');return m?m.innerText:''});
  await check('Start the Game asks "Start the game for every team now?"',()=>{assert(/Start the game for every team now\?/.test(modalText),modalText)});
  // cancel first
  await ap.locator('.modal [data-act="no"]').click();await wait(200);
  await check('cancelling the confirm does not start the game',()=>{assert(!mock.store.controls().find(c=>c.event===ev&&c.test).startedAt)});
  await ap.locator('#btnStartGame').click();await wait(300);
  await ap.locator('#btnStartConfirm').click();await wait(800);
  ast=await state(ap);
  await check('confirming starts the game and shows disabled "Game started ✓" with the 24h start time',async()=>{
    const c=mock.store.controls().find(c=>c.event===ev&&c.test);
    assert(c.startedAt);
    assert.equal(ast.startBtn.text,'Game started ✓');
    assert.equal(ast.startBtn.disabled,true);
    const time=await ap.evaluate(ms=>{const d=new Date(ms);return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0')},Date.parse(c.startedAt));
    assert.equal(await ap.locator('#startGameHint').textContent(),'Started at '+time);
  });
  await pp.bringToFront();
  await pp.waitForFunction(()=>!document.getElementById('board').classList.contains('start-waiting'),null,{timeout:4000}).catch(()=>{});
  st=await state(pp);
  await check('player card reveals the grid within one poll after the start',()=>{assert(!st.waiting&&st.panelHidden&&st.gridVisible&&st.labels.length>=24,JSON.stringify({w:st.waiting,v:st.gridVisible,n:st.labels.length}))});
  await pp.evaluate(()=>{const c=document.querySelector('#grid .cell[data-i="0"]');c.dispatchEvent(new MouseEvent('click',{bubbles:true}))});
  await wait(300);
  st=await state(pp);
  await check('taps mark squares after the start',()=>{assert(st.marked>before,st.marked+' vs '+before)});

  // visibilitychange reveal: new gated event
  const ev2='Starting Gun Vis Christmas Lights';
  const cards2=await genEvent(ev2,['Vis Team','Vis Host'],'1',true);
  const pl2=cards2.find(c=>!c.admin),ad2=cards2.find(c=>c.admin);
  const vp=await ctx.newPage();vp.on('pageerror',e=>errs.push(e.message));vp.on('dialog',d=>d.accept());
  await vp.goto(pl2.test.replace('syncMs=1500','syncMs=60000'));await wait(1200);await dismiss(vp);
  let vs=await state(vp);
  await check('second gated event starts in the waiting state',()=>{assert(vs.waiting)});
  await vp.evaluate(()=>{Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>window.__vis||'visible'});Object.defineProperty(document,'hidden',{configurable:true,get:()=>window.__vis==='hidden'});window.__vis='hidden';document.dispatchEvent(new Event('visibilitychange'))});
  await check('visibilitychange to visible reveals immediately',async()=>{
    // start directly in the mock store
    const c=mock.store.controls().find(x=>x.event===ev2&&x.test);
    c.startedAt=new Date().toISOString();c.startSeq=1;
    await wait(300);
    const hiddenState=await state(vp);
    assert(hiddenState.waiting,'should stay waiting while hidden');
    await vp.evaluate(()=>{window.__vis='visible';document.dispatchEvent(new Event('visibilitychange'))});
    await vp.waitForFunction(()=>!document.getElementById('board').classList.contains('start-waiting'),null,{timeout:2500});
  });

  // ungated event
  const ev3='Starting Gun Off Christmas Lights';
  const cards3=await genEvent(ev3,['Open Team','Open Host'],'1',false);
  const up=await ctx.newPage();up.on('pageerror',e=>errs.push(e.message));up.on('dialog',d=>d.accept());
  await up.goto(cards3.find(c=>!c.admin).test);await wait(1200);await dismiss(up);
  const us=await state(up);
  await check('ungated event shows the grid immediately',()=>{assert(!us.waiting&&us.gridVisible&&us.labels.length>=24,JSON.stringify({w:us.waiting,n:us.labels.length}))});
  await check('ungated admin card has no Start button',async()=>{
    const a3=await ctx.newPage();a3.on('dialog',d=>d.accept());
    await a3.goto(cards3.find(c=>c.admin).test);await wait(1200);
    const s3=await state(a3);assert(s3.startBtn.hidden,JSON.stringify(s3.startBtn));await a3.close();
  });
  // legacy: event registered without admin/gate
  await check('legacy event with no controls row shows the grid immediately',async()=>{
    const lp=await ctx.newPage();lp.on('dialog',d=>d.accept());
    const frag=await p.evaluate(()=>window.__bingo.cardFrag({id:'LEGACY1',event:'Legacy Gun Event',team:'Legacy',goal:'line',theme:'sweater',free:true,items:window.__bingo.DEFAULT_ITEMS.slice(0,24),ct:Date.now(),q:0}));
    await lp.goto(BASE+'#'+frag);await wait(900);
    const s=await state(lp);assert(!s.waiting&&s.gridVisible&&s.labels.length>=24);await lp.close();
  });
  await check('leaderboard shows waiting teams and clears the state after the start',async()=>{
    const ev4='Starting Gun Board Christmas Lights';
    await genEvent(ev4,['Board Team','Board Host'],'1',true);
    const lp=await ctx.newPage();lp.on('pageerror',e=>errs.push(e.message));
    await lp.goto(BASE.replace('index.html','leaderboard.html')+'?event='+encodeURIComponent(ev4)+'&test=1');
    await lp.waitForFunction(()=>{const e=document.querySelector('#lbList .lb-need');return e&&e.textContent.includes('Waiting')},null,{timeout:5000});
    const c=mock.store.controls().find(x=>x.event===ev4&&x.test);c.startedAt=new Date().toISOString();c.startSeq=1;
    await lp.locator('#lbRefresh').click();
    await lp.waitForFunction(()=>{const e=document.querySelector('#lbList .lb-need');return e&&!e.textContent.includes('Waiting')},null,{timeout:5000});
    await lp.close();
  });
  await check('no page errors',()=>{assert.equal(errs.length,0,errs.join(' | '))});
 }catch(e){ok('START GUN suite completed',false,e&&e.stack||String(e))}
 finally{if(ctx)await ctx.close().catch(()=>{});await mock.close()}
};
