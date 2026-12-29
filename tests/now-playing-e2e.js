'use strict';
module.exports=async function nowPlayingE2E({b,ok,BASE,createBoardMock}){
 const mock=await createBoardMock();
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 let ctx;
 try{
  ctx=await b.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await ctx.addInitScript(murl=>{
   let cfg;
   Object.defineProperty(window,'BOARD_CONFIG',{configurable:true,enumerable:true,
     get(){return cfg},set(v){cfg=Object.assign({},v||{},{provider:'supabase',supabaseUrl:'',supabaseAnonKey:'local',mockUrl:murl})}});
   window.__vis='visible';
   Object.defineProperty(document,'visibilityState',{configurable:true,get(){return window.__vis}});
   Object.defineProperty(document,'hidden',{configurable:true,get(){return window.__vis==='hidden'}});
   window.__setVis=v=>{window.__vis=v;document.dispatchEvent(new Event('visibilitychange'))};
   window.__skew=0;
   const realNow=Date.now.bind(Date);
   Date.now=()=>realNow()+window.__skew;
   window.__metadataCount=0;
   const Native=window.MediaMetadata;
   window.MediaMetadata=class extends Native{constructor(o){super(o);window.__metadataCount++}};
   const si=window.setInterval.bind(window);
   window.__cardPoll=null;
   window.setInterval=function(fn,ms,...args){
     if(ms===60000&&!window.__cardPoll)window.__cardPoll=fn;
     return si(fn,ms,...args);
   };
  },mock.url);

  const ev='Now Playing Test Event';
  let current={now_playing_title:null,now_playing_artist:null,now_playing_kind:'idle',now_playing_updated_at:null};
  const requests=[];
  let hold=false,held=[];
  const external=[];
  await ctx.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.hostname!=='localhost'&&u.hostname!=='127.0.0.1'){external.push(u.origin);return route.abort()}
    return route.fallback();
  });
  await ctx.route('**/rest/v1/event_control_status*',async route=>{
    if(route.request().method()==='OPTIONS')return route.fallback();
    const u=new URL(route.request().url());
    requests.push({params:Object.fromEntries(u.searchParams),method:route.request().method()});
    const body=JSON.stringify([current]);
    const fulfill=()=>route.fulfill({status:200,contentType:'application/json',
      headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Authorization,Content-Type,apikey,Prefer'},body});
    if(hold){held.push(fulfill);return}
    return fulfill();
  });
  const rate=8000,n=rate*120,wav=Buffer.alloc(44+n*2);
  wav.write('RIFF',0);wav.writeUInt32LE(36+n*2,4);wav.write('WAVE',8);wav.write('fmt ',12);
  wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);
  wav.writeUInt32LE(rate,24);wav.writeUInt32LE(rate*2,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);
  wav.write('data',36);wav.writeUInt32LE(n*2,40);
  await ctx.route('**/__metadata_radio.wav*',route=>route.fulfill({status:200,contentType:'audio/wav',body:wav}));

  const p=await ctx.newPage();
  p.on('pageerror',e=>ok('METADATA pageerror',false,e.message));
  p.on('dialog',d=>d.accept());
  await p.goto(BASE);
  await p.waitForFunction(()=>window.__bingo&&window.__bingo.cardFrag);
  const seed=await p.evaluate(async ev=>{
    const B=window.BingoBoard,bingo=window.__bingo;
    const wt=B.mintWriteToken(),wtTest=B.mintWriteToken();
    await B.postRegister({event:ev,cards:[{id:'META1',team:'Metadata Team',goal:'blackout',theme:'sweater',
      needed:B.squaresNeeded('blackout',B.defaultCellMarks(true)),marked:0,wt,wtTest}]});
    return {key:B.eventKey(ev),frag:bingo.cardFrag({id:'META1',event:ev,team:'Metadata Team',goal:'blackout',
      theme:'sweater',free:true,items:bingo.DEFAULT_ITEMS.slice(0,24),ct:Date.now(),q:0,wt:wtTest},wtTest)};
  },ev);
  const url=BASE+'?syncMs=60000&stream='+encodeURIComponent('http://localhost:8765/__metadata_radio.wav')+'#'+seed.frag+'&qtest=1&sk=0123456789abcdef0123456789abcdef';
  await p.goto(url);
  await p.waitForSelector('#card.on');
  await p.evaluate(()=>document.querySelectorAll('.modal').forEach(m=>m.remove()));

  const meta=()=>p.evaluate(()=>{
    const m=navigator.mediaSession&&navigator.mediaSession.metadata;
    return m?{title:m.title,artist:m.artist,album:m.album,
      artwork:Array.from(m.artwork||[]).map(a=>({src:a.src,sizes:a.sizes,type:a.type})),
      count:window.__metadataCount}:null;
  });
  const expect=async title=>{
    await p.waitForFunction(t=>navigator.mediaSession.metadata&&navigator.mediaSession.metadata.title===t,title,{timeout:5000}).catch(()=>{});
    await wait(100);
    return meta();
  };
  const setSong=(kind,title,artist)=>{current={now_playing_title:title,now_playing_artist:artist,now_playing_kind:kind,now_playing_updated_at:new Date().toISOString()}};
  const timeupdate=skew=>p.evaluate(ms=>{
    window.__skew+=ms;
    document.getElementById('radioAudio').dispatchEvent(new Event('timeupdate'));
  },skew||0);

  await p.evaluate(()=>document.getElementById('btnRadioToggle').click());
  await p.waitForFunction(()=>window.__bingo.radioState().state==='live',null,{timeout:8000});
  let m=await expect('Bingo Radio: Live');
  ok('METADATA start: idle lock-screen title, artist, album and hosted PNG',
    !!m&&m.title==='Bingo Radio: Live'&&m.artist==='DJ Santa Live'&&m.album==='Christmas Lights Bingo Radio'&&
    m.artwork.length===1&&m.artwork[0].src===new URL('radio-artwork-512.png',BASE).href&&
    m.artwork[0].type==='image/png'&&m.artwork[0].sizes==='512x512',JSON.stringify(m));
  ok('METADATA start: play and playing share one event-scoped test request',
    requests.length===1&&requests[0].method==='GET'&&(requests[0].params.event_key==='eq.'+seed.key||requests[0].params.event==='eq.Now Playing Test Event')&&
    requests[0].params.test==='eq.true'&&requests[0].params.limit==='1'&&
    (requests[0].params.select==='now_playing_title,now_playing_artist,now_playing_kind,now_playing_updated_at'||
     (requests[0].params.event==='eq.Now Playing Test Event'&&/,now_playing_kind,/.test(requests[0].params.select)&&/start_gate_enabled/.test(requests[0].params.select))),
    JSON.stringify(requests));

  const art=await p.evaluate(async src=>{
    const r=await fetch(src),bytes=await r.arrayBuffer();
    const img=await createImageBitmap(new Blob([bytes],{type:'image/png'}));
    return {status:r.status,width:img.width,height:img.height};
  },new URL('radio-artwork-512.png',BASE).href);
  ok('METADATA artwork: hosted image loads at 512x512',art.status===200&&art.width===512&&art.height===512,JSON.stringify(art));

  setSong('song','Jingle Bell Rock','Bobby Helms');
  await p.evaluate(()=>window.__setVis('hidden'));
  let before=requests.length;
  await timeupdate(14000);
  m=await expect('Bingo Radio: Jingle Bell Rock');
  ok('METADATA timeupdate: hidden playing radio updates to song and separate artist',
    !!m&&m.title==='Bingo Radio: Jingle Bell Rock'&&m.artist==='Bobby Helms'&&requests.length===before+1,JSON.stringify(m));

  before=requests.length;
  const count=m&&m.count;
  await timeupdate(0);
  await timeupdate(5000);
  await wait(200);
  m=await meta();
  ok('METADATA timeupdate: repeated events within 14 seconds do not fetch or reconstruct metadata',
    requests.length===before&&m.count===count,JSON.stringify({before,after:requests.length,count,now:m.count}));

  await timeupdate(9000);
  await wait(200);
  m=await meta();
  ok('METADATA change detection: unchanged song does not reconstruct metadata',
    requests.length===before+1&&m.count===count,JSON.stringify({requests:requests.length,count,now:m.count}));

  setSong('spot','Santa','');
  before=requests.length;
  await p.evaluate(()=>window.__setVis('visible'));
  m=await expect('Bingo Radio: Santa');
  ok('METADATA visibility: returning to visible immediately shows Santa with empty artist',
    !!m&&m.title==='Bingo Radio: Santa'&&m.artist===''&&requests.length===before+1,JSON.stringify({m,delta:requests.length-before}));

  setSong('spot','Elf King',null);
  await p.evaluate(()=>window.__setVis('hidden'));
  hold=true;
  before=requests.length;
  await p.evaluate(()=>{
    window.__setVis('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    window.__skew+=14000;
    document.getElementById('radioAudio').dispatchEvent(new Event('timeupdate'));
  });
  await wait(200);
  ok('METADATA visibility: in-flight request prevents duplicate refreshes',requests.length===before+1,JSON.stringify({delta:requests.length-before}));
  hold=false;
  for(const f of held)await f();
  held=[];
  m=await expect('Bingo Radio: Elf King');
  ok('METADATA visibility: Elf King spot has an empty artist',!!m&&m.title==='Bingo Radio: Elf King'&&m.artist==='',JSON.stringify(m));

  setSong('spot','','');
  await p.evaluate(()=>{window.__setVis('hidden');window.__setVis('visible')});
  m=await expect('Bingo Radio: Live');
  ok('METADATA spot: empty spot fields show Live with empty artist',!!m&&m.title==='Bingo Radio: Live'&&m.artist==='',JSON.stringify(m));

  setSong('song','Deck the Halls','Traditional');
  before=requests.length;
  await p.evaluate(()=>{window.__skew+=14000;if(window.__cardPoll)window.__cardPoll()});
  m=await expect('Bingo Radio: Deck the Halls');
  ok('METADATA existing poll: visible card poll updates radio metadata',
    !!m&&m.title==='Bingo Radio: Deck the Halls'&&m.artist==='Traditional'&&requests.length===before+1,JSON.stringify(m));

  before=requests.length;
  await timeupdate(0);
  await wait(150);
  ok('METADATA existing poll: audio timeupdate reuses the recent card poll refresh',requests.length===before,
    JSON.stringify({delta:requests.length-before}));

  await p.evaluate(()=>document.getElementById('btnRadioToggle').click());
  await wait(150);
  before=requests.length;
  await p.evaluate(()=>window.__setVis('hidden'));
  await timeupdate(30000);
  await wait(250);
  ok('METADATA stopped: hidden page with stopped radio sends no metadata requests',requests.length===before,
    JSON.stringify({delta:requests.length-before}));
  await p.evaluate(()=>window.__setVis('visible'));
  await wait(200);
  ok('METADATA visibility: active card refreshes once when radio is stopped',requests.length===before+1,
    JSON.stringify({delta:requests.length-before}));
  ok('METADATA isolation: test sends no requests to external services',external.length===0,JSON.stringify(external));
 }catch(e){
   ok('METADATA browser test completed',false,e&&e.stack||String(e));
 }finally{
   if(ctx)await ctx.close().catch(()=>{});
   await mock.close();
 }
};