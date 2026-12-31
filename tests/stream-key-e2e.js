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
    if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:cors,body:''});
    if(mode==='500')return route.fulfill({status:500,headers:cors,contentType:'text/plain',body:'unavailable'});
    if(mode==='network')return route.abort('failed');
    const key=u.searchParams.get('key');
    const v=require('../board.js').localStreamKeys.validate(key,mock.streamKeys);
    if(mode==='403'||!v.valid){
      if(mode==='cors403')return route.fulfill({status:403,contentType:'text/plain',body:'forbidden'});
      return route.fulfill({status:403,headers:cors,contentType:'text/plain',body:req.method()==='HEAD'?'':'forbidden'});
    }
    return route.fulfill({status:200,headers:cors,contentType:req.method()==='HEAD'?'audio/mpeg':'audio/wav',body:req.method()==='HEAD'?'':wav});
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
    const g=JSON.parse(window.XLBStorage.local.getItem('xlb:gen')||'{}'),cards=g.cards||[];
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

  const noAdminControls=async url=>{
   await go(url);
   await wait(450);await p.evaluate(()=>document.querySelectorAll('.modal').forEach(m=>m.remove()));
   await p.evaluate(()=>window.__bingo.setCardFlipped(true));
   await p.waitForSelector('#adminSec',{state:'visible'});
   assert(await p.locator('#btnFinale').isVisible());
   assert.equal((await p.locator('#btnFinale').textContent()).includes('Skip to Finale'),true);
   assert.equal(await p.locator('#adminStreamKey,#adminStreamKeyValue,#btnStreamReveal,#btnStreamCopy,#btnStreamRotate').count(),0);
   assert.equal(await p.locator('#card').getByRole('button',{name:/Reveal|Copy stream URL|Rotate/i}).count(),0);
   assert.equal(await p.locator('#adminSec').getByText(/radio listening key/i).count(),0);
   assert.equal(await p.locator('#gStreamKey').isVisible(),false);
   assert.equal(await p.locator('#gStreamKeyValue').textContent(),'');
  };
  await check('non-admin card does not show host key controls',async()=>{
   await go(player);
   await p.evaluate(()=>window.__bingo.setCardFlipped(true));
   assert.equal(await p.locator('#adminSec').isVisible(),false);
   assert.equal(await p.locator('#gStreamKey').isVisible(),false);
   assert.equal(await p.locator('#gStreamKeyValue').textContent(),'');
  });
  for(const kind of ['test','live']){
   await check('admin card back ('+kind+') has no key controls and keeps Skip to Finale',async()=>{
    await noAdminControls(kind==='test'?admin:gen.links[1]);
   });
  }

  const openGenerator=async()=>{
   await p.goto('about:blank');await p.goto(BASE+'#gen');
   await p.waitForSelector('#genGate.on');
  };
  const unlock=async()=>{
   await p.locator('#gPw').fill('mock-organizer');
   await p.locator('#gPwGo').click();
   await p.waitForSelector('#gen.on');
   await p.waitForSelector('#gStreamKey',{state:'visible'});
  };
  const savedGenerator=JSON.stringify(await p.evaluate(()=>JSON.parse(window.XLBStorage.local.getItem('xlb:gen'))));
  const setSaved=async value=>{
   await p.evaluate(v=>{window.XLBStorage.local.setItem('xlb:gen',v)},value);
   await openGenerator();await unlock();
  };
  const B=require('../board.js');
  const hash=k=>crypto.createHash('sha256').update(k).digest('hex');
  const params=u=>new URLSearchParams(new URL(u).hash.slice(1));
  const regs=()=>rpc.filter(r=>r.name==='register_stream_key');

  await check('generator key section stays hidden until the organizer password is accepted',async()=>{
   await openGenerator();
   const hidden=async()=>{
    assert.equal(await p.locator('#gStreamKey').isVisible(),false);
    assert.equal(await p.locator('#gStreamKeyValue').textContent(),'');
    assert.equal(await p.locator('#gRotatedLinks').innerHTML(),'');
   };
   await hidden();
   const before=regs().length;
   await p.evaluate(()=>{for(const id of ['gStreamReveal','gStreamCopy','gStreamRotate'])document.getElementById(id).click()});
   assert.equal(await p.locator('#gStreamRotateConfirm').count(),0);
   assert.equal(await p.evaluate(()=>window.__copied.length),0);
   await p.locator('#gPwGo').click();await hidden();
   const reject=route=>route.request().method()==='POST'?
     route.fulfill({status:403,headers:cors,contentType:'application/json',body:JSON.stringify({message:'bad password',code:'42501'})}):route.fallback();
   await p.route('**/rest/v1/rpc/verify_admin',reject);
   await p.locator('#gPw').fill('wrong-password');await p.locator('#gPwGo').click();
   await p.waitForFunction(()=>document.querySelector('#gPwErr').textContent.length>0);
   await hidden();
   await p.unroute('**/rest/v1/rpc/verify_admin',reject);
   assert.equal(regs().length,before);
   await unlock();
   assert.equal(await p.locator('#gen #gStreamKey').count(),1);
  });

  await check('generator masks, reveals, and copies the current key and stream URL',async()=>{
   const key=gen.cards[0].sk;
   const masked=await p.locator('#gStreamKeyValue').textContent();
   assert(!masked.includes(key)&&masked.includes('•'));
   await p.locator('#gStreamReveal').click();
   assert.equal(await p.locator('#gStreamKeyValue').textContent(),key);
   assert.equal(await p.locator('#gStreamReveal').getAttribute('aria-pressed'),'true');
   await p.locator('#gStreamCopy').click();
   assert.equal(await p.evaluate(()=>window.__copied[window.__copied.length-1]),STREAM+'?key='+key);
   await go(gen.links[1]);
   assert.equal(await p.locator('#gStreamKeyValue').textContent(),'');
   await openGenerator();await unlock();
   assert((await p.locator('#gStreamKeyValue').textContent()).includes('•'));
  });

  await check('generator reports a missing local key instead of guessing',async()=>{
   const before=regs().length;
   await p.evaluate(()=>{const g=JSON.parse(window.XLBStorage.local.getItem('xlb:gen'));g.cards.forEach(c=>{delete c.sk});window.XLBStorage.local.setItem('xlb:gen',JSON.stringify(g))});
   await openGenerator();await unlock();
   assert((await p.locator('#gStreamKeyMsg').textContent()).includes('current radio listening key is not available'));
   assert.equal(await p.locator('#gStreamKeyValue').textContent(),'');
   assert(await p.locator('#gStreamReveal').isDisabled());
   assert(await p.locator('#gStreamCopy').isDisabled());
   assert.equal(regs().length,before);
  });

  for(const kind of ['no cards','incomplete cards']){
   await check('Rotate is disabled with an explanation when links cannot be rebuilt: '+kind,async()=>{
    const g=JSON.parse(savedGenerator);
    if(kind==='no cards')g.cards=[];else delete g.cards[1].items;
    await setSaved(JSON.stringify(g));
    assert(await p.locator('#gStreamRotate').isDisabled());
    assert((await p.locator('#gStreamKeyMsg').textContent()).includes('Rotate is unavailable'));
    const before=rpc.length;
    await p.locator('#gStreamRotate').evaluate(e=>e.click());
    assert.equal(await p.locator('#gStreamRotateConfirm').count(),0);
    assert.equal(rpc.slice(before).filter(r=>['register_stream_key','register_cards','rotate_stream_key'].includes(r.name)).length,0);
    assert.deepEqual(await p.evaluate(()=>JSON.parse(window.XLBStorage.local.getItem('xlb:gen')).cards),g.cards);
   });
  }

  await check('rotation requires confirmation and cancel keeps the current key',async()=>{
   await setSaved(savedGenerator);
   const before=regs().length;
   await p.locator('#gStreamRotate').click();
   await p.waitForSelector('#gStreamRotateConfirm',{state:'visible'});
   assert.equal(regs().length,before);
   assert.equal(await p.locator('#gStreamRotated').isVisible(),false);
   await p.locator('.modal [data-act="no"]').click();
   assert.equal(regs().length,before);
   assert.deepEqual((await readGen()).links,gen.links);
  });

  await check('failed rotation keeps existing links',async()=>{
   const fail=route=>route.request().method()==='POST'?
     route.fulfill({status:500,headers:cors,contentType:'application/json',body:JSON.stringify({message:'temporary failure'})}):route.fallback();
   await p.route('**/rest/v1/rpc/register_stream_key',fail);
   try{
    await p.locator('#gStreamRotate').click();await p.locator('#gStreamRotateConfirm').click();
    await p.waitForFunction(()=>document.querySelector('#gStreamKeyMsg').textContent.includes('Could not rotate'));
    assert.deepEqual((await readGen()).links,gen.links);
    assert.equal(await p.locator('#gStreamRotated').isVisible(),false);
   }finally{await p.unroute('**/rest/v1/rpc/register_stream_key',fail)}
  });

  const beforeRotation=gen;
  await check('confirmed generator rotation reoutputs every link with identical cards and signatures',async()=>{
   gen=await readGen();
   const before=gen,mark=rpc.length;
   // Editing the form does not change which saved event is rotated.
   await p.fill('#gEvent','Another Unsaved Event');
   await p.locator('#gStreamRotate').click();
   await p.locator('#gStreamRotateConfirm').click();
   await p.waitForSelector('#gStreamRotated',{state:'visible'});
   gen=await readGen();
   const key=gen.cards[0].sk,tk=gen.cards[0].skTest;
   assert.match(key,/^[0-9a-f]{32}$/);assert.match(tk,/^[0-9a-f]{32}$/);
   assert.notEqual(key,before.cards[0].sk);assert.notEqual(tk,before.cards[0].skTest);assert.notEqual(key,tk);
   assert.equal(await p.locator('#gStreamRotated').textContent(),'Radio key rotated — old links can no longer play the radio. Re-share these new links with every team.');
   const output=await p.locator('#gRotatedLinks textarea').evaluateAll(es=>es.map(e=>e.value));
   assert.deepEqual(output,gen.links);
   assert((await p.locator('#gRotatedLinks').textContent()).includes('Admin card'));
   const calls=rpc.slice(mark);
   assert.equal(calls.filter(r=>r.name==='rotate_stream_key'||r.name==='register_cards').length,0);
   const registered=calls.filter(r=>r.name==='register_stream_key');
   assert.equal(registered.length,1);
   assert.equal(registered[0].body.p_pw,'mock-organizer');
   assert.equal(registered[0].body.p_event,before.cards[0].event);
   assert.equal(registered[0].body.p_key_hash,hash(key));
   assert.equal(registered[0].body.p_test_key_hash,hash(tk));
   assert.equal(registered[0].body.p_expires_at,before.cards[0].skExpires);
   for(let i=0;i<before.cards.length;i++){
    assert.deepEqual(Object.assign({},gen.cards[i],{sk:before.cards[i].sk,skTest:before.cards[i].skTest}),before.cards[i]);
    assert.equal(gen.links[i],before.links[i].replace('&sk='+before.cards[i].sk,'&sk='+key));
    assert.equal(gen.tests[i],before.tests[i].replace('&sk='+before.cards[i].skTest,'&sk='+tk));
    for(const link of [before.links[i],gen.links[i],before.tests[i],gen.tests[i]]){
      const h=params(link);
      assert.equal(h.get('s'),await p.evaluate(c=>window.__bingo.sig('c|'+c),h.get('c')));
      assert(!Buffer.from(h.get('c'),'base64url').toString().includes(key));
    }
   }
   assert.equal(params(gen.links[1]).get('at'),before.cards[1].at);
   for(const old of [before.cards[0].sk,before.cards[0].skTest]){
    const r=await fetch(mock.url+'/rest/v1/rpc/validate_stream_key',{method:'POST',body:JSON.stringify({p_key:old})});
    const data=await r.json();assert.equal(data.valid,false);assert.equal(data.reason,'unknown');
   }
   assert.equal(B.localStreamKeys.validate(key,mock.streamKeys).valid,true);
   assert.equal(B.localStreamKeys.validate(tk,mock.streamKeys).valid,true);
   assert((await p.locator('#gStreamKeyValue').textContent()).includes('•'));
   await p.locator('[data-gact="copy"][data-i="1"]').click();
   assert.equal(await p.evaluate(()=>window.__copied[window.__copied.length-1]),gen.links[1]);
   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'generator must fit mobile width');
  });

  await check('old link still verifies but cannot play; new links play with the rotated key',async()=>{
   mode='normal';requests=[];
   await go(beforeRotation.links[0]);
   assert.equal((await state()).tamper,false);
   assert.equal((await state()).config,beforeRotation.cards[0].sk);
   await play();
   await p.waitForFunction(()=>window.__bingo.radioState().state==='unavailable',null,{timeout:5000});
   for(const link of [gen.links[0],gen.links[1],gen.tests[0]]){
    await go(link);assert.equal((await state()).tamper,false);
    await play();await p.waitForFunction(()=>window.__bingo.radioState().state==='live',null,{timeout:8000});
   }
  });

  await check('readable CORS HEAD responses: 200 audio/mpeg and 403 need no validation fallback',async()=>{
   await go(gen.links[0]);
   for(const key of [gen.cards[0].sk,'f'.repeat(32),'']){
    const r=await p.evaluate(async url=>{
      const res=await fetch(url,{method:'HEAD',mode:'cors',credentials:'omit'});
      return {status:res.status,type:res.headers.get('content-type'),body:await res.text()};
    },STREAM+(key?'?key='+key:''));
    assert.equal(r.status,key===gen.cards[0].sk?200:403);
    if(r.status===200){assert.equal(r.type,'audio/mpeg');assert.equal(r.body,'')}
   }
   const mark=rpc.length;requests=[];
   await play();await p.waitForFunction(()=>window.__bingo.radioState().state==='live',null,{timeout:8000});
   await wait(200);
   assert(requests.some(r=>r.method==='HEAD'));
   assert.equal(rpc.slice(mark).filter(r=>r.name==='validate_stream_key').length,0);
   mode='403';await go(gen.links[0]);const mark2=rpc.length;
   await play();await p.waitForFunction(()=>window.__bingo.radioState().state==='unavailable',null,{timeout:5000});
   assert.equal(rpc.slice(mark2).filter(r=>r.name==='validate_stream_key').length,0);
   mode='normal';
  });

  await check('mocked anonymous rotate_stream_key calls are denied',async()=>{
   const r=await p.evaluate(async url=>{
    const res=await fetch(url+'/rest/v1/rpc/rotate_stream_key',{method:'POST',headers:{apikey:'local','Content-Type':'application/json'},
      body:JSON.stringify({p_event:'Stream Key E2E Event',p_card_id:'ADMIN',p_test:true,p_admin_token:'a'.repeat(32)})});
    return {status:res.status,data:await res.json()};
   },mock.url);
   assert([401,403].includes(r.status));assert.equal(r.data.code,'42501');
   assert.match(r.data.message,/permission denied/);
   const client=await p.evaluate(()=>BingoBoard.postRotateStreamKey('Stream Key E2E Event','ADMIN',true,'a'.repeat(32)));
   assert.equal(client.ok,false);
   assert.equal(B.localStreamKeys.validate(gen.cards[0].sk,mock.streamKeys).valid,true);
  });

  await check('locking the generator clears and hides revealed key data',async()=>{
   await openGenerator();await unlock();
   await p.locator('#gStreamReveal').click();
   assert.equal(await p.locator('#gStreamKeyValue').textContent(),gen.cards[0].sk);
   await p.evaluate(()=>window.__bingo.lockAdmin());
   assert.equal(await p.locator('#gStreamKey').isVisible(),false);
   assert.equal(await p.locator('#gStreamKeyValue').textContent(),'');
   assert.equal(await p.locator('#gRotatedLinks').innerHTML(),'');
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
