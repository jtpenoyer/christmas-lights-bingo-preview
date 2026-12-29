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
 vm.runInContext(maps+"\nvar radioBaseUrl='',radioDenied=false,radioIdentity='',radioCurrentKey='',adminStreamReveal=false,adminStreamBusy=false;\n"+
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

module.exports=async function(report){
 const out=[];
 for(const t of tests){
   try{await t.fn();out.push({name:t.name,pass:true});report(t.name,true)}
   catch(e){out.push({name:t.name,pass:false});report(t.name,false,e&&e.stack||String(e))}
 }
 return out;
};
if(require.main===module)module.exports((n,p,e)=>console.log((p?'PASS':'FAIL')+' '+n+(e?' — '+e:''))).then(r=>{const f=r.filter(x=>!x.pass).length;console.log('stream key unit '+r.length+': '+(r.length-f)+' passed, '+f+' failed');process.exit(f?1:0)});
