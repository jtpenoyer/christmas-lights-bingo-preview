'use strict';
/* Phase 2 Card Manager unit tests: pack manifests, add-on search/bundling, event_config, legacy decode. */
const assert=require('assert');
const path=require('path');
const fs=require('fs');
const vm=require('vm');
const root=path.join(__dirname,'..');
const CP=require(path.join(root,'packs','card-packs.js'));
require(path.join(root,'packs','christmas-lights-bingo.js'));
require(path.join(root,'packs','addons','co-noco-local-teams.js'));

const tests=[];
function test(name,fn){tests.push({name,fn})}

const ROAD={
  experience_id:'road-trip-bingo',pack_id:'road-trip-bingo',version:'1.0.0',name:'Road Trip Bingo',
  effects:{snow:false,lights:false},default_theme:'highway',
  themes:{highway:{name:'🛣️ Highway',bulbs:['#333','#999'],flakes:'',nfl:0,yes:'Lock it in!',no:'Not yet',bingo:'ROAD TRIP BINGO!',cert:{bg:'#333',paper:'#fff',ink:'#111',acc:'#333',acc2:'#999'}}},
  cheers:{highway:['{team} cruised into {goal} at {time}!']},
  copy:{page_title:'Road Trip Bingo',generator_title:'🛣️ Road Trip Bingo 🛣️',event_default:'2026 Road Trip',event_input_default:'2026 Road Trip',event_suffix:'',banner_emoji:'🛣️',free_icon:'⭐',free_text:'FREE',leaderboard_title:'Leaderboard · Road Trip Bingo',leaderboard_heading:'🛣️ Road Trip Leaderboard 🛣️',trivia_heading:'Road Trip Trivia',help_trivia:'answer a short trivia question',confetti:['🚗','🛣️'],win_emoji:'🚗',cert_seal:'🚗',cert_pending:'Pending review',cert_festoon:'🚗 🛣️',share_emoji:'🚗',invite_emoji:'🚗',share_all_emoji:'🚗',radio_title:'Road Trip Radio',radio_artist:'DJ',radio_album:'Road Trip',icon_emoji:'🚗',default_teams:'Car A\nCar B',generator_subtitle:'Card Generator',generator_gate_subtitle:'Card Generator',event_label:'Trip name',event_placeholder:'2026 Road Trip',event_hint:'Shown above BINGO.',free_label:'⭐ Free center square',items_heading:'2. Things to Spot',generate_label:'Generate unique cards',finale_hint:'Admin card only.',finale_dj:'the DJ',finale_emoji:'⏭️',help_emoji:'🚗',help_ok:'Let’s go!',trivia_prompt:'Answer in 15 seconds!',trivia_fail_title:'Not quite!',app_title_short:'Road Trip',fallback_base:''},
  items:['🚗 Red Car','🚚 Truck','🐄 Cow','🌉 Bridge','⛽ Gas Station','🍔 Burger Sign','🚓 Police Car','🏍️ Motorcycle','🚐 Van','🚌 Bus','🚜 Tractor','🏕️ Campsite','🌄 Mountain','🏞️ Lake','🌵 Cactus','🦅 Hawk','🐎 Horse','🐑 Sheep','🚧 Construction','🚦 Traffic Light','🏨 Motel','🍟 Fries','🍦 Ice Cream','🌭 Hot Dog','🛞 Spare Tire','🧭 Map','🎒 Backpack'],
  legacy_items:[],word_items:[],word_cap:3,hyphenation:{},
  trivia:[{q:'TEST ROAD: How many wheels does a car have?',a:'4',d:['2','3','6']}],
  test_trivia:[{q:'TEST ROAD: Dummy?',a:'Yes',d:['No','Maybe','Later']}]
};

test('pack manifest: christmas-lights-bingo has experience_id, version, themes, items, copy',()=>{
  const p=CP.getCardPack('christmas-lights-bingo');
  assert(p);
  assert.equal(p.experience_id,'christmas-lights-bingo');
  assert.equal(p.pack_id,'christmas-lights-bingo');
  assert.equal(p.version,'1.0.0');
  assert.equal(p.effects.snow,true);
  assert.deepEqual(Object.keys(p.themes),['sweater','rudolph','vacation','wonderland','candy','meanone']);
  assert.equal(p.items.length,65);
  assert.equal(p.legacy_items.length,69);
  assert(p.copy&&p.copy.page_title&&p.copy.generator_title);
  assert(Array.isArray(p.trivia)&&p.trivia.length>=80);
  assert.equal(CP.listCardPacks()[0].experience_id,'christmas-lights-bingo');
  assert.equal(CP.getCardPack().pack_id,'christmas-lights-bingo');
});

test('decoupling: core sources hold no Christmas item, theme, or copy literals',()=>{
  const app=fs.readFileSync(path.join(root,'app.js'),'utf8');
  const lb=fs.readFileSync(path.join(root,'leaderboard.src.html'),'utf8');
  const src=fs.readFileSync(path.join(root,'index.src.html'),'utf8');
  for(const [name,txt] of [['app.js',app],['leaderboard.src.html',lb],['index.src.html',src]]){
    assert(!/Broncos Decor/.test(txt),name+' still lists a regional item');
    assert(!/Ugly Sweater/.test(txt),name+' still defines a theme');
    assert(!/Christmas Lights Bingo/.test(txt),name+' still hardcodes the Christmas title');
    assert(!/North Pole/.test(txt),name+' still hardcodes North Pole copy');
  }
  assert(/CP\.getCardPack/.test(app));
  assert(/resolvePackCopy/.test(app));
});

test('regional items moved out of base pack into co-noco-local-teams, kept in legacy table',()=>{
  const p=CP.getCardPack('christmas-lights-bingo');
  const moved=['🏈 Broncos Decor','🏈 Bo Nix','🐏 CSU Ram'];
  const a=CP.getAddonPack('co-noco-local-teams');
  assert(a);
  assert.equal(a.name,'Colorado / Northern Colorado Local Teams');
  assert.deepEqual(a.experience_ids,['christmas-lights-bingo']);
  for(const m of moved){
    assert(!p.items.includes(m),'base still has '+m);
    assert(p.legacy_items.includes(m),'legacy lost '+m);
    assert(a.items.includes(m),'addon missing '+m);
  }
  // legacy order unchanged: S'mores stays at index 49 and regional items keep their original positions
  assert(/mores/i.test(p.legacy_items[49]));
  assert.equal(p.legacy_items.indexOf('🏈 Broncos Decor'),65);
  assert.equal(p.legacy_items.indexOf('🏈 Bo Nix'),66);
  assert.equal(p.legacy_items.indexOf('🐏 CSU Ram'),67);
});

test('searchAddonPacks matches ZIP, prefix, metro tag, region, keyword; 90210 is empty',()=>{
  const ids=q=>CP.searchAddonPacks(q,{packId:'christmas-lights-bingo'}).map(a=>a.id);
  for(const z of ['80525','80521','80528','80537','80550','80631','80639','80202','80299','80301','80305','80012','80123','80401'])assert.deepEqual(ids(z),['co-noco-local-teams'],z);
  assert.deepEqual(ids('805'),['co-noco-local-teams']);
  assert.deepEqual(ids('90210'),[]);
  assert.deepEqual(ids('10001'),[]);
  for(const k of ['broncos','rams','csu','colorado','teams','local teams','Fort Collins','Loveland','Greeley','Denver','Boulder','Northern Colorado','Front Range'])assert.deepEqual(ids(k),['co-noco-local-teams'],k);
  assert.deepEqual(ids('pizza'),[]);
  assert.deepEqual(CP.searchAddonPacks('',{packId:'road-trip-bingo'}),[]);
});

test('resolveItemPool bundles add-on items once and keeps the word/phrase cap data',()=>{
  const p=CP.getCardPack('christmas-lights-bingo');
  const base=CP.resolveItemPool(p,[]);
  assert.equal(base.length,65);
  const pooled=CP.resolveItemPool(p,['co-noco-local-teams']);
  assert.equal(pooled.length,72);
  assert(pooled.includes('🏈 Broncos Decor')&&pooled.includes('🦬 CU Buffs'));
  const dup=CP.resolveItemPool(p,['co-noco-local-teams'],base.concat(['🏈 Broncos Decor']));
  assert.equal(dup.filter(x=>x==='🏈 Broncos Decor').length,1);
  assert.equal(CP.resolveItemPool(p,['nope']).length,65);
  assert.equal(p.word_cap,3);
  assert.equal(CP.wordCountInPool(p,pooled),CP.wordCountInPool(p,base));
});

test('event_config defaults, validation, max_cards, pack, addons, stream, admin token',()=>{
  const d=CP.createEventConfig({});
  assert.equal(d.event_id,'2026 Penoyer Family Christmas Lights');
  assert.equal(d.event_key,d.event_id);
  assert.equal(d.pack_id,'christmas-lights-bingo');
  assert.deepEqual(d.addon_ids,[]);
  assert.equal(d.max_cards,120);
  assert.equal(d.stream_url,'');
  assert.equal(d.admin_token,'');
  assert.equal(d.admin_controls.skip_to_finale,false);
  assert.equal(d.admin_controls.organizer_password_scope,'event_setup_only');
  assert.equal(d.valid,true);
  const c=CP.createEventConfig({event:'Other Event',pack_id:'christmas-lights-bingo',addon_ids:'co-noco-local-teams',max_cards:12,stream_url:'https://example.com/s.mp3',admin_token:'a'.repeat(32)});
  assert.equal(c.event_id,'Other Event');
  assert.deepEqual(c.addon_ids,['co-noco-local-teams']);
  assert.equal(c.max_cards,12);
  assert.equal(c.stream_url,'https://example.com/s.mp3');
  assert.equal(c.admin_token,'a'.repeat(32));
  assert.equal(c.admin_controls.skip_to_finale,true);
  assert.equal(CP.exceedsMaxCards(c,13),true);
  assert.equal(CP.exceedsMaxCards(c,12),false);
  const bad=CP.createEventConfig({pack_id:'missing',addon_ids:['missing'],max_cards:0,stream_url:'ftp://x',admin_token:'nope'});
  assert.equal(bad.valid,false);
  assert.equal(bad.pack_id,'christmas-lights-bingo');
  assert.deepEqual(bad.addon_ids,[]);
  assert.equal(bad.max_cards,120);
  assert.equal(bad.stream_url,'');
  assert.equal(bad.admin_token,'');
});

test('resolveEventConfig keeps stream precedence: link > saved > BOARD_CONFIG > event_config',()=>{
  const store={v:''};
  const ls={getItem:k=>k==='clbRadioStreamUrl'?store.v:null,setItem:(k,v)=>{if(k==='clbRadioStreamUrl')store.v=v}};
  const env=(search,hash,board)=>({location:{search,hash},localStorage:ls,boardConfig:{radioStreamUrl:board||''}});
  store.v='';
  let c=CP.resolveEventConfig({stream_url:'https://cfg.example/a.mp3'},env('','', 'https://board.example/b.mp3'));
  assert.equal(c.stream_url,'https://board.example/b.mp3');
  store.v='https://saved.example/s.mp3';
  c=CP.resolveEventConfig({},env('','', 'https://board.example/b.mp3'));
  assert.equal(c.stream_url,'https://saved.example/s.mp3');
  c=CP.resolveEventConfig({},env('?stream='+encodeURIComponent('https://link.example/q.mp3'),'', 'https://board.example/b.mp3'));
  assert.equal(c.stream_url,'https://link.example/q.mp3');
  assert.equal(store.v,'https://link.example/q.mp3');
  store.v='';
  c=CP.resolveEventConfig({},env('','#c=abc&stream='+encodeURIComponent('https://hash.example/h.mp3'),''));
  assert.equal(c.stream_url,'https://hash.example/h.mp3');
  store.v='';c=CP.resolveEventConfig({stream_url:'https://cfg.example/a.mp3'},env('','',''));
  assert.equal(c.stream_url,'https://cfg.example/a.mp3');
  c=CP.resolveEventConfig({},env('?event=Party&pack=christmas-lights-bingo&addons=co-noco-local-teams&max_cards=7',''));
  assert.equal(c.event_id,'Party');
  assert.equal(c.pack_id,'christmas-lights-bingo');
  assert.deepEqual(c.addon_ids,['co-noco-local-teams']);
  assert.equal(c.max_cards,7);
});

test('mock non-holiday pack registers and resolves copy without Christmas strings',()=>{
  CP.registerCardPack(ROAD);
  const p=CP.getCardPack('road-trip-bingo');
  assert.equal(p.effects.snow,false);
  assert.equal(CP.resolvePackCopy(p,'generator_title'),'🛣️ Road Trip Bingo 🛣️');
  const blob=JSON.stringify({copy:p.copy,items:p.items,themes:p.themes,cheers:p.cheers});
  assert(!/christmas|santa|snow|north pole|ho ho/i.test(blob));
  assert.equal(CP.resolveItemPool(p,['co-noco-local-teams']).length,p.items.length,'addon for another experience must not bundle');
  assert.deepEqual(CP.searchAddonPacks('80525',{packId:'road-trip-bingo'}),[]);
});

async function browserChecks(report){
  let chromium;
  try{({chromium}=require('playwright'))}catch(e){report('pack browser: playwright available',false,String(e));return}
  const b=await chromium.launch();
  try{
    const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
    // Legacy signed card containing the moved regional items, encoded by legacy index.
    const ctx=await b.newContext();
    await ctx.addInitScript(()=>{let cfg;Object.defineProperty(window,'BOARD_CONFIG',{configurable:true,enumerable:true,get(){return cfg},set(v){cfg=Object.assign({},v||{},{provider:'demo',supabaseUrl:'',supabaseAnonKey:'',mockUrl:''})}})});
    const p=await ctx.newPage();
    const errs=[];p.on('pageerror',e=>errs.push(e.message));
    await p.goto('http://localhost:8765/index.html');
    await p.waitForTimeout(500);
    const legacy=await p.evaluate(()=>{
      const B=window.__bingo,L=B.LEGACY_DEFAULT_ITEMS;
      const idx=[65,66,67,49,0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19];
      const payload={v:1,id:'REGNL',e:'2026 Penoyer Family Christmas Lights',t:'Regional',g:'line',th:'sweater',f:1,d:idx.map(i=>i.toString(36)).join('.')};
      const enc=btoa(unescape(encodeURIComponent(JSON.stringify(payload)))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
      const dec=B.decodeCard(enc);
      const frag='c='+enc+'&s='+B.sig('c|'+enc);
      // re-encode decoded card and compare payload bytes
      const re=B.encodeCard(Object.assign({},dec,{raw:undefined}));
      return {items:dec.items.slice(0,4),expect:[L[65],L[66],L[67],L[49]],same:re===enc,frag,enc};
    });
    assert.deepEqual(legacy.items,legacy.expect);
    assert.equal(legacy.same,true,'legacy payload re-encodes byte-for-byte');
    await p.goto('http://localhost:8765/index.html#'+legacy.frag);
    await p.waitForTimeout(700);
    const banner=await p.evaluate(()=>({tamper:(document.querySelector('#tamperBanner')||{}).textContent||'',hidden:(document.querySelector('#tamperBanner')||{classList:{contains:()=>true}}).classList.contains('hidden'),labels:[...document.querySelectorAll('#grid .cell .lbl')].map(x=>x.dataset.p)}));
    assert(banner.hidden,'legacy regional card must not show MODIFIED CARD: '+banner.tamper);
    for(const want of ['Broncos Decor','Bo Nix','CSU Ram'])assert(banner.labels.includes(want),'missing '+want);
    assert.deepEqual(errs,[]);
    await ctx.close();

    // Mock non-holiday pack injected before the app boots.
    const ctx2=await b.newContext();
    await ctx2.addInitScript(()=>{let cfg;Object.defineProperty(window,'BOARD_CONFIG',{configurable:true,enumerable:true,get(){return cfg},set(v){cfg=Object.assign({},v||{},{provider:'demo',supabaseUrl:'',supabaseAnonKey:'',mockUrl:''})}})});
    const p2=await ctx2.newPage();
    const errs2=[];p2.on('pageerror',e=>errs2.push(e.message));
    const inject='<script>window.CardPacks.registerCardPack('+JSON.stringify(ROAD)+');</script>\n';
    const marker='<script>/*QR*/</script>';
    let patched=html;
    // insert mock registration right before the app script (last script block)
    const last=patched.lastIndexOf('<script>');
    patched=patched.slice(0,last)+inject+patched.slice(last);
    await p2.route('**/index.html*',route=>route.fulfill({status:200,contentType:'text/html',body:patched}));
    await p2.goto('http://localhost:8765/index.html?pack=road-trip-bingo');
    await p2.waitForTimeout(600);
    const view=await p2.evaluate(()=>({
      pack:document.body.getAttribute('data-pack'),
      title:document.title,
      text:document.body.innerText,
      snow:[...document.querySelectorAll('.snow')].map(s=>s.children.length),
      noSnow:document.body.classList.contains('pack-no-snow'),
      items:window.__bingo.DEFAULT_ITEMS.slice(),
      theme:document.body.getAttribute('data-theme')
    }));
    assert.equal(view.pack,'road-trip-bingo');
    assert.equal(view.title,'Road Trip Bingo');
    assert(/Road Trip Bingo/.test(view.text));
    assert(!/christmas|santa|north pole/i.test(view.text),'Christmas copy leaked: '+view.text.slice(0,200));
    assert(view.snow.every(n=>n===0),'snow rendered for snow:false pack');
    assert(view.noSnow);
    assert(view.items.includes('🚗 Red Car'));
    assert(!view.items.some(x=>/santa|christmas/i.test(x)));
    // unlock generator in demo mode and generate cards
    await p2.evaluate(()=>{const i=document.getElementById('gPw'),bt=document.getElementById('gPwGo');if(i&&bt){i.value='demo';bt.click()}});
    await p2.waitForTimeout(600);
    const gen=await p2.evaluate(()=>({items:document.getElementById('gItems').value,themes:[...document.getElementById('gTheme').options].map(o=>o.textContent),title:document.querySelector('#gen .gtitle').textContent}));
    assert(/Red Car/.test(gen.items));
    assert(!/christmas|santa/i.test(gen.items+gen.themes.join(' ')+gen.title));
    await p2.fill('#gTeams','Road A\nRoad B');
    await p2.click('#gGen');
    await p2.waitForTimeout(1200);
    const cards=await p2.evaluate(()=>(window.__bingo && [...document.querySelectorAll('#cardList .cardrow')].map(r=>r.textContent))||[]);
    assert.equal(cards.length,2,'generated two road-trip cards, got '+cards.length);
    assert(!/christmas|santa/i.test(cards.join(' ')));
    const opened=await p2.evaluate(async()=>{
      const btn=document.querySelector('#cardList [data-gact="open"]');
      btn.click();
      await new Promise(r=>setTimeout(r,700));
      return {text:document.body.innerText,snow:[...document.querySelectorAll('.snow')].map(s=>s.children.length),tamperHidden:document.querySelector('#tamperBanner').classList.contains('hidden'),labels:[...document.querySelectorAll('#grid .cell .lbl')].map(x=>x.dataset.p)};
    });
    assert(opened.tamperHidden);
    assert(opened.labels.length>=24);
    assert(opened.labels.every(x=>ROAD.items.some(it=>it.endsWith(x))),'card labels come from road-trip items: '+opened.labels.join('|'));
    assert(!/christmas|santa|north pole/i.test(opened.text));
    assert(opened.snow.every(n=>n===0));
    assert.deepEqual(errs2,[]);
    await ctx2.close();
    report('legacy signed card with moved regional items decodes, verifies, and shows no MODIFIED CARD',true);
    report('mock non-holiday pack renders and generates cards with no Christmas copy and no snow',true);
  }catch(e){
    report('pack browser checks',false,e&&e.message||String(e));
  }finally{await b.close()}
}

module.exports=async function(report){
  const out=[];
  for(const t of tests){
    try{await t.fn();out.push({name:t.name,pass:true});report(t.name,true)}
    catch(e){out.push({name:t.name,pass:false});report(t.name,false,e&&e.message||String(e))}
  }
  await browserChecks((name,pass,err)=>{out.push({name,pass});report(name,pass,err)});
  return out;
};
if(require.main===module){
  module.exports((n,p,e)=>console.log((p?'PASS':'FAIL')+' '+n+(e?' — '+e:''))).then(r=>{const f=r.filter(x=>!x.pass).length;console.log('pack unit '+r.length+': '+(r.length-f)+' passed, '+f+' failed');process.exit(f?1:0)});
}
