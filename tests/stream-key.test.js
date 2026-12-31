'use strict';
const assert=require('assert'),fs=require('fs'),path=require('path'),vm=require('vm'),crypto=require('crypto');
const root=path.join(__dirname,'..');
const CP=require(path.join(root,'packs','card-packs.js'));
require(path.join(root,'packs','christmas-lights-bingo.js'));
const app=fs.readFileSync(path.join(root,'app.js'),'utf8');
const tests=[];
const test=(name,fn)=>tests.push({name,fn});
const KEY='0123456789abcdef0123456789abcdef';

function extract(name){
 const lines=app.split('\n');
 const i=lines.findIndex(l=>l.startsWith('function '+name+'('));
 if(i<0)throw new Error('missing function '+name);

 let depth=0,out=[];
 for(let j=i;j<lines.length;j++){
   const l=lines[j];out.push(l);
   for(const ch of l){if(ch==='{')depth++;if(ch==='}')depth--;}
   if(depth===0)break;
 }
 return out.join('\n');
}
function element(){
 const attrs={};
 return {textContent:'',disabled:false,title:'',classList:{toggle(){},add(){},remove(){}},
   getAttribute(k){return k in attrs?attrs[k]:null},setAttribute(k,v){attrs[k]=String(v)},removeAttribute(k){delete attrs[k]}};
}
function runtime(hash,search=''){
 const pill=element(),btn=element(),icon=element(),text=element();
 const requests=[];
 const audio={pause(){},load(){},removeAttribute(k){delete this[k]}};
 const env={CP,PACK:CP.getCardPack(),location:{hash,search},localStorage:{getItem(){return null},setItem(){}},
   lsGet(){return null},TextEncoder,TextDecoder,btoa,atob,URLSearchParams,URL,console,
   document:{querySelectorAll(){return []}},qTestMode:()=>true,adminTok:'',adminTokOk:t=>/^[0-9a-f]{32}$/.test(t||''),
   C:null,verifyMode:false,tamper:[],commit:{},goalResult(){return false},
   LEGACY_DEFAULT_ITEMS:CP.getCardPack().legacy_items,GOALS:{line:{}},THEMES:{sweater:{}},
   pc:k=>CP.resolvePackCopy(CP.getCardPack(),k),
   sig:msg=>crypto.createHmac('sha256','unit-signing-key').update(msg).digest('hex').slice(0,16),
   radio:{url:'',wanted:false,state:'off',src:''},radioAudio:()=>audio,radioClearTimers(){},radioMediaState(){},
   radioProbe:CP.createStreamProbe(),fetch:(...a)=>{requests.push(a);throw new Error('unexpected request')},
   navigator:{onLine:true},toast(){},$(s,r){
     if(s==='#radioPill')return pill;if(s==='#btnRadioToggle')return btn;
     if(s==='.rpicon')return icon;if(s==='.rptext')return text;return null;
   }};
 env.EVENT_CONFIG=CP.resolveEventConfig({},{location:env.location,localStorage:env.localStorage,boardConfig:{}});
 env.openCard=(c,v,p)=>{env.C=c;env.tamper=p;env.refreshRadioUrl()};
 vm.createContext(env);
 const names=['b64d','decodeCard','cardFrag','route','radioCardId','cardStreamKey','syncCardStreamConfig','resolveRadioUrl','radioStart','radioConnect','radioStop','radioSetState','renderRadio','refreshRadioUrl'];
 const maps=app.split('\n').filter(l=>/^var RADIO_(PILL|PILL_TEXT|BTN)=/.test(l)).join('\n');
 vm.runInContext(maps+"\nvar radioBaseUrl='',radioDenied=false,radioIdentity='',radioCurrentKey='' ;\n"+
   ['route',...names.filter(n=>n!=='route')].map(extract).join('\n'),env);
 return {env,pill,btn,icon,text,requests,run:s=>vm.runInContext(s,env)};
}
function legacyFragment(){
 const pack=CP.getCardPack();
 const payload={v:1,id:'OLD01',e:'Legacy Test Event',t:'Legacy Team',g:'line',th:'sweater',f:1,i:pack.items.slice(0,24)};
 const c=Buffer.from(JSON.stringify(payload)).toString('base64url');
 const s=crypto.createHmac('sha256','unit-signing-key').update('c|'+c).digest('hex').slice(0,16);
 return 'c='+c+'&s='+s;
}

test('keys are 16 CSPRNG bytes encoded as 32 lowercase hex characters',()=>{
 const original=global.crypto.getRandomValues;
 let calls=0;
 global.crypto.getRandomValues=function(a){calls++;assert.equal(a.length,16);a.fill(0xab);return a};
 try{assert.equal(CP.generateStreamKey(),'ab'.repeat(16));assert.equal(calls,1)}
 finally{global.crypto.getRandomValues=original}
 const a=CP.generateStreamKey(),b=CP.generateStreamKey();
 assert.match(a,/^[0-9a-f]{32}$/);assert.notEqual(a,b);assert(CP.isStreamKey(a));
 for(const bad of [null,undefined,'',123,'A'.repeat(32),'a'.repeat(31),'a'.repeat(33),'g'.repeat(32),KEY+'\n'.replace('\\n','\n'),KEY+'&x=1'])assert.equal(CP.isStreamKey(bad),false);
});

test('stream URLs append key with ? or & and reject missing or malformed keys',()=>{
 assert.equal(CP.streamUrlWithKey('https://radio.example/stream.mp3',KEY),'https://radio.example/stream.mp3?key='+KEY);
 assert.equal(CP.streamUrlWithKey('https://radio.example/stream.mp3?mode=live',KEY),'https://radio.example/stream.mp3?mode=live&key='+KEY);
 assert.equal(CP.streamUrlWithKey('https://radio.example/stream.mp3?',KEY),'https://radio.example/stream.mp3?key='+KEY);
 assert.equal(CP.streamUrlWithKey('https://radio.example/stream.mp3?mode=live&',KEY),'https://radio.example/stream.mp3?mode=live&key='+KEY);
 assert.equal(CP.streamUrlWithKey('https://radio.example/stream.mp3?key='+'f'.repeat(32)+'&mode=live',KEY),'https://radio.example/stream.mp3?mode=live&key='+KEY);
 assert.equal(CP.streamUrlWithKey('https://radio.example/stream.mp3',''),'');
 assert.equal(CP.streamUrlWithKey('https://radio.example/stream.mp3','bad'),'');
 assert.equal(CP.streamUrlWithKey('',KEY),'');
});

test('legacy signed cards without sk still verify and render Radio Unavailable',()=>{
 const frag=legacyFragment(),stream='https://radio.example/stream.mp3';
 const old=runtime('#'+frag+'&stream='+encodeURIComponent(stream));
 old.run('route()');
 assert.equal(old.env.C.id,'OLD01');
 assert.equal(old.env.tamper.length,0);
 assert.equal(old.env.EVENT_CONFIG.stream_key,'');
 assert.equal(old.run('radio.url'),'');
 assert.equal(old.pill.getAttribute('data-state'),'nokey');
 assert.equal(old.icon.textContent+' '+old.text.textContent,'🔇 Radio Unavailable');
 assert.equal(old.btn.textContent,'🔇 Radio Unavailable — no listening key on this card');
 assert.equal(old.btn.disabled,true);
 old.run('radioStart();radio.url="";radioConnect(false)');
 assert.equal(old.requests.length,0);
 assert.equal(old.run('cardFrag(C,"" )'),frag);

 const keyed=runtime('#'+frag+'&stream='+encodeURIComponent(stream)+'&sk='+KEY);
 keyed.run('route()');
 assert.equal(keyed.env.tamper.length,0);
 assert.equal(keyed.run('radio.url'),stream+'?key='+KEY);
 assert.equal(keyed.run('cardFrag(C,"")'),frag);

 keyed.env.location.hash='#'+frag+'&stream='+encodeURIComponent(stream);
 keyed.run('route()');
 assert.equal(keyed.run('radio.url'),'');
 assert.equal(keyed.pill.getAttribute('data-state'),'nokey');

 const bad=runtime('#'+frag.replace(/&s=.*/,'&s=0000000000000000')+'&sk='+KEY);
 bad.run('route()');assert(bad.env.tamper.length>0);
});

test('event_config carries stream_key from explicit input, hash, or query without persisting it',()=>{
 const storage={getItem(){return null},setItem(){throw new Error('must not persist stream key')}};
 const make=(search='',hash='')=>({location:{search,hash},localStorage:storage,boardConfig:{}});
 assert.equal(CP.createEventConfig({stream_key:KEY}).stream_key,KEY);
 assert.equal(CP.createEventConfig({}).stream_key,'');
 assert.equal(CP.createEventConfig({stream_key:'invalid'}).valid,false);
 assert.equal(CP.createEventConfig({stream_key:'invalid'}).stream_key,'');
 assert.equal(CP.resolveEventConfig({stream_key:KEY},make()).stream_key,KEY);
 assert.equal(CP.resolveEventConfig({},make('','#c=abc&sk='+KEY)).stream_key,KEY);
 assert.equal(CP.resolveEventConfig({},make('?sk='+KEY)).stream_key,KEY);
 assert.equal(CP.resolveEventConfig({},make('','#c=abc')).stream_key,'');
 assert.equal(CP.streamLinkKey({search:'?key='+KEY,hash:''},true),KEY);
 assert.equal(CP.streamLinkKey({search:'',hash:'#key='+KEY},true),KEY);
 assert.equal(CP.streamLinkKey({search:'',hash:'#sk='+KEY},true),KEY);
 assert.equal(CP.streamLinkKey({search:'?sk='+KEY,hash:''},true),KEY);
 assert(app.split('\n').some(l=>l.includes('CP.createEventConfig({event_id:G.event')&&l.includes('stream_key:genKey')),'generator creates event_config with stream_key');
});

test('expiry is six hours after the selected lock time or generation time',()=>{
 const lock=Date.parse('2026-12-30T02:00:00Z');
 assert.equal(CP.streamKeyExpiry(lock), '2026-12-30T08:00:00.000Z');
 assert.equal(CP.streamKeyExpiry('',lock),'2026-12-30T08:00:00.000Z');
 assert.equal(CP.streamKeyExpiry('not a date'),'');
});

test('registration sends only hashes and rotation and validation use their RPCs',async()=>{
 const calls=[];
 const env={BOARD_CONFIG:{provider:'supabase',supabaseUrl:'https://mock.example',supabaseAnonKey:'local'},
   fetch:async(u,o)=>{calls.push({u,body:JSON.parse(o.body)});return {ok:true,status:200,text:async()=>'{}'}},
   console,setTimeout,clearTimeout,setInterval,clearInterval,crypto:crypto.webcrypto,
   localStorage:{getItem(){return null},setItem(){},removeItem(){}},
   navigator:{onLine:true},URLSearchParams,URL,TextEncoder,module:{exports:{}},
   location:{search:'',hash:'',pathname:'/',origin:'http://localhost'}};
 env.window=env;env.globalThis=env;vm.createContext(env);
 vm.runInContext(fs.readFileSync(path.join(root,'board.js'),'utf8'),env);
 const B=env.module.exports;
 await B.postRegisterStreamKey('Test Event',KEY,'2026-12-30T08:00:00Z','test-password',{testKey:'f'.repeat(32)});
 assert(calls[0].u.endsWith('/rpc/register_stream_key'));
 assert.equal(calls[0].body.p_key_hash,crypto.createHash('sha256').update(KEY).digest('hex'));
 assert(!JSON.stringify(calls[0].body).includes(KEY));
 assert(!JSON.stringify(calls[0].body).includes('f'.repeat(32)));
 await B.postRotateStreamKey('Test Event','ADMIN',true,'a'.repeat(32));
 assert.deepEqual(calls[1].body,{p_event:'Test Event',p_card_id:'ADMIN',p_test:true,p_admin_token:'a'.repeat(32)});
 await B.postValidateStreamKey(KEY);
 assert.deepEqual(calls[2].body,{p_key:KEY});
});

test('access probe treats 401 and 403 as denied but allows 5xx and network failures to reconnect',async()=>{
 const original=global.fetch;
 try{
   for(const status of [200,401,403,404,500,503,'network']){
     let denied=0;
     global.fetch=async(u,o)=>{assert.equal(o.method,'HEAD');assert(u.includes('key='+KEY));if(status==='network')throw new Error('offline');return {status}};
     const p=CP.createStreamProbe();
     await p.check('https://radio.example/stream.mp3?key='+KEY,KEY,async()=>({ok:false}),()=>denied++);
     assert.equal(denied,status===401||status===403?1:0,String(status));
     p.cancel();
   }
   let denied=0;
   global.fetch=async()=>{throw new Error('CORS')};
   const p=CP.createStreamProbe();
   await p.check('https://radio.example/s?key='+KEY,KEY,async()=>({ok:true,data:{valid:false,reason:'revoked'}}),()=>denied++);
   assert.equal(denied,1);p.cancel();
 }finally{global.fetch=original}
});

function generatorRuntime(unlocked=true){
 const B=require(path.join(root,'board.js'));
 const els={},store={};
 const $=s=>{
   if(!els[s]){
     const classes=new Set();
     els[s]={textContent:'',innerHTML:'',disabled:false,attrs:{},
       classList:{contains:c=>classes.has(c),add:c=>classes.add(c),remove:c=>classes.delete(c),
         toggle(c,on){if(on===undefined)on=!classes.has(c);if(on)classes.add(c);else classes.delete(c)},
         addAll(){}},
       setAttribute(k,v){this.attrs[k]=v},scrollIntoView(){}};
   }
   return els[s];
 };
 $('#gen').classList.add('on');
 const local={};
 local.getItem=k=>k in store?store[k]:null;
 local.setItem=(k,v)=>{store[k]=String(v)};
 const rows={};
 const calls=[];
 const pack=CP.getCardPack();
 const env={CP,B,$,URLSearchParams,URL,console,TextEncoder,TextDecoder,btoa,atob,
   LEGACY_DEFAULT_ITEMS:pack.legacy_items,GOALS:{line:{}},THEMES:{sweater:{}},
   pc:k=>CP.resolvePackCopy(pack,k),DEFAULT_BASE:'https://example.test/',location:new URL('https://example.test/index.html'),
   sig:msg=>crypto.createHmac('sha256','unit-signing-key').update(msg).digest('hex').slice(0,16),
   esc:s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
   localStorage:local,lsGet:(k,d)=>k in store?JSON.parse(store[k]):d,
   RADIO_LS_KEY:'clbRadioStreamUrl',C:null,EVENT_CONFIG:null,gskGenerating:false,
   password:unlocked?'test-password':'',copied:[],toasts:[],dialog:null,
   toast(m){env.toasts.push(m)},copyText:async s=>{env.copied.push(s);return true},
   modal(html,cb){env.dialog={html,cb}},showGenerator(){env.gateShown=(env.gateShown||0)+1},
   generate(){throw new Error('rotation must not regenerate cards')}};
 env.adminPw=()=>env.password;
 env.setAdminPw=pw=>{env.password=pw||'';env.renderGenStreamKey()};
 env.BingoBoard={postRegisterStreamKey:async(event,key,expires,pw,opts)=>{
   calls.push({event,expires,pw});
   if(pw!=='test-password')return {ok:false,status:403};
   return B.localStreamKeys.register({p_event:event,p_test:false,p_key_hash:crypto.createHash('sha256').update(key).digest('hex'),
     p_test_key_hash:crypto.createHash('sha256').update(opts.testKey).digest('hex'),p_expires_at:expires},rows);
 }};
 const expires=new Date(Date.now()+3600000).toISOString();
 const cards=[0,1].map(i=>({id:'UNIT'+i,event:'Unit Test Event',team:i?'Host':'Player',goal:'line',theme:'sweater',free:true,
   items:pack.items.slice(0,24),ct:1000,q:0,wt:'a'.repeat(32),wtTest:'b'.repeat(32),
   sk:KEY,skTest:'f'.repeat(32),skExpires:expires,...(i?{at:'c'.repeat(32),atTest:'d'.repeat(32)}:{})}));
 env.G={base:env.DEFAULT_BASE,stream:'https://radio.example/stream.mp3',cards};
 local.setItem('xlb:gen',JSON.stringify(env.G));
 B.localStreamKeys.register({p_event:'Unit Test Event',p_test:false,p_key_hash:crypto.createHash('sha256').update(KEY).digest('hex'),
   p_test_key_hash:crypto.createHash('sha256').update('f'.repeat(32)).digest('hex'),p_expires_at:expires},rows);
 env.renderCards=()=>env.renderGenStreamKey();
 vm.createContext(env);
 const names=['b64e','b64d','encodeCard','decodeCard','cardFrag','baseUrl','defaultBase','currentSiteBase','internalLinkBase','dirPath','appStore','cardUrl','adminTokOk','radioLinkExtra','streamKeyLinkExtra','startGateLinkExtra','linkFor','radioNormalizeUrl','radioCardId','cardStreamKey','adminCardEligible','renderFinaleButton','setFinaleClass','finaleLocked'];
 const start=app.indexOf('var gskReveal=false'),end=app.indexOf('function initRadio(){');
 vm.runInContext(names.map(extract).join('\n')+'\n'+app.slice(start,end),env);
 return {env,$,calls,rows,B,run:s=>vm.runInContext(s,env)};
}
const plain=x=>JSON.parse(JSON.stringify(x));

test('admin card back contains no key controls and keeps Skip to Finale',()=>{
 const html=fs.readFileSync(path.join(root,'index.src.html'),'utf8');
 const admin=html.slice(html.indexOf('<section class="backsec adminsec'),html.indexOf('</section>',html.indexOf('<section class="backsec adminsec')));
 assert(admin.includes('id="btnFinale"'));assert(admin.includes('Skip to Finale'));
 // Ignore only the requested Start helper text; all other Reveal controls still fail.
 assert(!/Reveal|Copy stream URL|Rotate|stream key|listening key/i.test(admin.replace('<span>Reveals every card at once. Confirm required.</span>','<span></span>')));
 for(const id of ['adminStreamKey','adminStreamKeyValue','btnStreamReveal','btnStreamCopy','btnStreamRotate'])assert(!html.includes('id="'+id+'"'));
 assert(!app.includes('postRotateStreamKey'));
 const g=generatorRuntime();
 Object.assign(g.env,{C:g.env.G.cards[1],adminTok:'c'.repeat(32),verifyMode:false,tamper:[],finaleTriggered:false,finaleBusy:false,location:{hash:''}});
 g.run("var finaleGate={card:null};function finaleCopy(){return ''}");
 g.env.finaleLocked=()=>true;
 g.run('renderFinaleButton()');
 assert.equal(g.$('#adminSec').classList.contains('hidden'),false);
 assert.equal(g.$('#btnFinale').textContent,'⏭️ Skip to Finale');
 g.run('renderGenStreamKey()');
 assert(g.$('#gStreamKey').classList.contains('hidden'));
 assert.equal(g.$('#gStreamKeyValue').textContent,'');
});

test('generator key section requires the organizer password and makes no locked changes',async()=>{
 const html=fs.readFileSync(path.join(root,'index.src.html'),'utf8');
 const start=html.indexOf('<div class="panel hidden streamkeysec" id="gStreamKey">');
 assert(start>html.indexOf('<section id="gen"'));
 assert(start<html.indexOf('<section id="card"'));
 const g=generatorRuntime(false);
 g.run('renderGenStreamKey()');
 assert(g.$('#gStreamKey').classList.contains('hidden'));
 assert.equal(g.$('#gStreamKeyValue').textContent,'');
 await g.run('copyGenStreamUrl()');
 g.run('rotateGenStreamPrompt()');
 await g.run('rotateGenStreamKey(JSON.stringify(G.cards))');
 assert.equal(g.calls.length,0);assert.equal(g.env.copied.length,0);assert.equal(g.env.dialog,null);
 g.env.password='test-password';g.run('renderGenStreamKey()');
 assert(!g.$('#gStreamKey').classList.contains('hidden'));
 assert(!g.$('#gStreamKeyValue').textContent.includes(KEY));
 assert(g.$('#gStreamKeyValue').textContent.includes('•'));
 await g.run('copyGenStreamUrl()');
 assert.deepEqual(g.env.copied,['https://radio.example/stream.mp3?key='+KEY]);
 g.env.password='wrong-password';
 await g.run('rotateGenStreamKey(JSON.stringify(G.cards))');
 assert.equal(g.env.G.cards[0].sk,KEY);
 assert(g.$('#gStreamKey').classList.contains('hidden'));
 assert(g.$('#gStreamKey').innerHTML===''||g.$('#gRotatedLinks').innerHTML==='');
 assert.equal(g.B.localStreamKeys.validate(KEY,g.rows).valid,true);
});

test('generator confirms rotation, preserves signed cards, and reports re-sharing new links',async()=>{
 const g=generatorRuntime();
 const before=plain(g.env.G.cards),links=plain(g.run('G.cards.map(linkFor)'));
 g.run('renderGenStreamKey();rotateGenStreamPrompt()');
 assert(g.env.dialog);assert.equal(g.calls.length,0);
 g.env.dialog.cb('no',{remove(){}});
 assert.equal(g.calls.length,0);
 assert.deepEqual(plain(g.run('G.cards.map(linkFor)')),links);
 g.run('rotateGenStreamPrompt()');
 g.env.dialog.cb('yes',{remove(){}});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(g.calls.length,1);
 assert.deepEqual(g.calls[0],{event:'Unit Test Event',expires:before[0].skExpires,pw:'test-password'});
 const after=plain(g.env.G.cards),next=plain(g.run('G.cards.map(linkFor)'));
 assert.match(after[0].sk,/^[0-9a-f]{32}$/);assert.match(after[0].skTest,/^[0-9a-f]{32}$/);
 assert.notEqual(after[0].sk,KEY);assert.notEqual(after[0].skTest,'f'.repeat(32));
 for(let i=0;i<before.length;i++){
   assert.deepEqual(Object.assign({},after[i],{sk:before[i].sk,skTest:before[i].skTest}),before[i]);
   assert.equal(next[i],links[i].replace('&sk='+KEY,'&sk='+after[0].sk));
   assert(g.$('#gRotatedLinks').innerHTML.includes(g.env.esc(next[i])));
   for(const link of [links[i],next[i]]){
     const h=new URLSearchParams(new URL(link).hash.slice(1));
     const rt=runtime('#'+h.toString());rt.run('route()');
     assert.equal(rt.env.tamper.length,0);assert.equal(rt.env.C.id,before[i].id);
   }
 }
 assert.equal(g.B.localStreamKeys.validate(KEY,g.rows).reason,'unknown');
 assert.equal(g.B.localStreamKeys.validate('f'.repeat(32),g.rows).reason,'unknown');
 assert.equal(g.B.localStreamKeys.validate(after[0].sk,g.rows).reason,'ok');
 assert.equal(g.B.localStreamKeys.validate(after[0].skTest,g.rows).reason,'ok');
 assert.equal(g.$('#gStreamRotated').textContent,'Radio key rotated — old links can no longer play the radio. Re-share these new links with every team.');
 assert.deepEqual(JSON.parse(g.env.localStorage.getItem('xlb:gen')).cards,after);
});

test('generator explains missing keys and disables rotation when saved links cannot be rebuilt',async()=>{
 let g=generatorRuntime();
 g.env.G.cards.forEach(c=>delete c.sk);
 g.run('renderGenStreamKey()');
 assert.match(g.$('#gStreamKeyMsg').textContent,/current radio listening key is not available/);
 assert.equal(g.$('#gStreamKeyValue').textContent,'');
 assert(g.$('#gStreamReveal').disabled);assert(g.$('#gStreamCopy').disabled);
 for(const change of [G=>{G.cards=[]},G=>{delete G.cards[0].items},G=>{G.cards=[null]},G=>{delete G.cards[0].skExpires}]){
   g=generatorRuntime();change(g.env.G);
   g.run('renderGenStreamKey();rotateGenStreamPrompt()');
   await g.run('rotateGenStreamKey(JSON.stringify(G.cards))');
   assert(g.$('#gStreamRotate').disabled);
   assert.match(g.$('#gStreamKeyMsg').textContent,/Rotate is unavailable/);
   assert.equal(g.calls.length,0);assert.equal(g.env.dialog,null);
 }
});

test('anonymous rotate_stream_key is denied by the mocked server and the migration revokes access',async()=>{
 const createBoardMock=require(path.join(root,'tests','board-mock.js'));
 const mock=await createBoardMock();
 try{
   const res=await fetch(mock.url+'/rest/v1/rpc/rotate_stream_key',{method:'POST',headers:{apikey:'local','Content-Type':'application/json'},
     body:JSON.stringify({p_event:'Unit Test Event',p_card_id:'UNIT1',p_test:true,p_admin_token:'c'.repeat(32)})});
   assert.equal(res.status,401);
   const data=await res.json();assert.equal(data.code,'42501');assert.match(data.message,/permission denied/);
   assert.deepEqual(mock.streamKeys,{});
 }finally{await mock.close()}
 const sql=fs.readFileSync(path.join(root,'migrations','v6b_stream_key_generator_rotate.sql'),'utf8').replace(/--.*$/gm,'').trim();
 assert.match(sql,/REVOKE EXECUTE ON FUNCTION public\.rotate_stream_key\(text,text,boolean,text\) FROM anon, authenticated;/);
 assert(!/register_stream_key|validate_stream_key|event_stream_key_status|DROP\s/i.test(sql));
});

test('readable CORS HEAD probe accepts empty 200 audio/mpeg and directly rejects 403',async()=>{
 const original=global.fetch;
 try{
   for(const status of [200,403]){
     let denied=0,fallbacks=0;
     global.fetch=async(url,opts)=>{
       assert.equal(opts.method,'HEAD');assert.equal(opts.mode,'cors');assert.equal(opts.credentials,'omit');
       return new Response(null,{status,headers:{'Access-Control-Allow-Origin':'*',...(status===200?{'Content-Type':'audio/mpeg'}:{})}});
     };
     const p=CP.createStreamProbe();
     await p.check('https://radio.example/stream.mp3?key='+KEY,KEY,async()=>{fallbacks++;return null},()=>denied++);
     assert.equal(denied,status===403?1:0);assert.equal(fallbacks,0);p.cancel();
   }
 }finally{global.fetch=original}
});

module.exports=async function(report){
 const out=[];
 for(const t of tests){
   try{await t.fn();out.push({name:t.name,pass:true});report(t.name,true)}
   catch(e){out.push({name:t.name,pass:false});report(t.name,false,e&&e.stack||String(e))}
 }
 return out;
};
if(require.main===module)module.exports((n,p,e)=>console.log((p?'PASS':'FAIL')+' '+n+(e?' — '+e:''))).then(r=>{const f=r.filter(x=>!x.pass).length;console.log('stream key unit '+r.length+': '+(r.length-f)+' passed, '+f+' failed');process.exit(f?1:0)});
