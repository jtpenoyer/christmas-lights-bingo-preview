'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto');
module.exports=async function streamKeyE2E({b,ok,BASE,createBoardMock}){
 const mock=await createBoardMock();
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 let ctx;
 const check=(name,fn)=>Promise.resolve().then(fn).then(()=>ok('STREAM KEY '+name,true),e=>ok('STREAM KEY '+name,false,e&&e.message||String(e)));
 const assert=require('assert');
 try{
  ctx=await b.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await ctx.addInitScript(murl=>{
   let cfg;
   Object.defineProperty(window,'BOARD_CONFIG',{configurable:true,enumerable:true,get(){return cfg},
    set(v){cfg=Object.assign({},v||{},{provider:'supabase',supabaseUrl:'',supabaseAnonKey:'local',mockUrl:murl})}});
   window.__copied=[];
   try{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async t=>{window.__copied.push(t)}}})}catch(e){}
  },mock.url);
  const rate=8000,n=rate*60,wav=Buffer.alloc(44+n*2);
  wav.write('RIFF',0);wav.writeUInt32LE(36+n*2,4);wav.write('WAVE',8);wav.write('fmt ',12);
  wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);
  wav.writeUInt32LE(rate,24);wav.writeUInt32LE(rate*2,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);
  wav.write('data',36);wav.writeUInt32LE(n*2,40);
  const STREAM='http://127.0.0.1:8765/__sk_stream.mp3';
  let mode='normal',requests=[],rpc=[],external=[];
  let current={now_playing_title:'Jingle Bell Rock',now_playing_artist:'Bobby Helms',now_playing_kind:'song',now_playing_updated_at:new Date().toISOString()};
  const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Authorization,Content-Type,apikey,Prefer'};
  const localRadio=path.join(__dirname,'..','radio.html');
  const radioHtml=()=>process.env.BINGO_RADIO_TEST_FILE?fs.readFileSync(process.env.BINGO_RADIO_TEST_FILE):
    fs.existsSync(localRadio)?fs.readFileSync(localRadio):require('child_process').execSync('git -C '+path.join(__dirname,'..')+' show preview-m3:radio.html');

  await ctx.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.pathname==='/__sk_stream.mp3'){
    requests.push({url:req.url(),method:req.method()});
    if(mode==='500')return route.fulfill({status:500,headers:cors,contentType:'text/plain',body:'unavailable'});
    if(mode==='network')return route.abort('failed');
    const key=u.searchParams.get('key');
    const v=require('../board.js').localStreamKeys.validate(key,mock.streamKeys);
    if(mode==='403'||!v.valid){
      if(mode==='cors403')return route.fulfill({status:403,contentType:'text/plain',body:'forbidden'});
      return route.fulfill({status:403,headers:cors,contentType:'text/plain',body:'forbidden'});
    }
    return route.fulfill({status:200,headers:cors,contentType:'audio/wav',body:req.method()==='HEAD'?'':wav});
   }
   if(u.hostname!=='localhost'&&u.hostname!=='127.0.0.1'){external.push(u.origin);return route.abort()}
   if(u.pathname==='/radio.html')return route.fulfill({status:200,contentType:'text/html',body:radioHtml()});
   if(u.pathname==='/board-config.js')return route.fulfill({status:200,contentType:'application/javascript',
     body:'window.BOARD_CONFIG='+JSON.stringify({provider:'supabase',supabaseUrl:'',supabaseAnonKey:'local',mockUrl:mock.url})+';'});
   if(u.pathname.includes('/rest/v1/rpc/')&&req.method()==='POST'){
     rpc.push({name:u.pathname.split('/').pop(),body:req.postDataJSON()});
   }
   if(u.pathname==='/rest/v1/event_control_status'&&req.method()!=='OPTIONS')
     return route.fulfill({status:200,headers:cors,contentType:'application/json',body:JSON.stringify([current])});
   return route.continue();
  });
  const p=await ctx.newPage();
  p.on('pageerror',e=>ok('STREAM KEY pageerror',false,e.message));
  p.on('dialog',d=>d.accept());
  await p.goto(BASE);
  await p.waitForFunction(()=>window.__bingo&&window.__bingo.cardFrag);
  const ev='Stream Key E2E Event';
  await p.locator('#gPw').fill('mock-organizer');
  await p.locator('#gPwGo').click();
  await p.waitForSelector('#gen.on');
  await p.fill('#gEvent',ev);
  await p.fill('#gTeams','Stream Player\nStream Host');
  await p.locator('#gTeams').dispatchEvent('input');
  await p.selectOption('#gAdmin','1');
  await p.fill('#gStream',STREAM);
  const lock=await p.evaluate(()=>{
    const d=new Date(Date.now()+2*3600000);d.setSeconds(0,0);
    const local=new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
    return {local,ms:+new Date(local)};
  });
  await p.fill('#gStreamLock',lock.local);
  await p.evaluate(()=>window.__bingo.generate());

  const readGen=()=>p.evaluate(()=>{
    const g=JSON.parse(localStorage.getItem('xlb:gen')||'{}'),cards=g.cards||[];
    return {cfg:window.__bingo.eventConfig(),cards,links:cards.map(c=>window.__bingo.linkFor(c)),
      tests:cards.map(c=>location.origin+'/index.html#'+window.__bingo.cardFrag(c,c.wtTest)+'&qtest=1'+(c.atTest?'&at='+c.atTest:'')+
       '&stream='+encodeURIComponent(g.stream)+(c.skTest?'&sk='+c.skTest:''))};
  });
  let gen=await readGen();
  await check('generator registers separate live and test keys and adds unsigned sk to every link',()=>{
   assert.equal(gen.cards.length,2);
   const key=gen.cards[0].sk,tk=gen.cards[0].skTest;
   assert.match(key,/^[0-9a-f]{32}$/);assert.match(tk,/^[0-9a-f]{32}$/);assert.notEqual(key,tk);
   assert.equal(gen.cfg.stream_key,key);
   for(let i=0;i<2;i++){
     const h=new URLSearchParams(new URL(gen.links[i]).hash.slice(1));
     assert.equal(h.get('sk'),key);
     assert(!Buffer.from(h.get('c'),'base64url').toString().includes(key));
   }
   const regs=rpc.filter(r=>r.name==='register_stream_key');
   assert.equal(regs.length,1);
   const body=regs[0].body;
   assert.equal(body.p_pw,'mock-organizer');
   assert.equal(body.p_key_hash,crypto.createHash('sha256').update(key).digest('hex'));
   assert.equal(body.p_test_key_hash,crypto.createHash('sha256').update(tk).digest('hex'));
   assert(!JSON.stringify(body).includes(key));
   assert.equal(+new Date(body.p_expires_at),lock.ms+6*3600000);
  });
  if(gen.cards.length!==2)throw new Error('generator did not create cards');
  const original=gen;
  await check('regenerating replaces the previous listening key',async()=>{
   await p.evaluate(()=>{const f=window.__bingo.generate();window.__genDone=false;f.then(()=>window.__genDone=true)});
   await p.locator('#gEraseYes').click();
   await p.waitForFunction(()=>window.__genDone);
   gen=await readGen();
   assert.equal(gen.cards.length,2);
   assert.notEqual(gen.cards[0].sk,original.cards[0].sk);
   const B=require('../board.js');
   assert.equal(B.localStreamKeys.validate(original.cards[0].sk,mock.streamKeys).valid,false);
  });
  const player=gen.tests[0],admin=gen.tests[1],testKey=gen.cards[0].skTest;
  const go=async url=>{
   await p.goto('about:blank');
   await p.goto(url);
   await p.waitForSelector('#card.on');
   await wait(400);
   await p.evaluate(()=>document.querySelectorAll('.modal').forEach(m=>m.remove()));
  };
  const state=()=>p.evaluate(()=>{
   const pill=document.querySelector('#radioPill'),btn=document.querySelector('#btnRadioToggle');
   return {radio:window.__bingo.radioState(),pill:pill.textContent,dot:getComputedStyle(pill.querySelector('.rpdot')).backgroundColor,
    btn:btn.textContent,disabled:btn.disabled,tamper:!document.querySelector('#tamperBanner').classList.contains('hidden'),
    outside:!document.querySelector('#radioAudio').closest('#flipScene'),config:window.__bingo.eventConfig().stream_key};
  });
  const play=()=>p.evaluate(()=>document.querySelector('#btnRadioToggle').click());

  await check('card with key requests ?key=, plays, and updates now-playing metadata',async()=>{
   await go(gen.links[0]);requests=[];
   await play();
   await p.waitForFunction(()=>window.__bingo.radioState().state==='live',null,{timeout:8000});
   const s=await state();
   assert(requests.length>0);
   assert(requests.every(r=>new URL(r.url).searchParams.get('key')===gen.cards[0].sk));
   assert(requests.some(r=>r.url===STREAM+'?key='+gen.cards[0].sk));
   assert.equal(s.config,gen.cards[0].sk);assert(s.outside);
   await p.waitForFunction(()=>navigator.mediaSession.metadata&&navigator.mediaSession.metadata.title==='Bingo Radio: Jingle Bell Rock',null,{timeout:5000});
   current=Object.assign({},current,{now_playing_title:'Second Test Song',now_playing_artist:'Test Artist'});
   await p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
   await p.waitForFunction(()=>navigator.mediaSession.metadata&&navigator.mediaSession.metadata.title==='Bingo Radio: Second Test Song',null,{timeout:5000});
  });

  await check('stream with an existing query gets &key=',async()=>{
   const u=new URL(player);const h=new URLSearchParams(u.hash.slice(1));h.set('stream',STREAM+'?mode=live');
   await go(BASE+'#'+h.toString());requests=[];
   await play();await p.waitForFunction(()=>window.__bingo.radioState().state==='live',null,{timeout:8000});
   assert(requests.some(r=>r.url===STREAM+'?mode=live&key='+testKey));
  });

  await check('legacy signed card without key shows gray Unavailable and makes no stream requests',async()=>{
   const u=new URL(player),h=new URLSearchParams(u.hash.slice(1));h.delete('sk');
   requests=[];await go(BASE+'#'+h.toString());
   await play();await wait(300);
   const s=await state();
   assert.equal(s.tamper,false);
   assert(s.pill.includes('🔇')&&s.pill.includes('Radio Unavailable'),s.pill);
   assert.equal(s.btn,'🔇 Radio Unavailable — no listening key on this card');
   assert(s.disabled);assert.equal(s.dot,'rgb(156, 163, 175)');
   assert.equal(requests.length,0);assert.equal(s.radio.src,'');
   await p.setViewportSize({width:360,height:740});
   await wait(100);
   const fit=await p.evaluate(()=>{
    const es=['#syncHealth','#radioPill','#btnInfo'].map(x=>document.querySelector(x));
    return es.every(e=>e.getBoundingClientRect().left>=0&&e.getBoundingClientRect().right<=innerWidth&&e.scrollWidth<=e.clientWidth+1);
   });
   await p.setViewportSize({width:390,height:844});
   assert(fit,'unavailable pill must fit a 360px header');
  });

  await check('403 stream shows Unavailable and never reconnects',async()=>{
   mode='403';await go(player);requests=[];
   await play();
   await p.waitForFunction(()=>window.__bingo.radioState().state==='unavailable',null,{timeout:5000});
   const count=requests.length;
   await p.evaluate(()=>{window.dispatchEvent(new Event('online'));document.dispatchEvent(new Event('visibilitychange'))});
   await wait(1300);
   const s=await state();
   assert.equal(requests.length,count);
   assert(s.pill.includes('Radio Unavailable'));assert.equal(s.btn,'🔇 Radio Unavailable');
   assert.equal(s.dot,'rgb(156, 163, 175)');assert.equal(s.radio.wanted,false);
   assert.equal(s.radio.reconnects,0);
  });

  await check('403 hidden by CORS is detected through key validation',async()=>{
   mode='normal';
   const u=new URL(player),h=new URLSearchParams(u.hash.slice(1));h.set('sk','f'.repeat(32));
   mode='cors403';await go(BASE+'#'+h.toString());
   await play();
   await p.waitForFunction(()=>window.__bingo.radioState().state==='unavailable',null,{timeout:5000});
   mode='normal';
  });

  for(const fail of ['500','network']){
   await check(fail+' stream response keeps reconnecting',async()=>{
    mode=fail;await go(player);requests=[];
    await play();
    await p.waitForFunction(()=>window.__bingo.radioState().state==='reconnecting',null,{timeout:5000});
    await p.waitForFunction(()=>window.__bingo.radioState().reconnects>=1,null,{timeout:5000});
    assert((await state()).radio.wanted);
    await play();mode='normal';
   });
  }

  await check('non-admin card does not show host key controls',async()=>{
   await go(player);
   assert.equal(await p.locator('#adminStreamKey').isVisible(),false);
   assert.equal(await p.locator('#adminStreamKeyValue').textContent(),'');
  });

  await check('admin card masks, reveals, copies, and rotates the key',async()=>{
   await go(admin);
   await wait(450);await p.evaluate(()=>document.querySelectorAll('.modal').forEach(m=>m.remove()));
   await p.evaluate(()=>window.__bingo.setCardFlipped(true));
   await p.waitForSelector('#adminStreamKey',{state:'visible'});
   const masked=await p.locator('#adminStreamKeyValue').textContent();
   assert(!masked.includes(testKey)&&masked.includes('•'));
   await p.locator('#btnStreamReveal').click();
   assert.equal(await p.locator('#btnStreamReveal').getAttribute('aria-pressed'),'true');
   assert.equal(await p.locator('#adminStreamKeyValue').textContent(),testKey);
   await p.locator('#btnStreamCopy').click();
   assert.equal(await p.evaluate(()=>window.__copied[window.__copied.length-1]),STREAM+'?key='+testKey);
   await p.locator('#btnStreamRotate').click();
   await p.locator('#btnStreamRotateConfirm').click();
   await p.waitForFunction(old=>window.__bingo.eventConfig().stream_key!==old,testKey,{timeout:5000});
   const s=await state();
   assert.match(s.config,/^[0-9a-f]{32}$/);
   assert(!(await p.locator('#adminStreamKeyValue').textContent()).includes(s.config));
   const call=rpc.filter(r=>r.name==='rotate_stream_key').pop().body;
   assert.equal(call.p_test,true);assert.equal(call.p_card_id,gen.cards[1].id);
   assert.equal(call.p_admin_token,gen.cards[1].atTest);
   const B=require('../board.js');
   assert.equal(B.localStreamKeys.validate(testKey,mock.streamKeys).valid,false);
   assert.equal(B.localStreamKeys.validate(s.config,mock.streamKeys).valid,true);
   assert.equal(B.localStreamKeys.validate(gen.cards[0].sk,mock.streamKeys).valid,true);
   await p.reload();await p.waitForSelector('#card.on');
   assert.equal((await state()).config,s.config);
   await go(admin);
   assert.equal((await state()).config,s.config);
   await p.locator('#btnStreamCopy').evaluate(e=>e.click());
   assert.equal(await p.evaluate(()=>window.__copied[window.__copied.length-1]),STREAM+'?key='+s.config);
   await play();await p.waitForFunction(()=>window.__bingo.radioState().state==='live',null,{timeout:8000});
   await go(player);
   assert.equal(await p.locator('#adminStreamKey').isVisible(),false);
   assert.equal(await p.locator('#adminStreamKeyValue').textContent(),'');
   await play();
   await p.waitForFunction(()=>window.__bingo.radioState().state==='unavailable',null,{timeout:5000});
  });

  const liveKey=gen.cards[0].sk;
  const radioBase='http://localhost:8765/radio.html?stream='+encodeURIComponent(STREAM);
  for(const [name,suffix] of [
   ['?key=','&key='+liveKey],['#key=','#key='+liveKey],['?sk=','&sk='+liveKey],['#sk=','#sk='+liveKey]]){
   await check('radio.html accepts '+name,async()=>{
    mode='normal';requests=[];await p.goto('about:blank');await p.goto(radioBase+suffix);
    await p.locator('#playBtn').click();
    await p.waitForFunction(()=>window.__clbRadio.state().isLive,null,{timeout:8000});
    assert(requests.length>0&&requests.every(r=>new URL(r.url).searchParams.get('key')===liveKey));
   });
  }
  await check('radio.html without a key shows Unavailable and makes no stream requests',async()=>{
   requests=[];await p.goto('about:blank');await p.goto(radioBase);
   await p.locator('#playBtn').dispatchEvent('click');await wait(300);
   assert.equal(await p.locator('#statusText').textContent(),'🔇 Radio Unavailable');
   assert.equal(requests.length,0);
  });
  await check('radio.html 403 shows Unavailable without reconnecting',async()=>{
   mode='403';requests=[];await p.goto('about:blank');await p.goto(radioBase+'&key='+liveKey);
   await p.locator('#playBtn').click();
   await p.waitForFunction(()=>document.querySelector('#statusText').textContent==='🔇 Radio Unavailable',null,{timeout:5000});
   const count=requests.length;
   await p.evaluate(()=>window.dispatchEvent(new Event('online')));await wait(1300);
   assert.equal(requests.length,count);
   const st=await p.evaluate(()=>window.__clbRadio.state());
   assert.equal(st.wanted,false);assert.equal(st.reconnects,0);
   mode='normal';
  });
  await check('all test traffic stayed local',()=>assert.deepEqual(external,[]));
 }catch(e){ok('STREAM KEY e2e completed',false,e&&e.stack||String(e))}
 finally{if(ctx)await ctx.close();await mock.close()}
};
