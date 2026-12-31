(function(){
'use strict';
var $=function(s,r){return (r||document).querySelector(s)};
var esc=function(s){return String(s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})};
var CP=window.CardPacks;
var EVENT_CONFIG=CP.resolveEventConfig({});
var PACK=CP.getCardPack(EVENT_CONFIG.pack_id)||CP.getCardPack();
function packTheme(){return (PACK&&PACK.default_theme)||Object.keys((PACK&&PACK.themes)||{})[0]}
function genTheme(){return pc('generator_theme')||packTheme()}
function themeOr(k){return THEMES[k]||THEMES[packTheme()]||THEMES[Object.keys(THEMES)[0]]}
function pc(k,v){return CP.resolvePackCopy(PACK,k,v)}
var LEGACY_DEFAULT_ITEMS=PACK.legacy_items;
var DEFAULT_ITEMS=PACK.items;
/* Card links encode default items by their position in the ORIGINAL list
   (LEGACY_DEFAULT_ITEMS, which still includes the retired S'mores entry),
   so cards issued before S'mores was removed keep decoding to the same items. */
/* Word / phrase sign squares (signs that spell a word or greeting). Capped per card. */
var WORD_ITEMS=PACK.word_items||[];
var WORD_CAP=PACK.word_cap||3;
function itemLabel(x){var s=String(x||'').trim();var m=/^((?:\p{Extended_Pictographic}|\p{Emoji_Presentation}|[\u200d\ufe0f\u20e3]|\p{Emoji_Modifier}|\p{Regional_Indicator})+)\s+(.+)$/u.exec(s);return (m?m[2]:s).trim()}
function wordLabel(x){return itemLabel(x).toLowerCase().replace(/\s*\(the word\)\s*$/,'').replace(/[!.,]+$/,'').trim()}
function isWordItem(x){if(WORD_ITEMS.indexOf(String(x||'').trim())>=0)return true;var lab=wordLabel(x);for(var i=0;i<WORD_ITEMS.length;i++){if(wordLabel(WORD_ITEMS[i])===lab)return true}return false}
function wordCount(items){return (items||[]).filter(isWordItem).length}
/* Pick NEED items from a pre-shuffled list with at most WORD_CAP word/phrase squares.
   Graceful fallback: if the list does not have enough non-word items to fill the card,
   extra word/phrase items are used so the card is still complete. */
function pickBalanced(shuffled,need){var pick=[],words=0,skipped=[],i,x;for(i=0;i<shuffled.length&&pick.length<need;i++){x=shuffled[i];if(isWordItem(x)){if(words<WORD_CAP){pick.push(x);words++}else skipped.push(x)}else pick.push(x)}for(i=0;i<skipped.length&&pick.length<need;i++)pick.push(skipped[i]);return pick}
var THEMES=PACK.themes;
var THEME_KEYS=Object.keys(THEMES);
var LINES=(function(){var L=[];for(var r=0;r<5;r++)L.push([0,1,2,3,4].map(function(c){return r*5+c}));for(var c=0;c<5;c++)L.push([0,1,2,3,4].map(function(r){return r*5+c}));L.push([0,6,12,18,24]);L.push([4,8,12,16,20]);return L})();
function all(m,idx){return idx.every(function(i){return m[i]})}
function linesDone(m){return LINES.filter(function(l){return all(m,l)})}
function nLines(n){return function(m){var d=linesDone(m);if(d.length<n)return null;var s={};d.forEach(function(l){l.forEach(function(i){s[i]=1})});return Object.keys(s).map(Number)}}
function shape(idx){return function(m){return all(m,idx)?idx:null}}
var FRAME=[0,1,2,3,4,5,9,10,14,15,19,20,21,22,23,24];
var GOALS={
 line:{name:"Single Line",desc:"Any row, column, or diagonal",test:nLines(1)},
 two:{name:"Two Lines",desc:"Any 2 rows/columns/diagonals",test:nLines(2)},
 three:{name:"Three Lines",desc:"Any 3 rows/columns/diagonals",test:nLines(3)},
 corners:{name:"Four Corners",desc:"All 4 corner squares",test:shape([0,4,20,24])},
 x:{name:"The Big X",desc:"Both diagonals",test:shape([0,6,12,18,24,4,8,16,20])},
 plus:{name:"Plus Sign",desc:"Middle row + middle column",test:shape([10,11,12,13,14,2,7,17,22])},
 frame:{name:"Picture Frame",desc:"Every square around the outside edge",test:shape(FRAME)},
 blackout:{name:"Blackout",desc:"Every single square!",test:function(m){var a=[];for(var i=0;i<25;i++)a.push(i);return all(m,a)?a:null}}
};
// ---------- encoding ----------
function b64e(s){var b=new TextEncoder().encode(s),bin='';for(var i=0;i<b.length;i++)bin+=String.fromCharCode(b[i]);return btoa(bin).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')}
function b64d(s){s=s.replace(/-/g,'+').replace(/_/g,'/');while(s.length%4)s+='=';var bin=atob(s),b=new Uint8Array(bin.length);for(var i=0;i<bin.length;i++)b[i]=bin.charCodeAt(i);return new TextDecoder().decode(b)}
// ---------- signing: HMAC-SHA256 keyed with a build constant (tamper *evidence*, not secrecy: the key ships in the file) ----------
var SIGN_KEY='__SIGN_KEY__';
var SHA_K=(function(){var k=[],n=2;while(k.length<64){var pr=true;for(var d=2;d*d<=n;d++)if(n%d==0){pr=false;break}if(pr){var c=Math.cbrt(n);k.push(Math.floor((c-Math.floor(c))*4294967296)|0)}n++}return k})();
function sha256(m){var H=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19],l=m.length,bl=((l+8)>>6)+1<<6,p=new Uint8Array(bl),W=new Int32Array(64),i,o;
 p.set(m);p[l]=0x80;var bits=l*8;p[bl-4]=bits>>>24;p[bl-3]=bits>>>16&255;p[bl-2]=bits>>>8&255;p[bl-1]=bits&255;p[bl-5]=Math.floor(l/536870912)&255;
 function r(x,n){return x>>>n|x<<(32-n)}
 for(o=0;o<bl;o+=64){for(i=0;i<16;i++)W[i]=p[o+i*4]<<24|p[o+i*4+1]<<16|p[o+i*4+2]<<8|p[o+i*4+3];
  for(i=16;i<64;i++){var a=W[i-15],b=W[i-2];W[i]=W[i-16]+(r(a,7)^r(a,18)^(a>>>3))+W[i-7]+(r(b,17)^r(b,19)^(b>>>10))|0}
  var A=H[0],B=H[1],Cc=H[2],D=H[3],E=H[4],F=H[5],Gg=H[6],Hh=H[7];
  for(i=0;i<64;i++){var t1=Hh+(r(E,6)^r(E,11)^r(E,25))+(E&F^~E&Gg)+SHA_K[i]+W[i]|0,t2=(r(A,2)^r(A,13)^r(A,22))+(A&B^A&Cc^B&Cc)|0;Hh=Gg;Gg=F;F=E;E=D+t1|0;D=Cc;Cc=B;B=A;A=t1+t2|0}
  H[0]=H[0]+A|0;H[1]=H[1]+B|0;H[2]=H[2]+Cc|0;H[3]=H[3]+D|0;H[4]=H[4]+E|0;H[5]=H[5]+F|0;H[6]=H[6]+Gg|0;H[7]=H[7]+Hh|0}
 var out=new Uint8Array(32);for(i=0;i<8;i++){out[i*4]=H[i]>>>24;out[i*4+1]=H[i]>>>16&255;out[i*4+2]=H[i]>>>8&255;out[i*4+3]=H[i]&255}return out}
function hmacHex(key,msg){var te=new TextEncoder(),k=te.encode(key);if(k.length>64)k=sha256(k);var kp=new Uint8Array(64);kp.set(k);var m=te.encode(msg),ip=new Uint8Array(64+m.length),op=new Uint8Array(96);
 for(var i=0;i<64;i++){ip[i]=kp[i]^0x36;op[i]=kp[i]^0x5c}ip.set(m,64);op.set(sha256(ip),64);return Array.from(sha256(op)).map(function(b){return(b<16?'0':'')+b.toString(16)}).join('')}
function sig(msg){return hmacHex(SIGN_KEY,msg).slice(0,16)}
// organizer code -> codeKey (what the generator stores; never the plaintext) -> per-card fingerprint
function orgKey(code){return sig('ock|'+String(code).trim().toLowerCase())}
function orgHashK(id,key){return sig('oc|'+id+'|'+key).slice(0,10)}
function orgHash(id,code){return orgHashK(id,orgKey(code))}
function encodeCard(c){var o={v:1,id:c.id,e:c.event,t:c.team,g:c.goal,th:c.theme,f:c.free?1:0};if(c.ct)o.ct=c.ct;if(c.oh)o.oh=c.oh;if(c.q!=null&&c.q>=0)o.q=c.q|0;
 var idx=c.items.map(function(x){return LEGACY_DEFAULT_ITEMS.indexOf(x)});
 if(idx.every(function(i){return i>=0}))o.d=idx.map(function(i){return i.toString(36)}).join('.');else o.i=c.items.map(function(x,k){return idx[k]>=0?idx[k]:x});
 return b64e(JSON.stringify(o))}
function decodeCard(s){var o=JSON.parse(b64d(s));var items=o.d!=null?o.d.split('.').map(function(x){return LEGACY_DEFAULT_ITEMS[parseInt(x,36)]}):(o.i||[]).map(function(x){return typeof x==='number'?LEGACY_DEFAULT_ITEMS[x]:x});
 if(!o.id||!items||items.length<24||items.some(function(x){return typeof x!=='string'}))throw new Error('bad card');
 return {id:o.id,event:o.e||pc('event_default'),team:o.t||'Team',goal:GOALS[o.g]?o.g:'line',theme:THEMES[o.th]?o.th:(PACK.default_theme||THEME_KEYS[0]),free:!!o.f,items:items,ct:o.ct||0,oh:o.oh||'',q:(o.q>=0?o.q|0:-1),raw:s}}
function cardFrag(c,tok){var p=c.raw||encodeCard(c),f='c='+p+'&s='+sig('c|'+p),w=tok!=null?tok:c.wt;if(w)f+='&wt='+encodeURIComponent(w);return f}
function marksToStr(m){var n=0;for(var i=0;i<25;i++)if(m[i])n+=Math.pow(2,i);return n.toString(36)}
function strToMarks(s){var n=parseInt(s,36)||0,m=[];for(var i=0;i<25;i++){m.push(Math.floor(n/Math.pow(2,i))%2==1)}return m}
function baseUrl(){return defaultBase()}
function cardUrl(c,base){return (base||baseUrl())+'#'+cardFrag(c)}
// ---------- trivia ----------
var QBANK=(function(){try{var k='xlb-q-2026',raw=atob('__QBANK__'),b=new Uint8Array(raw.length),i;for(i=0;i<raw.length;i++)b[i]=raw.charCodeAt(i)^k.charCodeAt(i%k.length);return JSON.parse(new TextDecoder().decode(b))}catch(e){return []}})();
var TEST_BANK=PACK.test_trivia||[];
var Q_SECS=15,qTimer=null,qPromptOpen=false;
function qTestMode(){return /(?:^|[?#&])qtest=1(?:&|$)/.test(location.hash)||/(?:^|[?&])qtest=1(?:&|$)/.test(location.search)}
function hashStr(s){var n=0;for(var i=0;i<s.length;i++)n=(n*33+s.charCodeAt(i))>>>0;return n}
function qidFromId(id){return QBANK.length?hashStr(String(id))%QBANK.length:0}
function assignQ(c){if(!(c.q>=0&&c.q<QBANK.length))c.q=qidFromId(c.id);return c}
function qDeckFor(c,test){var n=(test?TEST_BANK:QBANK).length,start,rest=[],i,j,t,rng;if(!n)return[];
 start=test?(((c&&c.q>=0?c.q:0)%n)+n)%n:((c&&c.q>=0&&c.q<n)?c.q|0:qidFromId(c&&c.id));
 for(i=0;i<n;i++)if(i!==start)rest.push(i);
 rng=mulberry(hashStr(((c&&c.id)||'')+'|qdeck|'+(c&&c.q||0)+'|'+(test?'t':'r')));
 for(i=rest.length-1;i>0;i--){j=Math.floor(rng()*(i+1));t=rest[i];rest[i]=rest[j];rest[j]=t}
 return [start].concat(rest)}
function qDeck(c){return qDeckFor(c||C,qTestMode())}
function qBank(){return qTestMode()?TEST_BANK:((PACK.trivia&&PACK.trivia.length)?PACK.trivia:QBANK)}
function getQ(c){c=c||C;var bank=qBank(),deck=qDeck(c),k=(S&&S.qAttempt)|0;if(!bank.length||!deck.length)return TEST_BANK[0];return bank[deck[k%deck.length]]}
function qOrder(c,qi){var rng=mulberry(hashStr((c.id||'')+'|qopt|'+(c.q||0)+'|'+qi)),a=[0,1,2,3];for(var i=3;i>0;i--){var j=Math.floor(rng()*(i+1)),t=a[i];a[i]=a[j];a[j]=t}return a}
function qExtras(){return qTestMode()?'&qtest=1':''}
function adminExtras(){return adminTokOk(adminTok)?'&at='+adminTok:''}
function radioExtras(){
 var h=location.hash.slice(1),out='';
 h.split('&').forEach(function(p){if(p.indexOf('stream=')===0&&out.indexOf('&stream=')<0)out+='&'+p});
 var k=typeof cardStreamKey==='function'&&C?cardStreamKey():CP.streamLinkKey(location,false);
 if(CP.isStreamKey(k))out+='&sk='+k;
 return out;
}
function resignCard(){delete C.raw;var extras=location.hash.indexOf('#c=')===0?radioExtras()+startGateExtras():'';try{history.replaceState(null,'',location.pathname+location.search+'#'+cardFrag(C)+qExtras()+adminExtras()+extras)}catch(e){location.hash=cardFrag(C)+qExtras()+adminExtras()+extras}C.raw=encodeCard(C)}
function cellToItem(i){if(C.free){if(i===12)return -1;return i>12?i-1:i}return i}
function lastSwappable(){var ord=S.markOrder||[];for(var k=ord.length-1;k>=0;k--){var i=ord[k];if(S.marks[i]&&!(C.free&&i===12))return i}
 for(var i=24;i>=0;i--)if(S.marks[i]&&!(C.free&&i===12))return i;return -1}
function unusedItems(){var on={},pool=DEFAULT_ITEMS.slice();C.items.forEach(function(x){on[x]=1;if(DEFAULT_ITEMS.indexOf(x)<0)pool.push(x)});return pool.filter(function(x){return !on[x]})}
// ---------- rng ----------
function mulberry(a){return function(){a|=0;a=a+0x6D2B79F5|0;var t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
function rid(n){var A="ABCDEFGHJKLMNPQRSTUVWXYZ23456789",a=new Uint32Array(n),s='';(window.crypto||{}).getRandomValues?crypto.getRandomValues(a):a.forEach(function(_,i){a[i]=Math.random()*1e9});for(var i=0;i<n;i++)s+=A[a[i]%A.length];return s}
// ---------- storage ----------
function appStore(kind){
 if(typeof window!=='undefined'&&window.XLBStorage)return window.XLBStorage[kind];
 return kind==='session'?sessionStorage:localStorage;
}
function lsGet(k,d){try{var v=appStore('local').getItem(k);return v?JSON.parse(v):d}catch(e){return d}}
function lsSet(k,v){try{appStore('local').setItem(k,JSON.stringify(v))}catch(e){}}
// ---------- ui helpers ----------
function hideToast(){var t=$('#toast');clearTimeout(toastT);t.style.opacity=0;t.classList.add('hidden')}
var toastT;function toast(msg,ms){var t=$('#toast');t.textContent=msg;t.classList.remove('hidden');t.style.opacity=1;clearTimeout(toastT);toastT=setTimeout(function(){t.style.opacity=0;setTimeout(function(){t.classList.add('hidden')},300)},ms||1800)}
function modal(html,onclick){var m=document.createElement('div');m.className='modal';m.innerHTML='<div class="box">'+html+'</div>';document.body.appendChild(m);
 m.addEventListener('click',function(e){var a=e.target.closest('[data-act]');if(a){onclick&&onclick(a.getAttribute('data-act'),m,a)}else if(e.target===m&&m.dataset.soft){m.remove()}});return m}
function setTheme(th){document.body.setAttribute('data-theme',th);var meta=$('meta[name=theme-color]');if(meta)meta.content=getComputedStyle(document.body).getPropertyValue('--bg').trim()||'#b3121f';buildLights();buildSnow(th)}
function buildLights(){document.querySelectorAll('.lights').forEach(function(el){var th=THEMES[document.body.getAttribute('data-theme')]||themeOr();var n=Math.max(8,Math.round(innerWidth/26));var h='';for(var i=0;i<n;i++)h+='<i class="bulb" style="--c:'+th.bulbs[i%th.bulbs.length]+';--d:'+(-(i*0.37)%1.6).toFixed(2)+'s"></i>';el.innerHTML=h})}
var snowTheme=null;function buildSnow(th){snowTheme=th;document.querySelectorAll('.snow').forEach(function(el){var screen=el.closest('.screen');if(screen&&!screen.classList.contains('on')){if(el.firstChild)el.innerHTML='';return}var t=THEMES[th]||themeOr(),h='';if(matchMedia('(prefers-reduced-motion: reduce)').matches||(PACK.effects&&PACK.effects.snow===false)){el.innerHTML='';return}
 for(var i=0;i<t.nfl;i++){var dur=6+Math.random()*8;h+='<span class="flake" style="left:'+(Math.random()*100).toFixed(1)+'%;font-size:'+(8+Math.random()*14).toFixed(0)+'px;animation-duration:'+dur.toFixed(1)+'s;animation-delay:'+(-Math.random()*dur).toFixed(1)+'s;--dx:'+((Math.random()-.5)*80).toFixed(0)+'px">'+t.flakes+'</span>'}el.innerHTML=h})}
function confetti(){var em=pc('confetti');if(!em||!em.length)em=['✨'];for(var i=0;i<36;i++){var s=document.createElement('span');s.className='confetti';s.textContent=em[i%em.length];s.style.left=(innerWidth/2)+'px';s.style.top=(innerHeight/2)+'px';
 var a=Math.random()*Math.PI*2,r=120+Math.random()*Math.max(innerWidth,innerHeight)*.5;s.style.setProperty('--dx',Math.cos(a)*r+'px');s.style.setProperty('--dy',Math.sin(a)*r+'px');document.body.appendChild(s);setTimeout(function(x){return function(){x.remove()}}(s),2300)}}
var HYPH=PACK.hyphenation||{};
function softHyph(text){return text.replace(/[A-Za-z]{6,}/g,function(w){var h=HYPH[w.toLowerCase()];if(h&&h.replace(/-/g,'').length===w.length){var out='',k=0;for(var i=0;i<h.length;i++){if(h[i]==='-')out+='\u00AD';else out+=w[k++]}return out}
 if(w.length<9)return w;var o='';for(var j=0;j<w.length;j++){o+=w[j];if(j>=2&&j<w.length-3&&(j-2)%3===0)o+='\u00AD'}return o})}
function splitEmoji(t){var m=/^((?:\p{Extended_Pictographic}|\p{Emoji_Presentation}|[\u200d\ufe0f\u20e3]|\p{Emoji_Modifier}|\p{Regional_Indicator})+)\s+(.+)$/u.exec(t);return m?{e:m[1],t:m[2]}:{e:'',t:t}}
async function copyText(t){try{await navigator.clipboard.writeText(t);return true}catch(e){var ta=document.createElement('textarea');ta.value=t;ta.style.position='fixed';ta.style.opacity=0;document.body.appendChild(ta);ta.select();var ok=false;try{ok=document.execCommand('copy')}catch(_){}ta.remove();return ok}}
async function shareOrCopy(data,label){if(navigator.share){try{await navigator.share(data);return}catch(e){if(e&&e.name==='AbortError')return}}
 var ok=await copyText((data.text?data.text+(data.url?'\n':''):'')+(data.url||''));toast(ok?'📋 Copied! Paste it into a text or email.':'Could not copy, long-press the link to copy it.',2600)}
function fmtLocal(d){if(typeof BingoBoard!=='undefined'&&BingoBoard.fmtLocal)return BingoBoard.fmtLocal(d);try{return new Intl.DateTimeFormat(undefined,{weekday:'short',year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',timeZoneName:'short'}).format(d)}catch(e){return d.toString()}}
function fmtUtc(d){if(typeof BingoBoard!=='undefined'&&BingoBoard.fmtUtc)return BingoBoard.fmtUtc(d);d=d instanceof Date?d:new Date(d);function z(n){return (n<10?'0':'')+n}return d.getUTCFullYear()+'-'+z(d.getUTCMonth()+1)+'-'+z(d.getUTCDate())+' '+z(d.getUTCHours())+':'+z(d.getUTCMinutes())+':'+z(d.getUTCSeconds())+' UTC'}
function fmtShortTime(d){if(typeof BingoBoard!=='undefined'&&BingoBoard.fmtClock)return BingoBoard.fmtClock(+d,false);try{return new Intl.DateTimeFormat(undefined,{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(d)}catch(e){function z(n){return (n<10?'0':'')+n}return z(d.getHours())+':'+z(d.getMinutes())+':'+z(d.getSeconds())}}

// =============== CARD ===============
var adminTok='';
var C=null,S=null,verifyMode=false,lastTap={i:-1,t:0,wasMarked:false},promptOpen=false;
var remotePrimary=null,remoteTriviaUntil=0,cardSyncSub=null,lastSeenRev=0,lastSeenLocked=false;
function myDeviceId(){return (typeof BingoBoard!=='undefined'&&BingoBoard.getDeviceId)?BingoBoard.getDeviceId():'local_dev'}
function isPrimaryDevice(){return !verifyMode&&(!remotePrimary||remotePrimary===myDeviceId())}
function stopCardSync(){if(cardSyncSub){try{cardSyncSub()}catch(e){}cardSyncSub=null}}
function syncIntervalMs(){try{var p=new URLSearchParams(location.search).get('syncMs');if(p&&+p>=50)return +p}catch(e){}return (typeof BingoBoard!=='undefined'&&BingoBoard.CARD_POLL_MS)||10000}
function stateKey(){return 'xlb:card:'+C.id+(qTestMode()?':test':'')}
function zeroTs(){var t=[],i;for(i=0;i<25;i++)t.push(0);return t}
function defaultState(){var m=[];for(var i=0;i<25;i++)m.push(false);if(C.free)m[12]=true;return {marks:m,cellTs:zeroTs(),locked:null,theme:null,seenHelp:false,markOrder:[],items:null,qAttempt:0,qStart:null,qClosed:false}}
function save(){if(!verifyMode)lsSet(stateKey(),S)}
function cellItems(){var it=C.items.slice(0,C.free?24:25);if(C.free)it.splice(12,0,null);return it}
var tamper=[];
function openCard(c,verify,problems){stopCardSync();remotePrimary=null;remoteTriviaUntil=0;lastSeenRev=0;lastSeenLocked=false;C=c;verifyMode=!!verify;tamper=problems||[];
 try{if(typeof BingoBoard!=='undefined'&&BingoBoard.setActiveCard)BingoBoard.setActiveCard((verifyMode||tamper.length)?null:C,qTestMode())}catch(e){}
 if(verify){S=defaultState();S.marks=strToMarks(verify.m);if(C.free)S.marks[12]=true;S.locked=verify.ts?{ms:+verify.ts,iso:new Date(+verify.ts).toISOString(),local:fmtLocal(new Date(+verify.ts))}:null}
 else{S=lsGet(stateKey(),null)||defaultState();if(!S.marks||S.marks.length!==25)S=defaultState();if(!Array.isArray(S.cellTs)||S.cellTs.length!==25)S.cellTs=zeroTs();if(C.free)S.marks[12]=true;if(!S.markOrder)S.markOrder=[];if(!(S.qAttempt>=0))S.qAttempt=0;
  if(S.items&&S.items.length===C.items.length&&S.items.join('\0')!==C.items.join('\0')){C.items=S.items.slice();resignCard()}}
 assignQ(C);
 document.title=(qTestMode()?'TEST MODE · ':'')+C.team+' – '+C.event;
 show('card');setTheme(S.theme||C.theme);document.body.classList.toggle('test-mode',qTestMode());
 var tb=$('#testBanner');if(tb){tb.classList.toggle('hidden',!qTestMode());if(qTestMode())tb.textContent='🧪 TEST MODE — dummy question; marks stay on this test card';}
 var g=GOALS[C.goal];
 var bn=$('#cBanner');if(bn)bn.textContent=cardBanner(C);$('#cTeam').textContent=C.team;$('#cGoal').textContent='🎯 Goal: '+g.name;
 $('#verifyBanner').classList.toggle('hidden',!verifyMode);
 if(verifyMode)$('#verifyBanner').textContent='🔍 Verification view (read-only) of '+C.team+"'s card"+(S.locked?' — locked '+S.locked.local:'');
 $('#tamperBanner').classList.toggle('hidden',!tamper.length);$('#tamperBanner').textContent='';if(tamper.length)$('#tamperBanner').textContent='⚠️ MODIFIED CARD: '+tamper.join(' ')+' Not valid as an official result. Ask the organizer for the original link.';
 var gh='',its=cellItems();
 its.forEach(function(t,i){if(t===null){gh+='<div class="cell free marked" data-i="'+i+'"><div class="txt"><span class="em">'+esc(pc('free_icon'))+'</span>'+esc(pc('free_text'))+'</div></div>'}else{var p=splitEmoji(t);gh+='<div class="cell" data-i="'+i+'"><div class="txt">'+(p.e?'<span class="em">'+esc(p.e)+'</span>':'')+'<span class="lbl" data-p="'+esc(p.t)+'" data-h="'+esc(softHyph(p.t))+'">'+esc(p.t)+'</span></div></div>'}});
 $('#grid').innerHTML=gh;
 resetCardFlip();render();layoutCard();setupFinaleForCard();renderSyncHealth(typeof BingoBoard!=='undefined'&&BingoBoard.getSyncHealth?BingoBoard.getSyncHealth().state:'');refreshRadioUrl();syncRadioMetadataContext();setupStartingGun();if(!verifyMode){if(!marksBlockedByStart())queueBoardReport();startCardSync();}
 if(!verifyMode&&!S.seenHelp&&!S.locked&&!S.qStart){S.seenHelp=true;save();setTimeout(showHelp,350)}
 if(!verifyMode&&!S.locked&&S.qStart)setTimeout(resumeTrivia,400);
}
function goalResult(){return GOALS[C.goal].test(S.marks)}
function render(){var win=goalResult(),ws={};(win||[]).forEach(function(i){ws[i]=1});
 document.querySelectorAll('#grid .cell').forEach(function(el){var i=+el.dataset.i;el.classList.toggle('marked',!!S.marks[i]);el.classList.toggle('win',!!ws[i]&&!!S.marks[i])});
 $('#card').classList.toggle('card-locked',!!S.locked);
 $('#lockBanner').classList.toggle('hidden',!S.locked);if(S.locked)$('#lockBanner').textContent='🔒 Locked in '+S.locked.local;
 $('#btnLock').classList.toggle('hidden',!(win&&!S.locked&&isPrimaryDevice())||verifyMode||marksBlockedByStart());
 var rb=$('#roleBanner');if(rb)rb.classList.toggle('hidden',verifyMode||!!S.locked||!remotePrimary||isPrimaryDevice());
 var secondary=!(verifyMode||!!S.locked||!remotePrimary||isPrimaryDevice());
 var bp=$('#backRolePrimary');if(bp)bp.classList.toggle('hidden',secondary||verifyMode);
 var bt=$('#backTeam');if(bt&&bt.textContent!==C.team)bt.textContent=C.team;
 $('#btnCert').classList.toggle('hidden',!S.locked);
 var fc=$('#cFooter');if(fc)fc.classList.toggle('empty',($('#btnLock').classList.contains('hidden'))&&($('#btnCert').classList.contains('hidden')));
 $('#btnMenu').classList.toggle('hidden',verifyMode);
}
function onCellTap(e){var el=e.target.closest('.cell');if(!el||verifyMode)return;if(marksBlockedByStart())return;var i=+el.dataset.i,now=Date.now();
 if(S.locked){toast('🔒 This card is locked in. Tap 🏆 for the certificate.');return}
 if(C.free&&i===12){toast('⭐ Free space! Always marked.');lastTap={i:-1,t:0};return}
 var wasMarked=!!S.marks[i];
 if(!Array.isArray(S.cellTs)||S.cellTs.length!==25)S.cellTs=zeroTs();
 if(!wasMarked){S.marks[i]=true;S.cellTs[i]=Math.max(now,(S.cellTs[i]||0)+1);if(S.markOrder)S.markOrder.push(i);lastTap={i:i,t:now,wasMarked:false};if(navigator.vibrate)navigator.vibrate(18);commit(true);return}
 if(lastTap.i===i&&lastTap.wasMarked&&now-lastTap.t<450){S.marks[i]=false;S.cellTs[i]=Math.max(now,(S.cellTs[i]||0)+1);if(S.markOrder)S.markOrder=S.markOrder.filter(function(x){return x!==i});lastTap={i:-1,t:0};if(navigator.vibrate)navigator.vibrate([10,40,10]);toast('↩️ Square un-marked');commit(false);return}
 lastTap={i:i,t:now,wasMarked:true};
 if(now-(onCellTap.hintT||0)>4000){onCellTap.hintT=now;setTimeout(function(){if(lastTap.i===i&&lastTap.t===now)toast('Double-tap a marked square to un-mark it')},460)}
}
function boardWriteKey(){try{if(C&&C.wt&&/^[0-9a-f]{32}$/.test(C.wt))return C.wt;return ''}catch(e){return ''}}
function queueBoardReport(extra){try{if(startGun&&marksBlockedByStart())return;if(typeof BingoBoard==='undefined'||!C||!S||verifyMode||(tamper&&tamper.length))return;var opts=Object.assign({test:qTestMode(),wk:boardWriteKey(),verify:verifyMode,tamper:tamper&&tamper.length},extra||{});if(BingoBoard.syncProgress)BingoBoard.syncProgress(C,S,opts);else BingoBoard.reportProgress(C,S,opts)}catch(e){}}
function startCardSync(){stopCardSync();if(typeof BingoBoard==='undefined'||!BingoBoard.subscribeCardState||!C||verifyMode||(tamper&&tamper.length))return;var wt=boardWriteKey();if(!wt)return;cardSyncSub=BingoBoard.subscribeCardState(C,qTestMode(),wt,applyRemoteState,{intervalMs:syncIntervalMs()})}
function applyRemoteState(st){
  if(!C||!S||verifyMode||!st)return;
  if(st.card_id&&String(st.card_id)!==String(C.id))return;
  if(st.test!==undefined&&!!st.test!==qTestMode())return;
  if(!Array.isArray(S.cellTs)||S.cellTs.length!==25)S.cellTs=zeroTs();
  var prevPrimary=isPrimaryDevice();
  if(st.primary_device_id!==undefined)remotePrimary=st.primary_device_id||null;
  remoteTriviaUntil=+st.trivia_until_ms||0;
  var cm=st.cell_marks,ct=st.cell_ts,i;
  if(st.locked){
    if(Array.isArray(cm)&&cm.length===25)S.marks=cm.map(Boolean);
    if(Array.isArray(ct)&&ct.length===25)S.cellTs=ct.map(function(x){return Math.max(0,+x||0)});
    if(C.free)S.marks[12]=true;
  }else if(Array.isArray(cm)&&cm.length===25){
    for(i=0;i<25;i++){
      var rt=(Array.isArray(ct)&&+ct[i]>0)?+ct[i]:0;
      var lt=+S.cellTs[i]||0;
      var rm=!!cm[i];
      if(C.free&&i===12){S.marks[12]=true;S.cellTs[12]=Math.max(lt,rt)}
      else if(rt>lt||(rt===lt&&rm&&!S.marks[i])){S.marks[i]=rm;S.cellTs[i]=rt}
    }
  }
  if(Array.isArray(st.items)&&st.items.length===C.items.length&&st.items.join('\0')!==C.items.join('\0')){
    C.items=st.items.slice();S.items=C.items.slice();resignCard();rebuildGrid();layoutCard();
  }
  if(st.locked&&!S.locked&&+st.lock_ms>0){
    clearQTimer();sessionQ(false);S.qStart=null;S.qClosed=false;promptOpen=false;qPromptOpen=false;
    document.querySelectorAll('.modal').forEach(function(x){x.remove()});
    var d=new Date(+st.lock_ms);
    S.locked={ms:+st.lock_ms,iso:fmtUtc(d),local:fmtLocal(d),tz:(Intl.DateTimeFormat().resolvedOptions().timeZone||'')};
    toast('🔒 Card locked in!');
  }else if(!st.locked&&S.locked&&lastSeenLocked&&+st.state_rev>lastSeenRev){
    S.locked=null;
    if(Array.isArray(cm)&&cm.length===25)S.marks=cm.map(Boolean);
    if(Array.isArray(ct)&&ct.length===25)S.cellTs=ct.map(function(x){return Math.max(0,+x||0)});
    if(C.free)S.marks[12]=true;
    toast('Card reset by organizer');
  }
  if(+st.state_rev>lastSeenRev)lastSeenRev=+st.state_rev;
  lastSeenLocked=!!st.locked;
  if(prevPrimary&&!isPrimaryDevice()&&!S.locked&&promptOpen&&!qPromptOpen){
    document.querySelectorAll('.modal').forEach(function(x){x.remove()});
    promptOpen=false;
  }
  commit.wasWin=!!goalResult();
  save();render();
}
function takeOverPrimaryPrompt(){
  if(!C||!S||S.locked||verifyMode||isPrimaryDevice())return;
  modal('<div style="font-size:40px">🔄📱</div><h2>Take over Lock In?</h2><p style="font-weight:700">Take over Lock In on this device? Use this if the primary phone’s battery died. Only one device can run trivia and lock in at a time.</p><div class="row"><button class="btn big" data-act="yes" id="btnTakeOverConfirm">🔄 Take over</button><button class="btn" data-act="no">Cancel</button></div>',
  async function(a,m){
    m.remove();
    if(a!=='yes')return;
    if(typeof BingoBoard==='undefined'||!BingoBoard.postClaimPrimary)return;
    var r=await BingoBoard.postClaimPrimary(C.event,C.id,qTestMode(),myDeviceId(),boardWriteKey());
    if(r&&r.ok){
      if(r.data)applyRemoteState(r.data);
      toast('✅ This device now handles Lock In!',2800);
    }else if(r&&r.status===409&&/trivia/i.test(String(r.error||''))){
      toast('⏳ Trivia is currently in progress on the primary device — try again in a few seconds.',3600);
    }else if(r&&r.status===409&&/locked/i.test(String(r.error||''))){
      if(cardSyncSub)cardSyncSub.refresh();
      toast('🔒 This card is already locked in.');
    }else{
      toast('⚠️ Could not take over Lock In right now. Check your connection.',3000);
    }
  });
}
function openLeaderboard(event,test){var u=(typeof BingoBoard!=='undefined'&&BingoBoard.boardUrl)?BingoBoard.boardUrl(event,!!test):('leaderboard.html?event='+encodeURIComponent(event||'')+(test?'&test=1':''));try{window.open(u,'_blank')}catch(e){location.href=u}}
function commit(added){var before=commit.wasWin;save();render();queueBoardReport();var win=!!goalResult();if(added&&win&&!before){if(isPrimaryDevice())setTimeout(lockPrompt,250);else toast('🎉 Goal reached! Primary device can tap Lock In.',3200)}commit.wasWin=win}
function lockPrompt(){if(marksBlockedByStart())return;if(promptOpen||S.locked||!goalResult()||!isPrimaryDevice())return;promptOpen=true;hideToast();var t=THEMES[S.theme||C.theme]||themeOr();
 modal('<div style="font-size:48px">'+esc(pc('win_emoji'))+'</div><h2>'+esc(t.bingo)+'</h2><p style="font-weight:700;font-size:17px">You completed <b>'+esc(GOALS[C.goal].name)+'</b>!<br>Lock in your card now to record your official finish time. Once locked, the card is frozen.</p><div class="row"><button class="btn big pulse" data-act="yes" style="font-size:19px">🔒 '+esc(t.yes)+'</button><button class="btn" data-act="no">🙅 '+esc(t.no)+'</button></div>',
 function(a,m){m.remove();promptOpen=false;if(a==='yes')startTrivia();else toast('OK! Tap “Lock In” whenever you are ready.',2600)})}
function clearQTimer(){if(qTimer){clearInterval(qTimer);qTimer=null}}
function qElapsed(){return S&&S.qStart?Date.now()-S.qStart:0}
function qLeft(){return Math.max(0,Q_SECS-qElapsed()/1000)}
function qSessKey(){return 'xlb:q:'+C.id+(qTestMode()?':test':'')}
function sessionQ(on){try{if(on)appStore('session').setItem(qSessKey(),'1');else appStore('session').removeItem(qSessKey())}catch(e){}}
function hasSessionQ(){try{return appStore('session').getItem(qSessKey())==='1'}catch(e){return false}}
function startTrivia(){if(marksBlockedByStart())return;if(S.locked||!goalResult()||!isPrimaryDevice())return;S.qStart=Date.now();S.qClosed=false;save();sessionQ(true);queueBoardReport({triviaActive:true,triviaUntilMs:S.qStart+Q_SECS*1000});showTrivia()}
function resumeTrivia(){if(marksBlockedByStart())return;if(!S||S.locked||!S.qStart)return;var expired=qElapsed()>=Q_SECS*1000;if(S.qClosed||!hasSessionQ()||expired){failTrivia(expired?'time':'close');return}showTrivia()}
function showTrivia(){if(S.locked||!goalResult())return;hideToast();document.querySelectorAll('.modal').forEach(function(x){x.remove()});promptOpen=true;qPromptOpen=true;
 var bank=qBank(),deck=qDeck(C),k=(S.qAttempt)|0,qi=deck.length?deck[k%deck.length]:0,Q=getQ(C),order=qOrder(C,qi);
 var opts=order.map(function(src,pos){return {pos:pos,src:src,ok:src===0,text:src===0?Q.a:Q.d[src-1]}});
 var btns=opts.map(function(o){return '<button type="button" class="qopt" data-act="ans:'+o.pos+'"'+(qTestMode()?' data-ok="'+(o.ok?1:0)+'"':'')+'>'+esc(o.text)+'</button>'}).join('');
 var wrap=(deck.length&&k>=deck.length)?'<p class="qwrap">You have already seen every trivia question. Questions will repeat.</p>':'';
 var m=modal('<div class="quiz" id="quizBox"><div class="qhat">'+esc(pc('trivia_heading'))+'</div><div class="qtimer" id="qTimer" aria-live="polite">'+Math.ceil(qLeft())+'</div><p class="qprompt">'+esc(pc('trivia_prompt'))+'</p><h2 class="qtext" id="qText">'+esc(Q.q)+'</h2>'+wrap+'<div class="qopts" id="qOpts">'+btns+'</div></div>',
  function(a,m,el){if(a.indexOf('ans:')===0){var pos=+a.slice(4),o=opts[pos];if(!o)return;clearQTimer();if(o.ok){S.qStart=null;S.qClosed=false;sessionQ(false);save();m.remove();promptOpen=false;qPromptOpen=false;lockIn()}else{m.remove();promptOpen=false;qPromptOpen=false;failTrivia('wrong')}}});
 m.querySelector('.box').classList.add('quizbox');
 clearQTimer();qTimer=setInterval(function(){var left=qLeft(),el=$('#qTimer');if(el){el.textContent=Math.ceil(left);el.classList.toggle('hurry',left<=5)}if(left<=0){clearQTimer();document.querySelectorAll('.modal').forEach(function(x){x.remove()});promptOpen=false;qPromptOpen=false;failTrivia('time')}},100)}
function failTrivia(why){clearQTimer();S.qStart=null;S.qClosed=false;S.qAttempt=(S.qAttempt||0)+1;sessionQ(false);save();hideToast();document.querySelectorAll('.modal').forEach(function(x){x.remove()});promptOpen=false;qPromptOpen=false;
 var overlay=document.createElement('div');overlay.className='humbug';overlay.innerHTML='<div class="humbugcard"><div class="humbugttl">'+esc(pc('trivia_fail_title'))+'</div><div class="humbugsub">'+(why==='wrong'?'That was not the answer.':'Time is up!')+'</div></div>';document.body.appendChild(overlay);
 setTimeout(function(){overlay.remove();applySwap(why)},1600)}
function applySwap(why){var i=lastSwappable();if(i<0){toast('No square could be swapped.');commit.wasWin=false;render();return}
 var oldTxt=cellItems()[i],ii=cellToItem(i),pool=unusedItems(),neu=null;
 if(pool.length){var rng=mulberry((hashStr(C.id+'|swap|'+(S.markOrder?S.markOrder.length:0))+(Date.now()%997))>>>0);neu=pool[Math.floor(rng()*pool.length)];C.items[ii]=neu;S.items=C.items.slice();resignCard()}
 S.marks[i]=false;if(!Array.isArray(S.cellTs)||S.cellTs.length!==25)S.cellTs=zeroTs();S.cellTs[i]=Math.max(Date.now(),(S.cellTs[i]||0)+1);if(S.markOrder)S.markOrder=S.markOrder.filter(function(x){return x!==i});save();
 rebuildGrid();commit.wasWin=false;render();layoutCard();queueBoardReport({includeItems:true,triviaActive:false});
 var msg=neu?('↩️ That square changed to a new item: '+neu):'↩️ That square was unmarked, but no unused items were left to swap in.';
 toast(msg,4200)}
function rebuildGrid(){var gh='',its=cellItems();
 its.forEach(function(t,i){if(t===null){gh+='<div class="cell free marked" data-i="'+i+'"><div class="txt"><span class="em">'+esc(pc('free_icon'))+'</span>'+esc(pc('free_text'))+'</div></div>'}else{var p=splitEmoji(t);gh+='<div class="cell" data-i="'+i+'"><div class="txt">'+(p.e?'<span class="em">'+esc(p.e)+'</span>':'')+'<span class="lbl" data-p="'+esc(p.t)+'" data-h="'+esc(softHyph(p.t))+'">'+esc(p.t)+'</span></div></div>'}});
 $('#grid').innerHTML=gh}
function lockIn(){if(marksBlockedByStart())return;if(S.locked||!goalResult()||!isPrimaryDevice())return;var ms=(typeof BingoBoard!=='undefined'&&BingoBoard.secMs)?BingoBoard.secMs(Date.now()):Math.floor(Date.now()/1000)*1000,d=new Date(ms);S.locked={ms:ms,iso:fmtUtc(d),local:fmtLocal(d),tz:(Intl.DateTimeFormat().resolvedOptions().timeZone||'')};save();render();queueBoardReport({includeItems:true,triviaActive:false});confetti();setTimeout(function(){showCert(true)},900)}

var CHEERS=PACK.cheers||{};

function eventSuffixRe(){var suf=String(pc('event_suffix')||'').trim();return suf?new RegExp('\\s*'+suf.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\s*$','i'):null}
function stripEventSuffix(s){var re=eventSuffixRe();return re?String(s).replace(re,''):String(s)}
function familyEvent(raw){var dflt=pc('event_input_default');var s=String(raw||'').trim()||dflt;s=stripEventSuffix(s).trim()||dflt;
 var suffix=pc('event_suffix')||'',max=(typeof BingoBoard!=='undefined'&&BingoBoard.EVENT_MAX)||120,nameMax=Math.max(1,max-suffix.length);
 if(typeof BingoBoard!=='undefined'&&BingoBoard.truncateTo)s=BingoBoard.truncateTo(s,nameMax);
 return s+suffix}
function familyInput(event){return stripEventSuffix(String(event||'').trim()).trim()||pc('event_input_default')}
function cardBanner(c){var s=String((c&&c.event)||pc('event_default')).trim();var suf=String(pc('event_suffix')||'').trim();if(suf&&s.toLowerCase().indexOf(suf.toLowerCase())<0)s+=' '+suf;var em=pc('banner_emoji');return em?em+' '+s+' '+em:s}
function cheerTime(locked){if(!locked)return '';var d=locked.ms!=null?new Date(+locked.ms):locked.iso?new Date(locked.iso):null;return (d&&!isNaN(+d))?fmtShortTime(d):''}
function cheerFill(tmpl,c,locked){return tmpl.replace(/\{team\}/g,(c&&c.team)||'This team').replace(/\{goal\}/g,(GOALS[c&&c.goal]||GOALS.line).name).replace(/\{time\}/g,cheerTime(locked))}
function cheerIndex(c,locked){var th=(c&&(S&&S.theme||c.theme))||packTheme(),pool=CHEERS[th]||CHEERS[packTheme()]||[];return hashStr(((c&&c.id)||'')+'|'+(locked&&locked.ms||0)+'|cheer')%pool.length}
function cheerLine(c,locked){c=c||C;locked=locked||(S&&S.locked);var th=(S&&S.theme)||(c&&c.theme)||packTheme(),pool=CHEERS[th]||CHEERS[packTheme()]||[];return cheerFill(pool[cheerIndex(c,locked)],c,locked)}
function claimFooter(){return 'Send this certificate to the group chat to claim it.\nThe official result is the lock-in time on this certificate.\nIf two teams tie, the first certificate image posted in the group chat wins.'}

function shareText(c,locked,test){return (test?'🧪 TEST '+pc('share_emoji')+' ':pc('share_emoji')+' ')+cheerLine(c,locked)}
function certText(){return shareText(C,S&&S.locked,qTestMode())}
/* Verification links are view-only, so they never carry the card's write token (&wt=). Only the play link from the generator does. */
function verifyUrl(){var w=marksToStr(S.marks)+'.'+S.locked.ms,p=C.raw||encodeCard(C);return baseUrl()+'#'+cardFrag(C,'')+'&w='+w+'&ws='+sig('w|'+p+'|'+w)}
function showCert(fresh){if(!S.locked)return;hideToast();document.querySelectorAll('.modal').forEach(function(x){x.remove()});var mini='';for(var i=0;i<25;i++)mini+='<i class="'+(S.marks[i]?'m':'')+'"></i>';
 var np=(fresh&&!verifyMode)?'<div class="northpole"><div class="npt">📲 Send it to the group chat</div><div>To claim this bingo, send the certificate now. Official result = the lock-in time. A tie goes to the first certificate image posted in the group chat.</div><button class="btn big pulse" data-act="send" id="btnNorthPole">📲 Send certificate to group chat</button></div>':'';
 var tw=tamper.length?'<div class="tamperwarn">⚠️ MODIFIED CARD: not valid as an official result</div>':'';
 var testb=qTestMode()?'<div class="testbadge">🧪 TEST MODE — not an official finish</div>':'';
 var m=modal(np+tw+testb+'<div class="cert"><div class="seal">'+esc(pc('cert_seal'))+'</div><div class="ttl">Bingo Claimed!</div><div class="big" style="margin-top:4px">'+esc(pc('cert_pending'))+'</div><div class="sm" style="margin-top:6px">This certifies that</div><div class="tm">'+esc(C.team)+'</div><div class="sm">completed</div><div class="big">🎯 '+esc(GOALS[C.goal].name)+'</div><div class="sm">and locked in at</div><div class="big">'+esc(S.locked.local)+'</div><div class="sm">'+esc(S.locked.iso)+'</div><p class="sm claim">Send this certificate to the group chat to claim it. The official result is the lock-in time above. If two teams tie, the first certificate image posted in the group chat wins.</p><div class="mini">'+mini+'</div><div class="sm">'+esc(C.event)+' · Card ID <b>'+esc(C.id)+'</b></div><div class="festoon">'+esc(pc('cert_festoon'))+'</div></div>'+
 '<div class="row">'+(verifyMode?'':'<button class="btn big" data-act="copyimg" id="btnCopyImg">📋 Copy Image</button>')+'<button class="btn" data-act="close">Close</button></div>',
 function(a,m){if(a==='close')m.remove();else if(a==='send')sendCertToGroup();else if(a==='copyimg')copyCertImage()});
 if(np)m.querySelector('.box').classList.add('fresh');
 m.dataset.soft=1}
function isIOS(){var u=navigator.userAgent||'';return /iPad|iPhone|iPod/.test(u)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)}
function smsHref(body){return (isIOS()?'sms:?&body=':'sms:?body=')+encodeURIComponent(body)}
function openUrl(u){window.__lastOpenedUrl=u;location.href=u}
function certFileName(){return 'bingo-claim-'+C.id+'.png'}
function sendCertToGroup(){var body=certText();certCanvas().toBlob(async function(blob){var f=new File([blob],certFileName(),{type:'image/png'});
 if(navigator.share){var data={title:'Bingo claimed — send to the group chat',text:body};try{if(navigator.canShare&&navigator.canShare({files:[f]}))data.files=[f]}catch(e){}
  try{await navigator.share(data);return}catch(e){if(e&&e.name==='AbortError')return}}
 openUrl(smsHref(body));toast('Opened a text message with the announcement. Use Copy Image if you also want to paste the certificate.',3200)},'image/png')}
async function copyCertImage(){certCanvas().toBlob(async function(blob){var copied=false;
 try{if(navigator.clipboard&&window.ClipboardItem){await navigator.clipboard.write([new ClipboardItem({'image/png':blob})]);copied=true}}catch(e){copied=false}
 if(copied){toast('📋 Certificate image copied');return}
 var f=new File([blob],certFileName(),{type:'image/png'});
 if(navigator.canShare){try{if(navigator.canShare({files:[f]})){await navigator.share({files:[f],title:'Bingo certificate'});toast('Opened the share sheet — save or send the image from there.',2800);return}}catch(e){if(e&&e.name==='AbortError')return}}
 showImagePreview(blob);toast('Long-press the image to save it.',2800)},'image/png')}
function showImagePreview(blob){document.querySelectorAll('.imgpreview').forEach(function(x){x.remove()});var u=URL.createObjectURL(blob),d=document.createElement('div');d.className='imgpreview';d.innerHTML='<img alt="Bingo certificate"><p>Long-press the image to save it.</p><button type="button" class="btn big" data-act="close">Close</button>';d.querySelector('img').src=u;d.addEventListener('click',function(e){if(e.target===d||e.target.getAttribute('data-act')==='close'){d.remove();URL.revokeObjectURL(u)}});document.body.appendChild(d)}
function certCanvas(){var t=(THEMES[S.theme||C.theme]||themeOr()).cert,W=1080,H=1440,cv=document.createElement('canvas');cv.width=W;cv.height=H;var x=cv.getContext('2d');
 x.fillStyle=t.bg;x.fillRect(0,0,W,H);
 var bul=(THEMES[S.theme||C.theme]||themeOr()).bulbs;var k=0;
 function bulb(px,py){x.save();x.shadowColor=bul[k%bul.length];x.shadowBlur=22;x.fillStyle=bul[k%bul.length];x.beginPath();x.ellipse(px,py,13,18,0,0,7);x.fill();x.restore();k++}
 for(var px=40;px<W;px+=60){bulb(px,30);bulb(px,H-30)}for(var py=90;py<H-60;py+=60){bulb(30,py);bulb(W-30,py)}
 function rr(X,Y,w,h,r){x.beginPath();x.moveTo(X+r,Y);x.arcTo(X+w,Y,X+w,Y+h,r);x.arcTo(X+w,Y+h,X,Y+h,r);x.arcTo(X,Y+h,X,Y,r);x.arcTo(X,Y,X+w,Y,r);x.closePath()}
 rr(70,70,W-140,H-140,40);x.fillStyle=t.paper;x.fill();x.lineWidth=14;x.strokeStyle=t.acc;x.stroke();rr(92,92,W-184,H-184,30);x.lineWidth=6;x.strokeStyle=t.acc2;x.stroke();
 x.textAlign='center';x.textBaseline='middle';var F='"Trebuchet MS","Segoe UI",system-ui,sans-serif';
 function txt(s,y,size,col,bold,maxW){x.font=(bold?'900 ':'600 ')+size+'px '+F;var sz=size;while(x.measureText(s).width>(maxW||W-240)&&sz>16){sz-=2;x.font=(bold?'900 ':'600 ')+sz+'px '+F}x.fillStyle=col;x.fillText(s,W/2,y);return sz}
 function wrapTxt(s,y,size,col,bold,maxW,lh){x.font=(bold?'900 ':'600 ')+size+'px '+F;x.fillStyle=col;var words=s.split(' '),line='',yy=y;for(var i=0;i<words.length;i++){var test=line?line+' '+words[i]:words[i];if(x.measureText(test).width>(maxW||W-260)&&line){x.fillText(line,W/2,yy);yy+=lh;line=words[i]}else line=test}if(line){x.fillText(line,W/2,yy);yy+=lh}return yy}
 if(qTestMode())txt('🧪 TEST MODE — not an official finish',136,28,'#c8102e',true);
 txt(pc('cert_seal'),188,90,t.ink,true);txt('BINGO CLAIMED!',292,58,t.acc,true);txt(pc('cert_pending'),348,32,t.acc,true);
 txt('This certifies that',400,30,t.ink,false);txt(C.team,462,78,t.ink,true);
 txt('completed',524,30,t.ink,false);txt('🎯 '+GOALS[C.goal].name,576,50,t.acc,true);
 txt('and locked in at',626,30,t.ink,false);txt(S.locked.local,676,40,t.ink,true);txt(S.locked.iso,716,26,t.ink,false);
 var after=wrapTxt('Send this certificate to the group chat to claim it. The official result is the lock-in time above. If two teams tie, the first certificate image posted in the group chat wins.',760,26,t.ink,true,W-280,32);
 var cs=60,gx=W/2-cs*2.5-8,gy=Math.min(after+18,880);
 for(var i=0;i<25;i++){var r=Math.floor(i/5),c=i%5;rr(gx+c*(cs+4),gy+r*(cs+4),cs,cs,10);x.fillStyle=S.marks[i]?t.acc:'#ffffff';x.fill();x.lineWidth=3;x.strokeStyle=t.acc2;x.stroke();if(S.marks[i]){x.font='32px '+F;x.fillStyle='#fff';x.fillText('★',gx+c*(cs+4)+cs/2,gy+r*(cs+4)+cs/2+2)}}
 var foot=gy+5*(cs+4)+28;txt(pc('cert_festoon'),foot,40,t.ink,false);txt(C.event,foot+44,32,t.ink,true);txt('Card ID: '+C.id+'   ·   '+S.marks.filter(Boolean).length+'/25 squares',foot+82,26,t.ink,false);
 return cv}
function showHelp(){var t=THEMES[S.theme||C.theme];modal('<div style="font-size:40px">'+esc(pc('help_emoji'))+'</div><h2>How to Play</h2><div style="text-align:left;font-weight:600;font-size:16px;line-height:1.45"><p>👆 <b>Tap</b> a square when your car spots it.</p><p>👆👆 <b>Double-tap</b> a marked square to un-mark a mistake.</p><p>🎯 Goal: <b>'+esc(GOALS[C.goal].name)+'</b> ('+esc(GOALS[C.goal].desc)+').</p><p>🔒 When you hit the goal, <b>lock in</b> and '+pc('help_trivia')+' (15 seconds — no looking it up!). Get it right and your finish time is recorded to the second. A wrong answer or a timeout swaps your most recent square for a new item, and the next lock-in gets a new question.</p><p>💾 Your marks save automatically, so it is OK if the app closes. Just reopen the same link.</p></div><div class="row"><button class="btn big" data-act="ok">'+esc(pc('help_ok'))+'</button></div>',function(a,m){m.remove()}).dataset.soft=1}
function showMenu(){var th='';THEME_KEYS.forEach(function(k){var cc=THEMES[k].cert;th+='<button data-act="th:'+k+'" class="'+((S.theme||C.theme)===k?'sel':'')+'" style="background:'+cc.bg+';color:'+(k==='wonderland'?'#0d3b66':'#fff')+'">'+THEMES[k].name+'</button>'});
 modal('<h2>🎨 Pick a Theme</h2><div class="themes">'+th+'</div><div class="row"><button class="btn" data-act="help">❓ How to play</button>'+(S.locked?(C.oh?'<button class="btn" data-act="orgreset">🔑 Organizer reset</button>':''):'<button class="btn" data-act="reset">🧹 Reset card</button>')+'<button class="btn big" data-act="close">Done</button></div><p class="hint" style="margin-top:10px">Card ID '+esc(C.id)+' · '+esc(C.team)+(S.locked?'<br>🔒 Locked cards can only be reset by the organizer'+(C.oh?' with the organizer code.':' (no organizer code was set for this card).'):'')+'</p>',
 function(a,m){if(a.indexOf('th:')===0){S.theme=a.slice(3);save();setTheme(S.theme);m.querySelectorAll('.themes button').forEach(function(b){b.classList.toggle('sel',b.dataset.act===a)})}
  else if(a==='help'){m.remove();showHelp()}else if(a==='close')m.remove();
  else if(a==='reset'){if(S.locked)return;if(confirm('Clear all marks on this card?')){resetCard();m.remove();toast('Card cleared')}}
  else if(a==='orgreset'){m.remove();orgResetPrompt()}}).dataset.soft=1}
function resetCard(){var th2=S.theme,now=Date.now(),i;S=defaultState();for(i=0;i<25;i++)S.cellTs[i]=now;S.theme=th2;S.seenHelp=true;save();commit.wasWin=false;render();queueBoardReport()}
function orgResetPrompt(){if(!S.locked||!C.oh)return;var m=modal('<h2 style="font-size:28px">🔑 Organizer Reset</h2><p style="font-weight:700">This card is locked in at <b>'+esc(S.locked.local)+'</b>. Resetting erases the finish time. Enter the organizer code:</p><input id="orgCode" type="password" autocomplete="off" style="width:100%;padding:10px;font-size:18px;border-radius:10px;border:2px solid #999"><div id="orgErr" class="hint" style="color:#c00;min-height:1.2em"></div><div class="row"><button class="btn big" data-act="go">Reset card</button><button class="btn" data-act="cancel">Cancel</button></div>',
 function(a,m){if(a==='cancel')return m.remove();if(a==='go'){var v=$('#orgCode',m).value;if(v&&orgHash(C.id,v)===C.oh){var key=orgKey(v);if(typeof BingoBoard!=='undefined'&&BingoBoard.postResetCard){BingoBoard.postResetCard({id:C.id,event:C.event,test:qTestMode()},key,null).catch(function(){})}resetCard();m.remove();toast('Card reset by organizer')}else{$('#orgErr',m).textContent='❌ Wrong organizer code'}}})}
function layoutCard(){if(!C)return;var card=$('#card'),land=innerWidth>innerHeight*1.15;card.classList.toggle('land',land);
 var wrap=$('#boardwrap'),w=wrap.clientWidth,h=wrap.clientHeight;
 // board may stretch a bit (cells become rectangles) to use the screen better
 var bw,bh;if(land){bh=h;bw=Math.floor(Math.min(w,h*1.95))}else{bw=Math.floor(Math.min(w,h*1.25));bh=Math.floor(Math.min(h,bw*1.6));if(bh<bw*0.95)bw=Math.floor(bh/0.95)}
 var b=$('#board');b.style.width=bw+'px';b.style.height=bh+'px';
 var short=land&&innerHeight<460,lh=short?Math.max(14,bh*.07):Math.max(20,Math.min(bh*.09,bw*.11));card.classList.toggle('short',short);
 var ban=$('#cBanner');if(ban){var banFs=short?11:Math.max(11,Math.min(15,Math.round(bw*.042)));ban.style.fontSize=banFs+'px'}
 $('#board .letters').style.height=lh+'px';
 document.querySelectorAll('#board .letters span').forEach(function(s){s.style.fontSize=Math.floor(lh*.8)+'px'});
 var cells=document.querySelectorAll('#grid .cell');if(!cells.length)return;var cs=Math.min(cells[0].clientWidth,cells[0].clientHeight),csMax=Math.max(cells[0].clientWidth,cells[0].clientHeight);$('#grid').style.setProperty('--cs',cs+'px');
 cells.forEach(function(el){fitText(el,cs,csMax)});var wp=$('#startWait'),gg=$('#grid');if(wp&&!wp.classList.contains('hidden')&&gg.offsetWidth>0){wp.style.left=gg.offsetLeft+'px';wp.style.top=gg.offsetTop+'px';wp.style.width=gg.offsetWidth+'px';wp.style.height=gg.offsetHeight+'px';wp.style.right='auto';wp.style.bottom='auto';wp.style.boxSizing='border-box'}}
var FONT_FLOOR=11;
function fitText(el,cs,csMax){var t=el.firstChild,em=t.querySelector('.em'),lbl=t.querySelector('.lbl');el.classList.remove('tight');
 function avail(){var cst=getComputedStyle(el);return [el.clientWidth-parseFloat(cst.paddingLeft)-parseFloat(cst.paddingRight),el.clientHeight-parseFloat(cst.paddingTop)-parseFloat(cst.paddingBottom)]}
 function best(mode){if(lbl)lbl.textContent=mode.sh?lbl.dataset.h:lbl.dataset.p;t.style.hyphens=t.style.webkitHyphens=mode.hy?'auto':'manual';t.style.overflowWrap='normal';if(em)em.style.display=mode.inl?'inline':'';el.classList.toggle('tight',!!mode.tight);
  var ah=avail()[1],lo=4,hi=Math.max(9,Math.min(cs*.3,csMax*.22));
  for(var k=0;k<10;k++){var mid=(lo+hi)/2;t.style.fontSize=mid+'px';if(t.scrollHeight<=Math.ceil(ah)&&t.scrollWidth<=t.clientWidth)lo=mid;else hi=mid}return Math.floor(lo*10)/10}
 // prefer whole words; only allow soft-hyphen word breaks when whole words would get small
 var good=Math.max(FONT_FLOOR+2,cs*.17),modes=[{},{inl:1},{inl:1,tight:1},{sh:1},{sh:1,inl:1},{sh:1,inl:1,tight:1}],bestF=0,bestM=modes[0];
 for(var i=0;i<modes.length;i++){if(i===3&&bestF>=good)break;var f=best(modes[i]);if(f>bestF*(modes[i].sh&&!bestM.sh?1.12:1.04)){bestF=f;bestM=modes[i]}if(i===0&&f>=good)break}
 best(bestM);var fs=Math.max(bestF,FONT_FLOOR);t.style.fontSize=fs+'px';el.dataset.fs=fs;el.dataset.fit=bestF>=FONT_FLOOR?'1':'0';
 if(t.scrollWidth>t.clientWidth+1)t.style.overflowWrap='anywhere'}

// =============== Add-on Item Packs (generator search + toggle) ===============
var addonQuery='';
function genAddons(){if(!G)return [];if(!Array.isArray(G.addons))G.addons=[];return G.addons}
function setItemsText(list){$('#gItems').value=list.join('\n');itemCount();readGen()}
function toggleAddon(id,on){
  var a=CP.getAddonPack(id);if(!a)return;
  var cur=genAddons(),list=itemList(),seen={};
  list.forEach(function(x){seen[x.toLowerCase()]=1});
  if(on){
    if(cur.indexOf(id)<0)cur.push(id);
    (a.items||[]).forEach(function(x){if(!seen[x.toLowerCase()]){seen[x.toLowerCase()]=1;list.push(x)}});
  }else{
    G.addons=cur.filter(function(x){return x!==id});
    var keep={};DEFAULT_ITEMS.forEach(function(x){keep[x.toLowerCase()]=1});
    genAddons().forEach(function(oid){var o=CP.getAddonPack(oid);(o&&o.items||[]).forEach(function(x){keep[x.toLowerCase()]=1})});
    var drop={};(a.items||[]).forEach(function(x){if(!keep[x.toLowerCase()])drop[x.toLowerCase()]=1});
    list=list.filter(function(x){return !drop[x.toLowerCase()]});
  }
  setItemsText(list);lsSet('xlb:gen',G);renderAddons();
}
function renderAddons(){
  var box=$('#gAddonResults');if(!box)return;
  var matches=CP.searchAddonPacks(addonQuery,{packId:PACK.pack_id}),on=genAddons(),h='';
  matches.forEach(function(a){
    var active=on.indexOf(a.id)>=0;
    h+='<label class="addonrow'+(active?' on':'')+'" data-addon="'+esc(a.id)+'"><input type="checkbox" data-addon-toggle="'+esc(a.id)+'"'+(active?' checked':'')+'><span class="addonmeta">'+esc(a.name)+'<small>'+esc(a.region||'')+' · '+(a.items||[]).length+' items'+(active?' · bundled':'')+'</small></span></label>';
  });
  if(!matches.length)h='<div class="addonempty">No add-on item packs match “'+esc(addonQuery)+'”.</div>';
  box.innerHTML=h;
  var act=$('#gAddonActive');if(act){var pool=CP.resolveItemPool(PACK,on);act.textContent=on.length?('Bundled: '+on.map(function(id){var a=CP.getAddonPack(id);return a?a.name:id}).join(', ')+' · combined pool up to '+pool.length+' items · max '+WORD_CAP+' word/phrase squares per card'):'No add-on packs bundled.'}
}
function applyPackChrome(){
  try{
    document.title=pc('page_title')||document.title;
    var mt=$('meta[name=apple-mobile-web-app-title]');if(mt&&pc('app_title_short'))mt.content=pc('app_title_short');
    document.querySelectorAll('#genGate .gtitle, #gen .gtitle').forEach(function(el){el.textContent=pc('generator_title')});
    var gs=$('#genGate .gsub');if(gs)gs.textContent=pc('generator_gate_subtitle');
    var gs2=$('#gen .gsub');if(gs2)gs2.textContent=pc('generator_subtitle');
    var lab=$('label[for=gEvent]');if(lab)lab.textContent=pc('event_label');
    var ev=$('#gEvent');if(ev)ev.placeholder=pc('event_placeholder');
    if(ev&&ev.nextElementSibling&&ev.nextElementSibling.classList.contains('hint'))ev.nextElementSibling.textContent=pc('event_hint',{name:pc('event_placeholder')});
    var fl=$('#gFree');if(fl&&fl.parentElement){var lbl=fl.parentElement;lbl.childNodes.forEach(function(n){if(n.nodeType===3&&n.textContent.trim())n.textContent=' '+pc('free_label')})}
    var ih=document.querySelectorAll('#gen .panel h3');ih.forEach(function(h){if(/^2\./.test(h.textContent))h.textContent=pc('items_heading')});
    var gb=$('#gGen');if(gb)gb.textContent=pc('generate_label');
    var fh=$('#finaleHint span');if(fh){if(adminCardEligible())renderFinaleButton();else fh.textContent=finaleCopy('finale_locked_hint')}
    document.body.classList.toggle('pack-no-snow',!!(PACK.effects&&PACK.effects.snow===false));
    document.body.setAttribute('data-pack',PACK.pack_id);
  }catch(e){}
}
// =============== GENERATOR ===============
var G;
function dirPath(p){p=String(p||'/');return p.slice(0,p.lastIndexOf('/')+1)||'/'}
function currentSiteBase(){
 try{
  if(typeof location!=='undefined'&&/^https?:/.test(location.protocol))return location.origin+dirPath(location.pathname);
  if(typeof location!=='undefined'&&location.protocol==='file:')return location.href.split('#')[0].split('?')[0];
 }catch(e){}
 return '';
}
/* Internal override only: ?linkBase=… or BOARD_CONFIG.linkBase. Never persisted. */
function internalLinkBase(){
 var vals=[];
 try{var q=new URLSearchParams(location.search||'').get('linkBase');if(q)vals.push(q)}catch(e){}
 try{if(typeof BOARD_CONFIG!=='undefined'&&BOARD_CONFIG&&BOARD_CONFIG.linkBase)vals.push(BOARD_CONFIG.linkBase)}catch(e){}
 for(var i=0;i<vals.length;i++){
  try{
   var u=new URL(String(vals[i]).trim());
   if(u.protocol!=='http:'&&u.protocol!=='https:')continue;
   var p=u.pathname;
   if(/\.html?$/i.test(p))p=dirPath(p);
   else if(p.slice(-1)!=='/')p+='/';
   return u.origin+p;
  }catch(e){}
 }
 return '';
}
function defaultBase(){
 var override=internalLinkBase();if(override)return override;
 var current=currentSiteBase();
 if(typeof G!=='undefined'&&G&&Object.prototype.hasOwnProperty.call(G,'base')){
   /* Saved addresses, including those for another site, are ignored and never persisted. */
   delete G.base;
 }
 return current;
}
function genDefaults(){return {event:pc('event_default'),teams:pc('default_teams'),goal:'line',theme:PACK.default_theme||pc('default_theme')||THEME_KEYS[0],free:true,items:DEFAULT_ITEMS.join('\n'),code:'',cards:[]}}
/* Generator password lives only in this variable for the page's lifetime. It is never written to sessionStorage/localStorage; a reload asks again. */
var ADMIN_PW='';
function adminPw(){return ADMIN_PW}
function setAdminPw(pw){ADMIN_PW=pw?String(pw):'';if(typeof renderGenStreamKey==='function'){if(!ADMIN_PW)gskReveal=false;renderGenStreamKey()}}
try{appStore('session').removeItem('xlb:genPw')}catch(e){} /* clear any copy left by an older build */
function generatorUnlocked(){return !!adminPw()}
function showGenerator(){if(!generatorUnlocked()){show('genGate');var inp=$('#gPw');if(inp){inp.value='';setTimeout(function(){try{inp.focus()}catch(e){}},50)}return false}show('gen');return true}
/* The saved generator list may still contain the retired S'mores square; drop it. */
function dropRetiredItems(s){return String(s||'').split('\n').filter(function(l){var p=PACK.retired_item_pattern;return !p||!new RegExp(p,'i').test(l)}).join('\n')}
function teamNamesNow(){return $('#gTeams').value.split('\n').map(function(s){return s.trim()}).filter(Boolean)}
function fillAdminSelect(){var sel=$('#gAdmin');if(!sel)return;var want=G.adminTeam||'',names=teamNamesNow(),h='<option value="">None</option>';names.forEach(function(n,i){h+='<option value="'+i+'">'+esc(n)+'</option>'});sel.innerHTML=h;var idx=names.indexOf(want);sel.value=idx>=0?String(idx):'';G.adminTeam=idx>=0?want:''}
function openGen(){if(!showGenerator())return;G=Object.assign(genDefaults(),lsGet('xlb:gen',{}));delete G.base;setTheme(G.theme==='random'?genTheme():G.theme);
 var gs='',ts='<option value="random">🎲 Different theme per card</option>';Object.keys(GOALS).forEach(function(k){gs+='<option value="'+k+'">'+GOALS[k].name+' — '+GOALS[k].desc+'</option>'});THEME_KEYS.forEach(function(k){ts+='<option value="'+k+'">'+THEMES[k].name+'</option>'});
 $('#gGoal').innerHTML=gs;$('#gTheme').innerHTML=ts;
 var legacyEv=pc('event_legacy_pattern');if(legacyEv&&new RegExp(legacyEv).test(G.event||''))G.event=genDefaults().event;$('#gEvent').value=familyInput(G.event);$('#gTeams').value=G.teams;$('#gGoal').value=G.goal;$('#gTheme').value=G.theme;$('#gFree').checked=G.free;G.items=dropRetiredItems(G.items);$('#gItems').value=G.items;fillAdminSelect();if($('#gStream'))$('#gStream').value=G.stream||'';if($('#gStreamLock'))$('#gStreamLock').value=G.streamLock||'';if(G.code){G.codeKey=orgKey(G.code);delete G.code;lsSet('xlb:gen',G)}$('#gCode').value='';codeUI();
 $('#fileWarn').classList.toggle('hidden',location.protocol!=='file:'||!!internalLinkBase());
 var ev=$('#gEvent');if(ev)ev.setAttribute('maxlength',String((typeof BingoBoard!=='undefined'&&BingoBoard.EVENT_INPUT_MAX)||60));var hint=$('#gTeamHint');if(hint)hint.textContent='Each name can be up to '+(((typeof BingoBoard!=='undefined'&&BingoBoard.TEAM_MAX)||40))+' characters so it fits on the card and the leaderboard.';itemCount();checkTeams();renderCards();renderAddons()}
function readGen(){G.event=familyEvent($('#gEvent').value);G.teams=$('#gTeams').value;G.goal=$('#gGoal').value;G.theme=$('#gTheme').value;G.free=$('#gFree').checked;G.items=$('#gItems').value;delete G.base;if($('#gStream')){var gs=$('#gStream').value.trim();G.stream=gs&&radioNormalizeUrl(gs)?radioNormalizeUrl(gs):'';if(gs&&!G.stream)toast('📻 Radio stream URL must start with https:// — not added to card links')}if($('#gStreamLock'))G.streamLock=$('#gStreamLock').value||'';var cv=$('#gCode').value.trim();if(cv){G.codeKey=orgKey(cv);$('#gCode').value=''}delete G.code;codeUI();lsSet('xlb:gen',G)}
function codeUI(){var set=!!(G&&G.codeKey);$('#gCodeState').textContent=set?'✅ Code is set (stored only as a scrambled fingerprint). Type a new code to change it.':'No code set: locked cards can never be reset.';$('#gCode').placeholder=set?'•••• code set ••••':'e.g. rudolph42';$('#gCodeClear').classList.toggle('hidden',!set)}
function itemList(){var seen={},out=[];$('#gItems').value.split('\n').forEach(function(l){l=l.trim();if(l&&!seen[l.toLowerCase()]){seen[l.toLowerCase()]=1;out.push(l)}});return out}
var QR_SAFE_VERSION=22;// beyond this a phone-screen QR gets hard to scan
function qrInfo(u){try{var q=QR.encode(u,u.length>900?0:1);return {ok:q.version<=QR_SAFE_VERSION,version:q.version,len:u.length}}catch(e){return {ok:false,version:0,len:u.length,tooLong:true}}}
function itemCount(){checkTeams();var items=itemList(),n=items.length,need=$('#gFree').checked?24:25;$('#gCount').textContent=n+' unique items'+(n<need?' — need at least '+need+'!':n<need+8?' (add more for more variety between cards)':' ✔');$('#gCount').style.color=n<need?'#c00':'';
 var w=[],longOnes=items.filter(function(x){return splitEmoji(x).t.length>26});if(longOnes.length)w.push('✂️ '+longOnes.length+' item(s) are long and will be tiny on phones: '+longOnes.slice(0,3).map(function(x){return '“'+x+'”'}).join(', ')+'. Try 26 characters or fewer.');
 if(n>=need){var cost=function(x){return DEFAULT_ITEMS.indexOf(x)>=0?2:new TextEncoder().encode(x).length+3},worst=items.slice().sort(function(x,y){return cost(y)-cost(x)}).slice(0,need);
  var u=cardUrl({id:'XXXXX',event:$('#gEvent').value.trim(),team:((typeof BingoBoard!=='undefined'&&BingoBoard.truncateTo)?BingoBoard.truncateTo('W'.repeat(((typeof BingoBoard!=='undefined'&&BingoBoard.TEAM_MAX)||40)),((typeof BingoBoard!=='undefined'&&BingoBoard.TEAM_MAX)||40)):'WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW'),goal:'line',theme:packTheme(),free:true,items:worst,ct:Date.now(),oh:($('#gCode').value.trim()||G.codeKey)?'xxxxxxxxxx':''},defaultBase()),qi=qrInfo(u);
  if(!qi.ok)w.push('🔳 Custom items make card links up to ~'+qi.len+' characters. '+(qi.tooLong?'That is too long for a QR code.':'QR codes will be very dense and may not scan.')+' Share/Copy links still work. To fix, use shorter items or more of the built-in ones (those are stored as tiny numbers).')}
 $('#gItemWarn').classList.toggle('hidden',!w.length);$('#gItemWarn').innerHTML=w.map(esc).join('<br>')}
function teamLines(raw){return String(raw==null?($('#gTeams')?$('#gTeams').value:''):raw).split('\n').map(function(x){return x.trim()}).filter(Boolean)}
function longTeamNames(lines){var max=(typeof BingoBoard!=='undefined'&&BingoBoard.TEAM_MAX)||40;return (lines||teamLines()).filter(function(n){return ((typeof BingoBoard!=='undefined'&&BingoBoard.codePointCount)?BingoBoard.codePointCount(n):n.length)>max})}
function checkTeams(){
  var lines=teamLines(),long=longTeamNames(lines),box=$('#gTeamWarn'),block=long.length>0,max=(typeof BingoBoard!=='undefined'&&BingoBoard.TEAM_MAX)||40;
  if(box){box.classList.toggle('hidden',!block);
    if(block){box.innerHTML='⚠️ '+long.length+' team name(s) over '+max+' characters: '+long.map(function(n){var nlen=(typeof BingoBoard!=='undefined'&&BingoBoard.codePointCount)?BingoBoard.codePointCount(n):n.length;return '“'+esc(n)+'” ('+nlen+')'}).join(', ')+'. Shorten them so they fit on the card.<div><button type="button" class="btn" id="gTeamTrim" style="margin-top:8px">✂️ Trim to '+max+'</button></div>'}}
  if($('#gGen'))$('#gGen').disabled=block;
  if($('#gPreview'))$('#gPreview').disabled=block;
  return !block}
function trimTeams(){
  var max=(typeof BingoBoard!=='undefined'&&BingoBoard.TEAM_MAX)||40;
  var cut=(typeof BingoBoard!=='undefined'&&BingoBoard.truncateTo)?function(t){return BingoBoard.truncateTo(t,max)}:function(t){return t.slice(0,max)};
  $('#gTeams').value=$('#gTeams').value.split('\n').map(function(line){if(!line.trim())return line;var lead=line.match(/^\s*/)[0];return lead+cut(line.trim())}).join('\n');
  checkTeams();if(typeof readGen==='function')readGen()}
function confirmErase(n,eventName){return new Promise(function(resolve){
  var ev=eventName||'this event';
  var m=modal('<h2 style="font-size:28px">Replace existing cards?</h2><p id="gEraseMsg" style="font-weight:700">This will erase '+n+' existing cards and leaderboard progress for '+esc(ev)+'. Continue?</p><div class="row"><button class="btn big" data-act="yes" id="gEraseYes">Continue</button><button class="btn" data-act="no">Cancel</button></div>',
    function(a,m){m.remove();resolve(a==='yes')});
})}
function genCountError(){var msg='Could not check the leaderboard for existing cards for this event, so no cards were generated and nothing was erased. Check your connection and tap Generate again.';toast('⚠️ Could not check for existing cards. Nothing was generated.',3600);var el=$('#gGenErr');if(el){el.classList.remove('hidden');el.textContent='⚠️ '+msg}}
function emptyMarks(free){var m=[],i;for(i=0;i<25;i++)m.push(false);if(free)m[12]=true;return m}
function sha256HexStr(t){var b=sha256(new TextEncoder().encode(String(t||''))),i,s='';for(i=0;i<b.length;i++)s+=(b[i]<16?'0':'')+b[i].toString(16);return s}
async function generate(){
 if(typeof gskBusy!=='undefined'&&gskBusy){toast('Wait for the radio key rotation to finish.');return}
 if(typeof gskGenerating!=='undefined'&&gskGenerating)return;
 gskGenerating=true;
 try{await generateCards()}finally{gskGenerating=false;if(typeof renderGenStreamKey==='function')renderGenStreamKey()}
}
var gskGenerating=false;
async function generateCards(){readGen();var gErr=$('#gGenErr');if(gErr){gErr.classList.add('hidden');gErr.textContent=''}var items=itemList(),need=G.free?24:25;if(items.length<need){alert('Please enter at least '+need+' unique items (you have '+items.length+').');return}
 if(!checkTeams()){toast('Shorten the team names that are over '+(((typeof BingoBoard!=='undefined'&&BingoBoard.TEAM_MAX)||40))+' characters, or tap Trim.',3200);return}
 var teams=G.teams.split('\n').map(function(s){return s.trim()}).filter(Boolean);if(!teams.length){alert('Add at least one team / vehicle name.');return}
 var genKey='',genTestKey='',genExpires=CP.streamKeyExpiry(G.streamLock||'',Date.now());
 try{genKey=CP.generateStreamKey();do{genTestKey=CP.generateStreamKey()}while(genTestKey===genKey)}catch(e){toast('Could not create a secure radio key. Open this page over HTTPS and try again.',3600);return}
 if(!genExpires||+new Date(genExpires)<=Date.now()||+new Date(genExpires)>Date.now()+14*86400000){
   var lm='The radio key expires 6 hours after the event lock time. Choose a lock time so that expiry is in the future and no more than 14 days from now.';
   toast('⚠️ '+lm,4200);if(gErr){gErr.classList.remove('hidden');gErr.textContent='⚠️ '+lm}return;
 }
 EVENT_CONFIG=CP.createEventConfig({event_id:G.event,pack_id:PACK.pack_id,addon_ids:G.addons||[],max_cards:EVENT_CONFIG.max_cards,stream_url:G.stream||'',stream_key:genKey});
 if(CP.exceedsMaxCards(EVENT_CONFIG,teams.length)){var mx='This event allows at most '+EVENT_CONFIG.max_cards+' cards (you have '+teams.length+' teams).';toast('⚠️ '+mx,3600);var ge=$('#gGenErr');if(ge){ge.classList.remove('hidden');ge.textContent='⚠️ '+mx}return}
 if(typeof BingoBoard!=='undefined'&&BingoBoard.activeProvider()==='supabase'&&!adminPw()){toast('Enter the generator password first.');showGenerator();return}
 if(typeof BingoBoard!=='undefined'&&BingoBoard.eventCardCount){
   /* Fail closed: if we cannot read how many cards this event already has,
      do not register (registering wipes the event) and do not skip the confirm. */
   var counted=null;
   try{counted=await BingoBoard.eventCardCount(G.event,adminPw())}catch(e){counted=null}
   if(counted&&(counted.status===401||counted.status===403)){toast('Generator password was rejected.');setAdminPw('');showGenerator();return}
   var n=counted&&counted.ok?Number(counted.data):NaN;
   if(!counted||!counted.ok||!isFinite(n)||n<0){genCountError();return}
   if(n>0){var go=await confirmErase(n,G.event);if(!go)return}
 }
 var sigs={},cards=[];var nq=QBANK.length,qix=[];for(var i=0;i<Math.max(nq,1);i++)qix.push(i);for(var i=qix.length-1;i>0;i--){var j=Math.floor(Math.random()*(i+1)),tmp=qix[i];qix[i]=qix[j];qix[j]=tmp}
 var qWarn=teams.length>nq;
 var mint=(typeof BingoBoard!=='undefined'&&BingoBoard.mintWriteToken)?BingoBoard.mintWriteToken:function(){return rid(16).toLowerCase()+rid(16).toLowerCase()};
 fillAdminSelect();var adminSel=$('#gAdmin'),adminIdx=(adminSel&&adminSel.value!=='')?+adminSel.value:-1,adminCard=null;
 teams.forEach(function(team,ti){var c,tries=0;do{var rng=mulberry((Math.random()*4294967296)>>>0),a=items.slice();for(var i=a.length-1;i>0;i--){var j=Math.floor(rng()*(i+1)),tmp=a[i];a[i]=a[j];a[j]=tmp}
   var pick=pickBalanced(a,need),sig=pick.slice().sort().join('|');tries++}while(sigs[sig]&&tries<100);sigs[sig]=1;
   var cid=rid(5),marks=emptyMarks(G.free),needed=(typeof BingoBoard!=='undefined'&&BingoBoard.squaresNeeded)?BingoBoard.squaresNeeded(G.goal,marks):(G.free?24:25),marked=(typeof BingoBoard!=='undefined'&&BingoBoard.markedCount)?BingoBoard.markedCount(marks):(G.free?1:0);
   cards.push({id:cid,event:G.event,team:team,goal:G.goal,theme:G.theme==='random'?THEME_KEYS[ti%THEME_KEYS.length]:G.theme,free:G.free,items:pick,ct:Date.now(),oh:G.codeKey?orgHashK(cid,G.codeKey):'',q:nq?qix[ti%nq]:0,wt:mint(),wtTest:mint(),needed:needed,marked:marked});if(ti===adminIdx){adminCard=cards[cards.length-1];adminCard.at=mint();adminCard.atTest=mint();if(adminCard.atTest===adminCard.at)adminCard.atTest=mint()}});
 var keyEvent=EVENT_CONFIG.event_id;
 if(typeof BingoBoard!=='undefined'&&BingoBoard.postRegister){
   var payload={event:G.event,orgKeyHash:G.codeKey?sha256HexStr(G.codeKey):null,cards:cards.map(function(c){return {id:c.id,team:c.team,goal:c.goal,theme:c.theme,needed:c.needed,marked:c.marked,free:!!c.free,items:c.items.slice(),wt:c.wt,wtTest:c.wtTest}})};if(adminCard){payload.adminCardId=adminCard.id;payload.adminToken=adminCard.at;payload.adminTokenTest=adminCard.atTest;payload.startGate=startGateWanted()};
   G.startGate=!!adminCard&&startGateWanted();
   var reg=await BingoBoard.postRegister(payload,adminPw());
   if(!reg||!reg.ok){
     if(reg&&(reg.status===401||reg.status===403)){toast('Generator password was rejected.');setAdminPw('');showGenerator();return}
     toast('Could not register the cards on the leaderboard. They were not saved.');return;
   }
 }
 if(typeof BingoBoard!=='undefined'&&BingoBoard.postRegisterStreamKey){
   var keyReg=null;
   try{keyReg=await BingoBoard.postRegisterStreamKey(keyEvent,EVENT_CONFIG.stream_key,genExpires,adminPw(),{testKey:genTestKey})}catch(e){keyReg=null}
   if(!keyReg||!keyReg.ok){
     var km='The cards were registered, but the radio listening key could not be saved. No card links were created. Tap Generate again.';
     toast('⚠️ '+km,4200);if(gErr){gErr.classList.remove('hidden');gErr.textContent='⚠️ '+km}
     if(keyReg&&(keyReg.status===401||keyReg.status===403)){setAdminPw('');showGenerator()}
     return;
   }
 }
 cards.forEach(function(c){c.sk=EVENT_CONFIG.stream_key;c.skTest=genTestKey;c.skExpires=genExpires;c.raw=encodeCard(c)});
 gskError='';
 G.cards=cards;if(typeof gskRotated!=='undefined')gskRotated=false;if(typeof gskReveal!=='undefined')gskReveal=false;lsSet('xlb:gen',G);renderCards();
 var qw=$('#qBatchWarn');if(qw){qw.classList.toggle('hidden',!qWarn);if(qWarn)qw.textContent='⚠️ You generated '+teams.length+' cards but there are only '+nq+' trivia questions, so some cards will share a first question. Generate fewer cards so each car starts with a unique question.';}
 setTimeout(function(){$('#cardsPanel').scrollIntoView({behavior:'smooth'})},50)}
function renderCards(){var p=$('#cardsPanel');if(typeof renderGenStreamKey==='function')renderGenStreamKey();if(!Array.isArray(G.cards)||!G.cards.length){p.classList.add('hidden');return}p.classList.remove('hidden');
 if(typeof genStreamState==='function'&&genStreamState().cards.some(function(c){return !c||typeof c!=='object'||!GOALS[c.goal]||!THEMES[c.theme]||!Array.isArray(c.items)})){p.classList.add('hidden');$('#cardList').innerHTML='';return}
 var h='',bad=0;G.cards.forEach(function(c,i){var qi=qrInfo(linkFor(c));if(!qi.ok)bad++;h+='<div class="cardrow"><div class="nm">'+esc(c.team)+'<small>Card '+esc(c.id)+' · '+esc(GOALS[c.goal].name)+' · '+esc(THEMES[c.theme].name)+(c.oh?' · 🔑':'')+(c.at?' · 🛡️ Admin card':'')+'</small>'+(qi.ok?'':'<small class="qrwarn">⚠️ Link is '+qi.len+' characters: '+(qi.tooLong?'too long for a QR code':'QR may not scan')+'. Use Share or Link.</small>')+'</div><button class="btn big" data-gact="share" data-i="'+i+'">📤 Share</button><button class="btn" data-gact="copy" data-i="'+i+'">📋 Link</button><button class="btn" data-gact="qr" data-i="'+i+'">🔳 QR</button><button class="btn" data-gact="open" data-i="'+i+'">▶️ Open</button><button class="btn testopen" data-gact="opentest" data-i="'+i+'">🧪 Open in test mode</button></div>'});
 var list=$('#cardList'),tmp=document.createElement('div');tmp.innerHTML=h;
 /* Keep existing action buttons when only row details change, so a tap that also blurs an input is not lost. */
 var same=list.children.length===tmp.children.length;
 for(var ri=0;same&&ri<list.children.length;ri++){
   var oldB=list.children[ri].querySelectorAll('[data-gact]'),newB=tmp.children[ri].querySelectorAll('[data-gact]');
   if(oldB.length!==newB.length){same=false;break}
   for(var bj=0;bj<oldB.length;bj++)if(oldB[bj].outerHTML!==newB[bj].outerHTML)same=false;
 }
 if(same){
   for(var ci=0;ci<list.children.length;ci++){
     var before=list.children[ci].firstElementChild,after=tmp.children[ci].firstElementChild;
     if(before.outerHTML!==after.outerHTML)before.replaceWith(after);
   }
 }else list.innerHTML=h;
 $('#qrWarnAll').classList.toggle('hidden',!bad);$('#qrWarnAll').textContent='⚠️ '+bad+' card link(s) are too long for a reliable QR code because of the custom item list. Share/Copy links still work; shorter items fix the QR.'}
function adminTokOk(t){return /^[0-9a-f]{32}$/.test(String(t||''))}
function radioLinkExtra(){var u=radioNormalizeUrl(G&&G.stream);return u?'&stream='+encodeURIComponent(u):''}
function streamKeyLinkExtra(c,test){var k=c&&(test?c.skTest:c.sk);return CP.isStreamKey(k)?'&sk='+k:''}
function linkFor(c){var u=cardUrl(c,defaultBase());return ((c&&adminTokOk(c.at))?u+'&at='+c.at:u)+radioLinkExtra()+streamKeyLinkExtra(c,false)+startGateLinkExtra()}
/* The radio stream is the only form setting added to already-generated card links.
   Read it directly so a click uses the current value even if Safari skipped the change event. */
function syncLinkSettings(){
 if(!G||typeof genStreamAllowed!=='function'||!genStreamAllowed())return;
 var st=$('#gStream');if(!st)return;
 var raw=st.value.trim(),next=raw&&radioNormalizeUrl(raw)?radioNormalizeUrl(raw):'';
 if((G.stream||'')!==next){G.stream=next;delete G.base;lsSet('xlb:gen',G)}
}
function refreshGeneratedLinks(){
 var g=$('#gen');
 if(!G||C||!g||!g.classList.contains('on'))return;
 syncLinkSettings();renderCards();
}
function wireGeneratedLinks(){
 var gen=$('#gen');if(!gen)return;
 var ids=['gEvent','gTeams','gGoal','gTheme','gCode','gFree','gItems','gStream','gStreamLock','gStartGate','gAdmin'];
 var timer=null;
 gen.addEventListener('input',function(e){
   if(!e.target||ids.indexOf(e.target.id)<0)return;
   clearTimeout(timer);
   if(e.target.id==='gStream'){refreshGeneratedLinks();return}
   timer=setTimeout(refreshGeneratedLinks,120);
 });
 gen.addEventListener('change',function(e){
   if(!e.target||ids.indexOf(e.target.id)<0)return;
   clearTimeout(timer);refreshGeneratedLinks();
 });
 gen.addEventListener('click',function(e){
   var t=e.target&&e.target.closest&&e.target.closest('#gReset,#gCodeClear,#gTeamTrim,[data-addon-toggle]');
   if(t)setTimeout(refreshGeneratedLinks,0);
 });
 var rotated=$('#gRotatedLinks');
 if(rotated)['focusin','pointerdown','copy'].forEach(function(type){
   rotated.addEventListener(type,function(){
     if(!G||!genStreamAllowed())return;
     syncLinkSettings();
     var areas=rotated.querySelectorAll('textarea');
     for(var i=0;i<areas.length;i++){
       var index=+areas[i].getAttribute('data-rot');
       if(G.cards&&G.cards[index])areas[i].value=linkFor(G.cards[index]);
     }
   },true);
 });
 window.addEventListener('pageshow',function(e){if(e.persisted)refreshGeneratedLinks()});
 window.addEventListener('popstate',refreshGeneratedLinks);
}
function inviteText(c){return pc('invite_emoji')+' Your '+c.event+' card for '+c.team+'! Goal: '+GOALS[c.goal].name+'. Tap to open (one card per car, keep this link):'}
function genAction(a,i){var c=G.cards[i];
 if(a==='share')shareOrCopy({title:c.event+' – '+c.team,text:inviteText(c),url:linkFor(c)});
 else if(a==='copy')copyText(linkFor(c)).then(function(ok){toast(ok?'📋 Link copied for '+c.team:'Copy failed')});
 else if(a==='open')location.hash=cardFrag(c,c.wt)+(adminTokOk(c.at)?'&at='+c.at:'')+radioLinkExtra()+streamKeyLinkExtra(c,false)+startGateLinkExtra();
 else if(a==='opentest')location.hash=cardFrag(c,c.wtTest)+'&qtest=1'+(adminTokOk(c.atTest)?'&at='+c.atTest:'')+radioLinkExtra()+streamKeyLinkExtra(c,true)+startGateLinkExtra();
 else if(a==='qr'){var u=linkFor(c),svg;var qi=qrInfo(u);try{svg=QR.svg(u,{ecl:u.length>900?0:1})+(qi.ok?'':'<p class="qrwarn">⚠️ This QR is very dense ('+qi.len+' characters) and may not scan. Use Share instead.</p>')}catch(e){svg='<p class="qrwarn">⚠️ Link too long for a QR code ('+u.length+' characters). Use Share instead.</p>'}
  modal('<h2 style="font-size:28px">'+esc(c.team)+'</h2><p class="hint">Scan with the phone camera to open this card</p><div class="qrbox">'+svg+'</div><div class="row"><button class="btn big" data-act="close">Done</button></div>',function(a,m){m.remove()}).dataset.soft=1}}
async function shareAll(){var t=pc('share_all_emoji')+' '+G.event+' cards (one per car, each family taps their own link):\n\n'+G.cards.map(function(c){return c.team+':\n'+linkFor(c)}).join('\n\n');
 if(navigator.share){try{await navigator.share({title:G.event,text:t});return}catch(e){if(e.name==='AbortError')return}}var ok=await copyText(t);toast(ok?'📋 All links copied!':'Copy failed')}


async function unlockGenerator(){
  var inp=$('#gPw'),err=$('#gPwErr'),pw=inp?String(inp.value||''):'';
  if(err)err.textContent='';
  if(!pw){if(err)err.textContent='Enter the generator password.';return}
  if(typeof BingoBoard!=='undefined'&&BingoBoard.verifyAdmin){
    try{
      var r=await BingoBoard.verifyAdmin(pw);
      if(!r||!r.ok){if(err)err.textContent='That password was not accepted.';return}
    }catch(e){if(err)err.textContent='Could not reach the leaderboard to check the password.';return}
  }
  setAdminPw(pw);if(inp)inp.value='';openGen();
}
function wipeAllPrompt(){
  if(!adminPw()){showGenerator();return}
  var m=modal('<h2 style="font-size:28px">Clear every event?</h2><p style="font-weight:700">This permanently deletes all leaderboard rows for every event (live and test). Type <b>ERASE</b> to confirm.</p><input id="gEraseType" type="text" autocomplete="off" autocapitalize="characters" placeholder="ERASE" style="width:100%;padding:10px;font-size:18px;border-radius:10px;border:2px solid #999"><div id="gEraseErr" class="hint" style="color:#c00;min-height:1.2em"></div><div class="row"><button class="btn big" data-act="go" id="gEraseAllGo">Erase everything</button><button class="btn" data-act="cancel">Cancel</button></div>',
    async function(a,m){
      if(a==='cancel')return m.remove();
      if(a==='go'){
        var v=(($('#gEraseType',m)||{}).value||'').trim();
        if(v!=='ERASE'){$('#gEraseErr',m).textContent='Type ERASE in capital letters to confirm.';return}
        if(typeof BingoBoard!=='undefined'&&BingoBoard.postWipeAll){
          var r=await BingoBoard.postWipeAll(adminPw());
          if(!r||!r.ok){$('#gEraseErr',m).textContent=(r&&(r.status===401||r.status===403))?'Password was rejected.':'Could not clear the leaderboard.';if(r&&(r.status===401||r.status===403)){setAdminPw('');m.remove();showGenerator()}return}
        }
        m.remove();toast('All leaderboard events were cleared.');
      }
    });
}



// =============== Starting gun (v0.2) ===============
var START_COPY_DEFAULTS={waiting_title:'🏁 Waiting for the starting gun…',waiting_body:'Your card is ready. The squares appear for every team when the host starts the game.',start_button:'🚦 Start the Game',start_done:'Game started ✓',start_hint:'Reveals every card at once. Confirm required.',started_at_hint:'Started at {time}'};
function startCopy(k){var v='';try{v=pc(k)}catch(e){}return v||START_COPY_DEFAULTS[k]||''}
function startGateWanted(){var el=$('#gStartGate');return !el||!!el.checked}
/* Gate hint (g=1) lives outside the signed payload, so existing signatures keep verifying. */
function startGateLinkExtra(){return G&&G.startGate?'&g=1':''}
function startHintInLink(){try{return /(?:^|[?#&])g=1(?:&|$)/.test(location.hash||'')}catch(e){return false}}
function startGateExtras(){
 if(startHintInLink())return '&g=1';
 try{var m=readStartCache();if(m&&m.gated)return '&g=1'}catch(e){}
 return '';
}
/* Per card+mode memory of the last known start state, so a reload keeps a waiting card hidden
   (and an already revealed card revealed) even before the first status read. */
var startGun={card:null,known:false,gated:false,started:true,at:null,seq:0,revealed:false,contentsChecked:false};
function startStoreKey(){return C?('xlb:start:'+C.event+'|'+C.id+(qTestMode()?':test':'')):''}
/* Last known start state per event (and test mode), shared by every card of that event. */
function startEventKey(){return C?('xlb:start:ev:'+C.event+(qTestMode()?':test':'')):''}
function readStartCache(){if(!C)return null;var m=lsGet(startEventKey(),null);return m||lsGet(startStoreKey(),null)}
function saveStartCache(v){lsSet(startStoreKey(),v);lsSet(startEventKey(),v)}
function startGunApplies(){return !!C&&!verifyMode&&!(tamper&&tamper.length)}
function startGunIsAdmin(){return adminCardEligible()}
/* Marks are blocked for everyone, including the admin card, while gated and not started. */
function marksBlockedByStart(){
  if(!startGun||!startGunApplies()||startGun.card!==C)return false;
  if(!startGun.known){var m=lsGet(startStoreKey(),null);return !!(m&&m.gated&&!m.started)}
  return startGun.gated&&!startGun.started;
}
/* Every card, the admin card included, shows the waiting panel until the game starts.
   Before the server answers: a cached started state reveals at once; a cached gated/not-started
   state or the link's gate hint (g=1) keeps the card hidden; legacy links without either render. */
function waitingPanelShown(){
  if(!startGun||!startGunApplies()||startGun.card!==C)return false;
  if(startGun.known)return startGun.gated&&!startGun.started;
  var m=readStartCache();
  if(m)return !!m.gated&&!m.started;
  return startHintInLink();
}
function syncPrePaintGate(waiting){
  try{var h=document.documentElement;if(h&&h.classList)h.classList.toggle('sg-wait',!!waiting)}catch(e){}
}
function gameStartedFromStatus(row){
  if(typeof BingoBoard!=='undefined'&&BingoBoard.gameStartedFromStatus)return BingoBoard.gameStartedFromStatus(row);
  if(!row)return true;
  if(typeof row.game_started==='boolean')return row.game_started;
  return !row.start_gate_enabled||!!row.game_started_at;
}
function renderStartingGun(animate){
  var board=$('#board'),panel=$('#startWait');
  if(!board)return;
  var waiting=waitingPanelShown();
  syncPrePaintGate(waiting);
  board.classList.toggle('start-waiting',waiting);
  if(panel){
    panel.classList.toggle('hidden',!waiting);
    if(waiting){
      var t=startCopy('waiting_title'),b=startCopy('waiting_body');
      if($('#startWaitTitle').textContent!==t)$('#startWaitTitle').textContent=t;
      if($('#startWaitBody').textContent!==b)$('#startWaitBody').textContent=b;
    }
  }
  if(waiting&&panel){
    var g=$('#grid');
    if(g.offsetWidth>0&&g.offsetHeight>0){
      panel.style.left=g.offsetLeft+'px';panel.style.top=g.offsetTop+'px';
      panel.style.width=g.offsetWidth+'px';panel.style.height=g.offsetHeight+'px';
      panel.style.right='auto';panel.style.bottom='auto';panel.style.boxSizing='border-box';
    }
  }
  if(animate&&!waiting){
    board.classList.remove('gun-reveal');void board.offsetWidth;board.classList.add('gun-reveal');
    setTimeout(function(){board.classList.remove('gun-reveal')},900);
  }
  renderStartButton();
  if(S&&C)render();
}
function applyStartStatus(row){
  if(!startGunApplies())return;
  /* Ignore partial metadata-only responses; they say nothing about the starting gun. */
  if(row&&row.start_gate_enabled===undefined&&row.game_started===undefined&&
     (row.now_playing_kind!==undefined||row.now_playing_title!==undefined)&&!('skip_to_finale_at' in row))return;
  /* A missing row is not a confirmation for a card that was issued as gated (g=1) or last
     seen gated: keep the last known state instead of treating it as a legacy ungated event. */
  if(!row&&(startHintInLink()||(startGun.known&&startGun.gated)||((readStartCache()||{}).gated)))return;
  if(typeof noteStartButtonStatus==='function')noteStartButtonStatus(row);
  var wasWaiting=waitingPanelShown(),wasBlocked=marksBlockedByStart();
  startGun.known=true;
  startGun.gated=!!(row&&row.start_gate_enabled);
  startGun.started=gameStartedFromStatus(row);
  startGun.at=row&&row.game_started_at||null;
  startGun.seq=row&&+row.start_seq||0;
  saveStartCache({gated:startGun.gated,started:startGun.started,at:startGun.at});
  var reveal=wasWaiting&&!waitingPanelShown();
  renderStartingGun(reveal);
  if(wasBlocked&&!marksBlockedByStart()){queueBoardReport()}
  if(startGun.started&&!startGun.contentsChecked)checkStoredContents();
}
function refreshStartStatus(){
  if(!startGunApplies()||typeof BingoBoard==='undefined'||!BingoBoard.fetchEventControlStatus)return Promise.resolve();
  var card=C,test=qTestMode();
  return BingoBoard.fetchEventControlStatus(C.event,test).then(function(r){
    if(C!==card||qTestMode()!==test||!r||!r.ok)return;
    applyStartStatus(r.data||null);
  }).catch(function(){});
}
function checkStoredContents(){
  startGun.contentsChecked=true;
  var wt=boardWriteKey();
  if(!wt||typeof BingoBoard==='undefined'||!BingoBoard.fetchCardContents||!C)return;
  var card=C;
  BingoBoard.fetchCardContents(C.event,C.id,qTestMode(),wt).then(function(r){
    if(C!==card||!r||!r.ok||!r.data||r.data.started===false)return;
    var items=r.data.items;
    if(!Array.isArray(items)||(items.length!==24&&items.length!==25))return;
    /* The signed link is authoritative; fall back to the stored contents only if the link has none. */
    if(!Array.isArray(C.items)||!C.items.length){C.items=items.slice();rebuildGrid();layoutCard();renderStartingGun(false)}
    else if(items.join('\0')!==C.items.join('\0')){try{console.info('Stored card contents differ from this link; showing the signed link.')}catch(e){}}
  }).catch(function(){});
}
function setupStartingGun(){
  startGun={card:C,known:false,gated:false,started:true,at:null,seq:0,revealed:false,contentsChecked:false};
  startBusy=false;
  if(typeof seedStartButton==='function')seedStartButton();
  renderStartingGun(false);
  if(!startGunApplies()){syncPrePaintGate(false);return}
  /* Players without a write token cannot poll card state; read the start flag once on open. */
  if(!boardWriteKey())refreshStartStatus();
}
var startPollHooked=false;
/* bfcache restore and tab resume: re-apply the local gate decision before the next paint,
   then re-check the server. A not-started card never shows its grid on restore. */
function recheckStartGateOnResume(fetchStatus){
  if(!C)return;
  if(!startGunApplies()){syncPrePaintGate(false);return}
  if(startGun.card!==C)return;
  renderStartingGun(false);
  if(fetchStatus!==false)refreshStartStatus();
}
var startResumeHooked=false;
function hookStartResume(){
  if(startResumeHooked)return;startResumeHooked=true;
  addEventListener('pageshow',function(e){if(e&&e.persisted)recheckStartGateOnResume()});
  /* The visible-resume tick already reads event_control_status once; only re-apply the local gate decision here. */
  document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible')recheckStartGateOnResume(false)});
}
function hookStartPoll(){
  if(startPollHooked||typeof BingoBoard==='undefined'||!BingoBoard.onEventControlStatus)return;
  startPollHooked=true;
  /* Folded into the card poll's single event_control_status read (also on visibilitychange -> visible). */
  BingoBoard.onEventControlStatus(function(e){
    if(!startGunApplies()||!C||!e||!e.promise)return;
    if(BingoBoard.eventKey(C.event)!==BingoBoard.eventKey(e.event)||qTestMode()!==!!e.test)return;
    var card=C;
    Promise.resolve(e.promise).then(function(r){
      if(C!==card||!r||!r.ok)return;
      applyStartStatus(r.data||null);
      if(qTestMode()===!!e.test)applyFinaleStatus(r.data);
    }).catch(function(){});
  });
}

// ---- Admin card: Start the Game ----
var startBusy=false;
/* Admin Start button: last confirmed gate/started state. Polls that are loading, fail, or
   return nothing leave it unchanged, and the DOM is touched only when the rendered state changes. */
var startBtnState={card:null,gated:false,started:false,at:null,sig:null};
function seedStartButton(){
  startBtnState={card:C,gated:false,started:false,at:null,sig:null};
  if(!C)return;
  var m=readStartCache();
  if(m){startBtnState.gated=!!m.gated;startBtnState.started=!!m.started;startBtnState.at=m.at||null}
  else if(startHintInLink()){startBtnState.gated=true;startBtnState.started=false}
}
function noteStartButtonStatus(row){
  if(startBtnState.card!==C)seedStartButton();
  if(!row){
    /* No controls row confirms a legacy ungated event, unless this card was issued gated. */
    if(!startHintInLink())startBtnState.gated=false;
    return;
  }
  if(typeof row.start_gate_enabled!=='boolean'&&typeof row.game_started!=='boolean')return;
  startBtnState.gated=!!row.start_gate_enabled;
  startBtnState.started=gameStartedFromStatus(row);
  startBtnState.at=row.game_started_at||null;
}
function setHiddenIfChanged(el,hide){if(el&&el.classList.contains('hidden')!==!!hide)el.classList.toggle('hidden',!!hide)}
function renderStartButton(){
  var b=$('#btnStartGame');if(!b)return;
  if(startBtnState.card!==C)seedStartButton();
  var admin=startGunIsAdmin()&&startGunApplies()&&startGun.card===C;
  var gated=!!(admin&&startBtnState.gated);
  var started=!!startBtnState.started;
  var at=startBtnState.at;
  var txt=started?startCopy('start_done'):startCopy('start_button');
  var h=started&&at&&fmtHM(at)?startCopy('started_at_hint').split('{time}').join(fmtHM(at)):startCopy('start_hint');
  var sig=[gated,started,!!startBusy,txt,h,started?String(at||''):''].join('|');
  if(sig===startBtnState.sig&&b.classList.contains('hidden')===!gated)return;
  startBtnState.sig=sig;
  setHiddenIfChanged(b,!gated);
  setHiddenIfChanged($('#startGameGroup'),!gated);
  if(!gated)return;
  var dis=started||startBusy;
  if(b.disabled!==dis)b.disabled=dis;
  if(b.classList.contains('done')!==started)b.classList.toggle('done',started);
  if(b.textContent!==txt)b.textContent=txt;
  var hint=$('#startGameHint span');
  if(hint&&hint.textContent!==h)hint.textContent=h;
}
function fmtHM(iso){var d=new Date(iso);if(isNaN(d.getTime()))return '';return (d.getHours()<10?'0':'')+d.getHours()+':'+(d.getMinutes()<10?'0':'')+d.getMinutes()}
function startGamePrompt(){
  if(!startGunIsAdmin()||startBusy)return;
  if(startGun.known&&(!startGun.gated||startGun.started))return;
  modal('<div style="font-size:40px">🚦</div><h2>Start the Game</h2><p style="font-weight:700">Start the game for every team now?</p><div class="row"><button class="btn big" data-act="yes" id="btnStartConfirm">🚦 Yes, start the game</button><button class="btn" data-act="no">Cancel</button></div>',
  async function(a,m){
    m.remove();
    if(a!=='yes')return;
    await doGameStart();
  });
}
async function doGameStart(){
  if(!startGunIsAdmin()||startBusy)return;
  if(typeof BingoBoard==='undefined'||!BingoBoard.postGameStart){toast('Start control is unavailable.');return}
  startBusy=true;renderStartButton();
  var r=null;
  try{r=await BingoBoard.postGameStart(C.event,C.id,qTestMode(),adminTok,BingoBoard.getDeviceId?BingoBoard.getDeviceId():null)}catch(e){r=null}
  startBusy=false;
  if(r&&r.ok&&r.data&&r.data.started){
    startGun.known=true;startGun.started=true;startGun.at=r.data.game_started_at||new Date().toISOString();startGun.seq=+r.data.start_seq||startGun.seq;
    startGun.gated=true;saveStartCache({gated:true,started:true,at:startGun.at});
    if(startBtnState.card!==C)seedStartButton();
    startBtnState.gated=true;startBtnState.started=true;startBtnState.at=startGun.at;
    renderStartingGun(false);
    ensureFinaleGate();finaleGate.gated=true;finaleGate.started=true;saveFinaleGate();renderFinaleButton();
    if(!marksBlockedByStart())queueBoardReport();
    toast(r.data.already_started?'✅ The game was already started.':'🚦 Game started — cards are live for every team!',3200);
  }else{
    renderStartButton();
    if(r&&(r.status===401||r.status===403))toast('⛔ This admin link is not authorized to start the game.',3600);
    else toast('⚠️ Could not start the game. Check your connection and try again.',3600);
  }
}

// =============== M3: sync-health indicator & admin Skip to Finale ===============
var SYNC_LABELS={live:'Card Live',syncing:'Card Syncing…',offline:'Card Offline',reconnecting:'Card Reconnecting…'};
var syncHealthState='';
function renderSyncHealth(state){
  var hide=!C||verifyMode||(tamper&&tamper.length)||!state;
  ['#syncHealth','#backSyncHealth'].forEach(function(sel){
  var el=$(sel);if(!el)return;
  el.classList.toggle('hidden',!!hide);
  if(hide)return;
  syncHealthState=state;
  el.setAttribute('data-state',state);
  var t=SYNC_LABELS[state]||state;
  if($('.shtext',el).textContent!==t)$('.shtext',el).textContent=t;
  el.title=state==='live'?'Connected — this card is in sync with the leaderboard':state==='syncing'?'Sending or checking card updates…':state==='offline'?'Offline — marks stay saved on this phone and sync when you reconnect':'Online, but the leaderboard could not be reached — retrying';
  });
}
function initSyncHealth(){
  if(typeof BingoBoard==='undefined'||!BingoBoard.onSyncHealth)return;
  BingoBoard.onSyncHealth(function(h){renderSyncHealth(h&&h.state)});
}
var finaleTriggered=false,finaleBusy=false;
function adminCardEligible(){return !!C&&adminTokOk(adminTok)&&!verifyMode&&!(tamper&&tamper.length)}
/* Skip to Finale unlocks after 3 server-recorded bingos for this event and mode.
   Only confirmed status responses change this state; failed or partial reads keep it. */
var FINALE_COPY_DEFAULTS={
 finale_hint:'Jumps the DJ straight to the finale after two confirmations.',
 finale_locked_hint:'Unlocks after the 3rd bingo (awards).',
 finale_outside_awards:'Skip to Finale only works during awards.',
 finale_confirm_1:'This will jump the DJ straight to the finale for everyone listening. Skip to Finale only works during awards.',
 finale_confirm_2:'Confirm once more: the DJ will skip to the finale. Skip to Finale only works during awards, and this cannot be undone from the card.',
 finale_success:'✅ Finale request sent. The DJ will skip to the finale during awards.'
};
var finaleGate={card:null,test:false,count:0,gated:false,started:false,ack:null};
function finaleCopy(k){var v='';try{v=pc(k)}catch(e){}return v||FINALE_COPY_DEFAULTS[k]||''}
function finaleCacheKey(c,test){return 'xlb:finale:'+c.event+(test?':test':':live')}
function saveFinaleGate(){
 if(!finaleGate.card)return;
 lsSet(finaleCacheKey(finaleGate.card,finaleGate.test),{count:finaleGate.count,gated:finaleGate.gated,started:finaleGate.started,ack:finaleGate.ack});
}
function ensureFinaleGate(){
 if(!C)return;
 var test=qTestMode();
 if(finaleGate.card===C&&finaleGate.test===test)return;
 var m=lsGet(finaleCacheKey(C,test),null);
 var st=readStartCache();
 finaleGate={card:C,test:test,count:m&&typeof m.count==='number'?m.count:0,
   gated:m?!!m.gated:(st?!!st.gated:startHintInLink()),
   started:m?!!m.started:(st?!!st.started:true),
   ack:m&&m.ack||null};
}
function finaleLocked(){
 if(!C)return true;
 ensureFinaleGate();
 return finaleGate.count<3||(finaleGate.gated&&!finaleGate.started)||marksBlockedByStart()||waitingPanelShown();
}
function finaleAckRejected(ack){return !!ack&&ack!=='status=accepted'}
function setFinaleClass(el,name,on){if(el&&el.classList.contains(name)!==!!on)el.classList.toggle(name,!!on)}
function renderFinaleButton(){
  var b=$('#btnFinale');if(!b)return;
  var show=adminCardEligible();
  setFinaleClass(b,'hidden',!show);
  setFinaleClass($('#adminSec'),'hidden',!show);
  if(!show)return;
  var locked=!finaleTriggered&&finaleLocked();
  setFinaleClass(b,'done',finaleTriggered);
  setFinaleClass(b,'locked',locked);
  var dis=!!(finaleTriggered||finaleBusy||locked);
  if(b.disabled!==dis)b.disabled=dis;
  var txt=finaleTriggered?'✅ Finale Triggered':'⏭️ Skip to Finale';
  if(b.textContent!==txt)b.textContent=txt;
  var hint=$('#finaleHint span');
  if(hint){
   var h=locked?finaleCopy('finale_locked_hint'):finaleCopy('finale_hint');
   if(finaleTriggered&&finaleGate.card===C&&finaleAckRejected(finaleGate.ack))h=finaleCopy('finale_outside_awards');
   if(hint.textContent!==h)hint.textContent=h;
  }
}
function applyFinaleStatus(row){
 if(!C||!adminCardEligible()||!row||typeof row!=='object')return;
 if(typeof row.test==='boolean'&&row.test!==qTestMode())return;
 ensureFinaleGate();
 var changed=false;
 var count=row.bingo_count;
 if(typeof count==='number'&&isFinite(count)&&count>=0&&Math.floor(count)===count&&count!==finaleGate.count){
   finaleGate.count=count;changed=true;
 }
 if(typeof row.start_gate_enabled==='boolean'){
   var started=gameStartedFromStatus(row);
   if(finaleGate.gated!==row.start_gate_enabled||finaleGate.started!==started){
     finaleGate.gated=row.start_gate_enabled;finaleGate.started=started;changed=true;
   }
 }
 if(row.skip_to_finale_at||row.skip_to_finale===true){
   if(!finaleTriggered){finaleTriggered=true;changed=true}
 }
 var notified=false;
 if(typeof row.skip_finale_ack==='string'&&row.skip_finale_ack&&finaleGate.ack!==row.skip_finale_ack){
   finaleGate.ack=row.skip_finale_ack;changed=true;
   if(finaleAckRejected(row.skip_finale_ack))notified=true;
 }
 if(changed)saveFinaleGate();
 renderFinaleButton();
 if(notified)toast(finaleCopy('finale_outside_awards'),5000);
}
function refreshFinaleStatus(){
  if(!adminCardEligible()||typeof BingoBoard==='undefined'||!BingoBoard.fetchEventControlStatus)return Promise.resolve();
  var card=C,test=qTestMode();return BingoBoard.fetchEventControlStatus(C.event,test).then(function(r){if(C===card&&qTestMode()===test&&r&&r.ok)applyFinaleStatus(r.data)},function(){});
}
function setupFinaleForCard(){
  finaleTriggered=false;finaleBusy=false;
  finaleGate={card:null,test:false,count:0,gated:false,started:false,ack:null};
  ensureFinaleGate();
  renderFinaleButton();
  refreshFinaleStatus();
}
function finaleBlockedMessage(){
 return (finaleGate.gated&&!finaleGate.started)||marksBlockedByStart()||waitingPanelShown()
   ? finaleCopy('finale_outside_awards')
   : finaleCopy('finale_locked_hint');
}
function skipFinalePrompt(){
  if(!adminCardEligible()||finaleTriggered||finaleBusy)return;
  if(finaleLocked()){toast(finaleBlockedMessage(),3600);return}
  var card=C;
  modal('<div style="font-size:40px">'+esc(pc('finale_emoji'))+'</div><h2>Skip to Finale?</h2><p style="font-weight:700">'+esc(finaleCopy('finale_confirm_1'))+'</p><div class="row"><button class="btn big" data-act="next" id="btnFinaleNext">Continue</button><button class="btn" data-act="no">Cancel</button></div>',
  function(a,m){
    m.remove();
    if(a!=='next'||C!==card)return;
    if(finaleLocked()){toast(finaleBlockedMessage(),3600);return}
    modal('<div style="font-size:40px">⚠️</div><h2>Are you sure?</h2><p style="font-weight:700">'+esc(finaleCopy('finale_confirm_2'))+'</p><div class="row"><button class="btn big" data-act="yes" id="btnFinaleConfirm">⏭️ Yes, skip to finale</button><button class="btn" data-act="no">Cancel</button></div>',
    async function(a2,m2){
      m2.remove();
      if(a2!=='yes'||C!==card)return;
      await doSkipToFinale();
    });
  });
}
async function doSkipToFinale(){
  if(!adminCardEligible()||finaleTriggered||finaleBusy)return;
  if(finaleLocked()){toast(finaleBlockedMessage(),3600);renderFinaleButton();return}
  if(typeof BingoBoard==='undefined'||!BingoBoard.postSkipToFinale){toast('Finale control is unavailable.');return}
  finaleBusy=true;renderFinaleButton();
  var r=null,card=C;
  try{r=await BingoBoard.postSkipToFinale(C.event,C.id,qTestMode(),adminTok,BingoBoard.getDeviceId?BingoBoard.getDeviceId():null)}catch(e){r=null}
  if(C!==card)return;
  finaleBusy=false;
  var ack=r&&r.data&&(r.data.skip_finale_ack||r.data.ack_status);
  if(typeof ack==='string'&&ack&&ack.indexOf('status=')!==0)ack='status='+ack;
  if(r&&r.ok&&r.data&&r.data.triggered){
    finaleTriggered=true;
    var rejected=typeof ack==='string'&&finaleAckRejected(ack);
    if(rejected){finaleGate.ack=ack;saveFinaleGate()}
    renderFinaleButton();
    toast(rejected?finaleCopy('finale_outside_awards'):(r.data.already_triggered?'✅ Finale was already triggered.':finaleCopy('finale_success')),rejected?5000:3200);
  }else{
    renderFinaleButton();
    var err=r&&r.error?String(r.error):'';
    if(/finale_requires_3_bingos|game_not_started/.test(err)){
      toast(finaleCopy('finale_outside_awards'),5000);
      refreshFinaleStatus();
    }
    else if(r&&(r.status===401||r.status===403))toast('⛔ This admin link is not authorized to skip to the finale.',3600);
    else if((r&&r.ok)||(ack&&finaleAckRejected(ack))||/rejected|not_awards|outside_awards|ignored/.test(err))toast(finaleCopy('finale_outside_awards'),5000);
    else toast('⚠️ Could not trigger the finale. Check your connection and try again.',3600);
  }
}


// =============== Flip card: front (card) <-> back (Info: leaderboard, radio, sync, admin, theme, help) ===============
var cardFlipped=false,embLbSub=null,embLbRows=[],embLbKey='',embLbStatus=null;
var flipTimer=null,flipSeq=0,flipEnd=null;
function cancelFlipTimer(){
 flipSeq++;
 if(flipTimer!==null){clearTimeout(flipTimer);flipTimer=null}
 var flipper=$('#flipper');
 if(flipper&&flipEnd)flipper.removeEventListener('transitionend',flipEnd);
 flipEnd=null;
}
function settleCardFlip(){cancelFlipTimer();var scene=$('#flipScene');if(scene)scene.classList.remove('flipping')}
function beginCardFlip(){
 cancelFlipTimer();
 var scene=$('#flipScene'),flipper=$('#flipper');if(!scene)return;
 scene.classList.add('flipping');
 var seq=flipSeq;
 var reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
 function finish(){if(seq!==flipSeq)return;settleCardFlip()}
 flipTimer=setTimeout(finish,reduced?250:650);
 if(flipper&&!reduced){
   flipEnd=function(e){
     if(seq!==flipSeq||e.target!==flipper||(e.propertyName!=='transform'&&e.propertyName!=='-webkit-transform'))return;
     finish();
   };
   flipper.addEventListener('transitionend',flipEnd);
 }
}
function setCardFlipped(on){
  var scene=$('#flipScene');if(!scene)return;
  var next=!!on;
  if(next!==cardFlipped)beginCardFlip();
  cardFlipped=next;
  scene.classList.toggle('flipped',cardFlipped);
  var front=$('#cardFront'),back=$('#cardBack'),info=$('#btnInfo');
  if(front){front.setAttribute('aria-hidden',cardFlipped?'true':'false');if(cardFlipped)front.setAttribute('inert','');else front.removeAttribute('inert')}
  if(back){back.setAttribute('aria-hidden',cardFlipped?'false':'true');if(cardFlipped)back.removeAttribute('inert');else back.setAttribute('inert','')}
  if(info)info.setAttribute('aria-expanded',cardFlipped?'true':'false');
  if(cardFlipped){startEmbeddedLeaderboard();var bs=$('#backScroll');if(bs)bs.scrollTop=0;setTimeout(function(){var b=$('#btnBackToCard');if(b&&cardFlipped)try{b.focus({preventScroll:true})}catch(e){}},650)}
  else{setTimeout(function(){try{layoutCard()}catch(e){}},50);var i=$('#btnInfo');if(i)try{i.focus({preventScroll:true})}catch(e){}}
}
function resetCardFlip(){var scene=$('#flipScene');settleCardFlip();cardFlipped=false;if(scene)scene.classList.remove('flipped');var front=$('#cardFront'),back=$('#cardBack');if(front){front.setAttribute('aria-hidden','false');front.removeAttribute('inert')}if(back){back.setAttribute('aria-hidden','true');back.setAttribute('inert','')}stopEmbeddedLeaderboard()}

function embEsc(s){return String(s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function renderEmbeddedLeaderboard(rows,provider,err){
  var B=window.BingoBoard,box=$('#embLbList'),fl=$('#embLbFlags');if(!box)return;
  var test=qTestMode(),h='';
  if(test)h+='<div class="board-flag test">🧪 TEST BOARD — dummy cards only; not the official event board</div>';
  if(provider==='demo')h+='<div class="board-flag demo">🎭 DEMO MODE — this board is simulated on this device until a live database is connected</div>';
  h+=B.boardStatusHtml(embLbStatus);
  if(err&&embLbStatus.lastSuccessAt)h+='<div class="board-flag note">⏸️ Could not reach the database — showing the last view if we have one</div>';
  if(fl)fl.innerHTML=h;
  if(err&&embLbStatus.lastSuccessAt&&embLbRows.length)rows=embLbRows;
  if(!rows||!rows.length){embLbRows=[];box.innerHTML='<div class="board-empty">'+(err?'The board is temporarily unavailable.':'No teams have reported yet. Marks on a card show up here within a minute.')+'</div>';return}
  embLbRows=rows.slice();
  box.innerHTML=rows.map(function(r){
    var one=r.needed===1&&!r.locked;
    var need=r.locked?('🏆 Locked in'+(r.lockMs?' at '+embEsc(B.fmtClock(r.lockMs,true)):'')):('⬜ '+r.needed+' square'+(r.needed===1?'':'s')+' needed');
    var flash=one?'<span class="lb-flash">🔥 ONE AWAY!</span>':'';
    var cls='lb-row'+(r.locked?' locked':'')+(one?' oneaway':'')+(C&&String(r.id)===String(C.id)?' mecard':'');
    var hint=r.locked?'Tap to view card':'Tap to preview grid';
    return '<article class="'+cls+'" role="button" tabindex="0" data-rank="'+r.rank+'" data-id="'+embEsc(r.id)+'" data-needed="'+r.needed+'">'
      +'<div class="lb-rank">'+(r.rank===1?'🥇':r.rank===2?'🥈':r.rank===3?'🥉':r.rank)+'</div>'
      +'<div class="lb-main"><div class="lb-team">'+embEsc(r.team)+'</div>'
      +'<div class="lb-meta">🎯 '+embEsc(B.goalName(r.goal))+'</div></div>'
      +'<div class="lb-stat"><div class="lb-need">'+need+' '+flash+'</div>'
      +'<div class="lb-marked">'+r.marked+' square'+(r.marked===1?'':'s')+' marked</div>'
      +'<div class="lb-tap-hint">'+hint+'</div></div></article>';
  }).join('');
  var u=$('#embLbUpdated');if(u)u.textContent='Tap any team to preview their 5×5 grid — shaded while playing, revealed once locked in.';
}
/* Same read-only preview modal as leaderboard.html (white/green shaded pre-lock, labels after lock-in). */
function openEmbeddedPreview(id){
  var B=window.BingoBoard,r=null,i;
  for(i=0;i<embLbRows.length;i++)if(String(embLbRows[i].id)===String(id)){r=embLbRows[i];break}
  if(!r)return;
  document.querySelectorAll('.lb-preview-modal').forEach(function(x){x.remove()});
  var free=r.free!==false;
  var marks=(Array.isArray(r.cellMarks)&&r.cellMarks.length===25)?r.cellMarks:B.defaultCellMarks(free);
  var reveal=!!(r.locked&&Array.isArray(r.items)&&(r.items.length===24||r.items.length===25));
  var winSet={};
  if(reveal&&B.winningCells){B.winningCells(r.goal,marks).forEach(function(idx){winSet[idx]=1})}
  var cellsHtml='',labels=null;
  if(reveal){labels=r.items.slice(0,free?24:25);if(free)labels.splice(12,0,null)}
  for(i=0;i<25;i++){
    var isFree=free&&i===12,isFilled=!!marks[i]||isFree,isWin=!!winSet[i]&&isFilled;
    var ccls='lb-cell'+(isFilled?' filled':'')+(isFree?' free':'')+(isWin?' win':'');
    if(reveal){cellsHtml+='<div class="'+ccls+'" data-cell="'+i+'">'+(isFree?esc(pc('free_icon'))+' '+esc(pc('free_text')):embEsc(labels[i]||''))+'</div>'}
    else{cellsHtml+='<div class="'+ccls+'" data-cell="'+i+'">'+(isFree?'⭐':'')+'</div>'}
  }
  var status=r.locked?('🏆 Locked in'+(r.lockMs?' at '+embEsc(B.fmtClock(r.lockMs,true)):'')):('⬜ '+r.needed+' square'+(r.needed===1?'':'s')+' needed');
  var note=!r.locked?'Card items stay hidden until this team locks in.':(reveal?'Winning squares are highlighted in gold.':'Item labels were not recorded for this card.');
  var m=document.createElement('div');
  m.className='modal lb-preview-modal';m.id='lbPreviewModal';
  m.innerHTML='<div class="box lb-preview-box"><div class="lb-preview-head"><h2 class="lb-preview-team">'+embEsc(r.team)+'</h2>'
    +'<div class="lb-preview-status'+(r.locked?' locked':'')+'">'+status+'</div>'
    +'<div class="lb-preview-meta">🎯 '+embEsc(B.goalName(r.goal))+' · '+r.marked+'/25 marked</div></div>'
    +'<div class="lb-preview-letters'+(reveal?' revealed':'')+'"><span>B</span><span>I</span><span>N</span><span>G</span><span>O</span></div>'
    +'<div class="lb-mini-grid '+(reveal?'revealed':'shaded')+'" data-mode="'+(reveal?'revealed':'shaded')+'">'+cellsHtml+'</div>'
    +'<div class="lb-preview-note">'+note+'</div>'
    +'<div class="row"><button class="btn big" type="button" data-act="close">Done</button></div></div>';
  m.addEventListener('click',function(e){if(e.target===m||e.target.closest('[data-act="close"]'))m.remove()});
  document.body.appendChild(m);
}
function renderEmbeddedFlagsOnly(){var fl=$('#embLbFlags'),B=window.BingoBoard;if(!fl||!B||!B.boardStatusHtml)return;fl.innerHTML=(qTestMode()?'<div class="board-flag test">🧪 TEST BOARD — dummy cards only; not the official event board</div>':'')+B.boardStatusHtml(embLbStatus)}
function stopEmbeddedLeaderboard(){if(embLbSub){try{embLbSub()}catch(e){}}embLbSub=null;embLbKey=''}
function startEmbeddedLeaderboard(){
  if(typeof BingoBoard==='undefined'||!BingoBoard.subscribe||!C)return;
  var key=C.event+'|'+(qTestMode()?1:0);
  if(embLbSub&&embLbKey===key){if(embLbSub.refresh)embLbSub.refresh();return}
  stopEmbeddedLeaderboard();embLbKey=key;
  embLbStatus=BingoBoard.boardStatusInit();embLbRows=[];renderEmbeddedFlagsOnly();
  embLbSub=BingoBoard.subscribe(C.event,qTestMode(),function(rows,provider,err){BingoBoard.boardStatusNote(embLbStatus,!err);renderEmbeddedLeaderboard(rows,provider,err)});
}
function initFlipCard(){
  var info=$('#btnInfo'),back=$('#btnBackToCard');
  if(info)info.addEventListener('click',function(){setCardFlipped(!cardFlipped)});
  if(back)back.addEventListener('click',function(){setCardFlipped(false)});
  var list=$('#embLbList');
  if(list){
    list.addEventListener('click',function(e){var row=e.target.closest('.lb-row');if(row&&row.dataset.id)openEmbeddedPreview(row.dataset.id)});
    list.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '){var row=e.target.closest('.lb-row');if(row&&row.dataset.id){e.preventDefault();openEmbeddedPreview(row.dataset.id)}}});
  }
  document.addEventListener('keydown',function(e){if(e.key==='Escape'&&cardFlipped&&!document.querySelector('.modal'))setCardFlipped(false)});
  resetCardFlip();
}


// =============== Card radio: inline live stream on the flip card (mechanics from radio.html) ===============
var RADIO_LS_KEY='clbRadioStreamUrl';
var RADIO_BACKOFF=[1000,2000,4000,8000,10000]; // then stays at 10s
var RADIO_WATCHDOG_MS=5000, RADIO_CONNECT_TIMEOUT_MS=15000;
var radio={url:'',wanted:false,live:false,attempt:0,reconnects:0,retry:null,watchdog:null,connectT:null,src:'',state:'off',wired:false,resumeNeeded:false};
function radioNormalizeUrl(raw){var s=String(raw||'').trim();if(!s)return '';try{var u=new URL(s);if(u.protocol==='https:'||u.protocol==='http:')return u.href}catch(e){}return ''}
function radioParamFrom(str,sep){var out='';String(str||'').split(sep).forEach(function(p){if(p.indexOf('stream=')===0){try{out=decodeURIComponent(p.slice(7).replace(/\+/g,'%20'))}catch(e){out=p.slice(7)}}});return out}
var radioBaseUrl='',radioDenied=false,radioIdentity='',radioProbe=CP.createStreamProbe();
function radioCardId(){return C?String(C.event)+'|'+String(C.id)+'|'+(qTestMode()?'test':'live'):''}
function cardStreamKey(){
 var linked=CP.streamLinkKey(location,false);
 if(C&&typeof adminCardEligible==='function'&&adminCardEligible()){
   var saved=lsGet('xlb:rotatedRadioKey:'+radioCardId(),null);
   if(saved&&CP.isStreamKey(saved.key)&&Array.isArray(saved.links)&&(saved.links.indexOf(linked)>=0||saved.key===linked))return saved.key;
 }
 return CP.isStreamKey(linked)?linked:'';
}
function syncCardStreamConfig(){
 var k=cardStreamKey();
 if(C&&EVENT_CONFIG)EVENT_CONFIG.stream_key=k;
 return k;
}
var radioCurrentKey='';
function resolveRadioUrl(){
  var cfg=CP.resolveEventConfig({stream_url:EVENT_CONFIG&&EVENT_CONFIG.stream_url});
  syncCardStreamConfig();
  radioBaseUrl=cfg.stream_url||'';
  radioCurrentKey=C?EVENT_CONFIG.stream_key:CP.streamLinkKey(location,false);
  if(!CP.isStreamKey(radioCurrentKey))radioCurrentKey='';
  var playCfg=CP.createEventConfig({event_id:C?C.event:cfg.event_id,pack_id:PACK.pack_id,stream_url:radioBaseUrl,stream_key:radioCurrentKey});
  return CP.streamUrlWithKey(playCfg.stream_url,playCfg.stream_key);
}
function radioMarkUnavailable(){
  radioStop();
  radioDenied=true;
  radioSetState('unavailable');
}
function radioCheckAccess(){
  if(!radio.wanted||!radio.url||!radioCurrentKey)return;
  var url=radio.url,key=radioCurrentKey;
  radioProbe.check(url,key,function(k){
    return typeof BingoBoard!=='undefined'&&BingoBoard.postValidateStreamKey?BingoBoard.postValidateStreamKey(k):null;
  },function(){
    if(radio.wanted&&radio.url===url&&radioCurrentKey===key)radioMarkUnavailable();
  });
}
function radioAudio(){return document.getElementById('radioAudio')}
function radioCacheBust(url){var sep=url.indexOf('?')===-1?'?':(url.slice(-1)==='?'||url.slice(-1)==='&'?'':'&');return url+sep+'t='+Date.now()}
function radioClearTimers(){clearTimeout(radio.retry);radio.retry=null;clearTimeout(radio.watchdog);radio.watchdog=null;clearTimeout(radio.connectT);radio.connectT=null}
function radioIsCurrent(){var a=radioAudio();return !!a&&a.getAttribute('src')===radio.src&&!!radio.src}
function radioSetState(s){radio.state=s;renderRadio()}
function radioMediaState(s){if('mediaSession' in navigator){try{navigator.mediaSession.playbackState=s}catch(e){}}}
var updateRadioMediaMetadata=CP.createMediaMetadataUpdater();
var radioMediaEnabled=false;
var nowPlayingTracker=null;
function radioNowPlayingContext(){
 if(C&&!(tamper&&tamper.length))return {event:C.event,test:qTestMode()};
 if(!C&&radio.wanted)return {event:EVENT_CONFIG.event_id,test:qTestMode()};
 return null;
}
function applyRadioMediaMetadata(){
 if(!radioMediaEnabled)return;
 var data=nowPlayingTracker?nowPlayingTracker.current():null;
 updateRadioMediaMetadata(data,PACK,window.location.href);
}
function radioMetadataMatches(e){
 var c=radioNowPlayingContext();
 return !!c&&typeof BingoBoard!=='undefined'&&BingoBoard.eventKey(c.event)===BingoBoard.eventKey(e.event)&&!!c.test===!!e.test;
}
if(typeof BingoBoard!=='undefined'&&BingoBoard.createNowPlayingTracker){
 nowPlayingTracker=BingoBoard.createNowPlayingTracker({
   getContext:radioNowPlayingContext,
   onData:function(){applyRadioMediaMetadata()},
   onReset:function(){applyRadioMediaMetadata()}
 });
 /* The card poll now reads event_control_status itself (shared with the starting gun),
    and the tracker applies that response via onEventControlStatus. */
}
function refreshRadioMetadataOnVisible(){
 if(document.visibilityState!=='visible'||!nowPlayingTracker)return;
 if(radio.wanted||(C&&!verifyMode&&!(tamper&&tamper.length)))nowPlayingTracker.refresh(true);
}
function radioMetadataPlaybackStarted(){
 if(!radio.wanted||!radioIsCurrent()||!nowPlayingTracker)return;
 /* A failed request is retried at the normal throttle interval. */
 nowPlayingTracker.start();
}
function syncRadioMetadataContext(){
 if(!nowPlayingTracker)return;
 nowPlayingTracker.sync();
 applyRadioMediaMetadata();
 if(radio.wanted)nowPlayingTracker.start();
}
function setupRadioMediaSession(){
  if(!('mediaSession' in navigator))return;
  radioMediaEnabled=true;
  applyRadioMediaMetadata();
  var handlers={play:function(){radioStart()},pause:function(){radioStop()},stop:function(){radioStop()}};
  Object.keys(handlers).forEach(function(k){try{navigator.mediaSession.setActionHandler(k,handlers[k])}catch(e){}});
}
function radioConnect(bust){
  var a=radioAudio();if(!a)return;
  radioClearTimers();
  if(!radio.wanted)return;
  if(!radio.url||!CP.isStreamKey(radioCurrentKey)){radioStop();return}
  if(navigator.onLine===false){
    radioSetState('offline');
    radio.retry=setTimeout(function(){radio.retry=null;radioScheduleReconnect('offline-retry')},10000);
    return;
  }
  radioSetState(bust&&radio.reconnects>0?'reconnecting':'connecting');
  radio.src=bust?radioCacheBust(radio.url):radio.url;
  try{a.pause()}catch(e){}
  a.src=radio.src;
  a.load();
  var p=a.play();
  if(p&&p.catch){p.catch(function(err){
    if(!radio.wanted)return;
    if(err&&err.name==='NotAllowedError'){radio.wanted=false;radio.resumeNeeded=true;radioClearTimers();radioSetState('off');radioMediaState('paused');toast('📻 Tap Radio on the back of the card to resume')}
  })}
  radio.connectT=setTimeout(function(){radio.connectT=null;if(radio.wanted&&!radio.live)radioScheduleReconnect('connect timeout')},RADIO_CONNECT_TIMEOUT_MS);
  radioCheckAccess();
}
function radioScheduleReconnect(reason){
  if(!radio.wanted)return;
  radioClearTimers();
  radio.live=false;
  radioSetState(navigator.onLine===false?'offline':'reconnecting');
  var delay=RADIO_BACKOFF[Math.min(radio.attempt,RADIO_BACKOFF.length-1)];
  radio.attempt++;
  radio.retry=setTimeout(function(){radio.retry=null;if(!radio.wanted)return;radio.reconnects++;radioConnect(true)},delay);
  radioCheckAccess();
}
// Must be called synchronously from a user gesture (tap) so iOS Safari unlocks audio.
function radioStart(){
  if(!radio.wanted||!radio.url){radio.url=resolveRadioUrl()}
  if(!radioCurrentKey){radioStop();renderRadio();return}
  if(radioDenied){renderRadio();return}
  if(!radio.url){renderRadio();toast('🔇 No radio stream is configured for this card');return}
  if(radio.wanted&&(radio.live||radio.retry||radio.connectT))return;
  radio.wanted=true;radio.resumeNeeded=false;radio.attempt=0;
  setupRadioMediaSession();
  radioMediaState('playing');
  radioConnect(radio.reconnects>0||!!(radioAudio()&&radioAudio().getAttribute('src')));
}
function radioStop(){
  var a=radioAudio();
  radio.wanted=false;radio.live=false;radio.resumeNeeded=false;
  radioClearTimers();
  radioProbe.cancel();
  if(a){try{a.pause()}catch(e){}a.removeAttribute('src');try{a.load()}catch(e){}}
  radio.src='';
  radioMediaState('paused');
  radioSetState('off');
}
function radioToggle(){if(radio.wanted)radioStop();else radioStart()}
function wireRadioAudio(){
  var a=radioAudio();if(!a||radio.wired)return;radio.wired=true;
  a.addEventListener('playing',function(){if(!radio.wanted||!radioIsCurrent())return;radioClearTimers();radio.live=true;radio.attempt=0;radioSetState('live');radioMediaState('playing');radioMetadataPlaybackStarted()});
  a.addEventListener('play',radioMetadataPlaybackStarted);
  a.addEventListener('timeupdate',function(){
    if(!radio.wanted||!radio.live||!radioIsCurrent()||a.paused||a.ended||!nowPlayingTracker)return;
    nowPlayingTracker.refresh(false);
  });
  a.addEventListener('waiting',function(){if(!radio.wanted||!radioIsCurrent())return;if(radio.live)radioSetState('buffering');clearTimeout(radio.watchdog);
    radio.watchdog=setTimeout(function(){radio.watchdog=null;if(radio.wanted&&(a.readyState<3||!radio.live))radioScheduleReconnect('buffering > 5s')},RADIO_WATCHDOG_MS)});
  ['canplay','canplaythrough'].forEach(function(ev){a.addEventListener(ev,function(){if(radio.live)clearTimeout(radio.watchdog)})});
  a.addEventListener('stalled',function(){if(!radio.wanted||!radioIsCurrent())return;if(radio.live)radioSetState('buffering');clearTimeout(radio.watchdog);
    radio.watchdog=setTimeout(function(){radio.watchdog=null;if(radio.wanted&&a.readyState<3)radioScheduleReconnect('stalled > 5s');else if(radio.wanted&&!radio.live)radioScheduleReconnect('stalled')},RADIO_WATCHDOG_MS)});
  a.addEventListener('error',function(){if(!radio.wanted||!radioIsCurrent())return;radioScheduleReconnect('error')});
  a.addEventListener('ended',function(){if(!radio.wanted||!radioIsCurrent())return;radioScheduleReconnect('ended')});
  a.addEventListener('progress',function(){if(radio.watchdog&&a.readyState>=3&&!a.paused){clearTimeout(radio.watchdog);radio.watchdog=null}});
  window.addEventListener('offline',function(){if(radio.wanted){radio.live=false;radioSetState('offline')}});
  window.addEventListener('online',function(){if(!radio.wanted)return;if(radio.live&&a.readyState>=3&&!a.paused)return;radioClearTimers();radio.attempt=0;radio.reconnects++;radioConnect(true)});
  document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible'&&radio.wanted&&!radio.live&&!radio.retry&&!radio.connectT&&a.paused)radioScheduleReconnect('visible & not live')});
}
var RADIO_PILL={off:['🔇','Radio off'],nostream:['🔇','No radio stream configured'],connecting:['🔈','Radio connecting'],live:['🔊','Radio live'],buffering:['🔈','Radio buffering'],reconnecting:['🔈','Radio reconnecting'],offline:['🔇','Radio offline — will reconnect'],unavailable:['🔇','Radio Unavailable'],nokey:['🔇','Radio Unavailable']};
var RADIO_PILL_TEXT={off:'Radio Off',nostream:'Radio Off',connecting:'Radio Connecting…',live:'Radio Playing',buffering:'Radio Connecting…',reconnecting:'Radio Reconnecting…',offline:'Radio Offline',unavailable:'Radio Unavailable',nokey:'Radio Unavailable'};
var RADIO_BTN={off:'🔇 Radio Off — Tap to Listen',nostream:'🔇 Radio Off — no stream configured',connecting:'🔈 Radio Connecting…',live:'🔊 Radio Playing — Tap to Stop',buffering:'🔈 Radio Connecting… — buffering',reconnecting:'🔈 Radio Reconnecting…',offline:'🔇 Radio Offline — Tap to Stop',unavailable:'🔇 Radio Unavailable',nokey:'🔇 Radio Unavailable — no listening key on this card'};
function renderRadio(){
  var pill=$('#radioPill'),btn=$('#btnRadioToggle');
  var s=radio.url?radio.state:'nostream';
  if(!radio.url&&radio.state!=='off')s=radio.state;
  if(radioDenied)s='unavailable';
  else if(!radioCurrentKey&&(C||radioBaseUrl))s='nokey';
  var hidePill=!C||verifyMode;
  if(pill){
    pill.classList.toggle('hidden',hidePill);
    if(pill.getAttribute('data-state')!==s)pill.setAttribute('data-state',s);
    var pp=RADIO_PILL[s]||RADIO_PILL.off;
    var ic=$('.rpicon',pill);if(ic){if(ic.textContent!==pp[0])ic.textContent=pp[0]}else if(pill.textContent!==pp[0])pill.textContent=pp[0];
    var rt=$('.rptext',pill),rlabel=RADIO_PILL_TEXT[s]||RADIO_PILL_TEXT.off;if(rt&&rt.textContent!==rlabel)rt.textContent=rlabel;
    pill.setAttribute('aria-label',(pp[0]?pp[0]+' ':'')+rlabel);pill.title=(pp[0]?pp[0]+' ':'')+rlabel+(s==='nostream'?' (no stream configured)':'');
  }
  if(btn){
    if(btn.getAttribute('data-state')!==s)btn.setAttribute('data-state',s);
    var t=RADIO_BTN[s]||RADIO_BTN.off;
    if(btn.textContent!==t)btn.textContent=t;
    btn.setAttribute('aria-pressed',radio.wanted?'true':'false');
    btn.classList.toggle('nostream',s==='nostream'||s==='unavailable'||s==='nokey');
    btn.disabled=s==='nostream'||s==='unavailable'||s==='nokey';
  }
}
function refreshRadioUrl(){
  var prevUrl=radio.url,prevKey=radioCurrentKey;
  var u=resolveRadioUrl(),id=radioCardId();
  if(id!==radioIdentity||u!==prevUrl||prevKey!==radioCurrentKey){
    if(radio.wanted)radioStop();
    radioDenied=false;
    radioIdentity=id;
    radio.url=u;
  }
  renderRadio();
}
var gskReveal=false,gskBusy=false,gskRotated=false,gskError='';
var GSK_ROTATED_MSG='Radio key rotated — old links can no longer play the radio. Re-share these new links with every team.';
function genStreamAllowed(){
 var g=$('#gen');
 return !!adminPw()&&!!g&&g.classList.contains('on')&&!C;
}
function genStreamState(){
 var cards=G&&Array.isArray(G.cards)?G.cards:[];
 var out={cards:cards,key:'',event:'',expires:'',problem:'',missing:''};
 var missing='The current radio listening key is not available on this device. It is only saved in the browser that generated or rotated these cards.';
 if(!cards.length){
   out.missing=missing;
   out.problem='Rotate is unavailable because this browser has no saved cards from which to rebuild the existing card links.';
   return out;
 }
 try{
   var first=cards[0];
   cards.forEach(function(c){
     if(!c||typeof c!=='object'||!c.id||!c.event||!Array.isArray(c.items)||c.items.length<24)throw new Error('incomplete card');
     if(String(c.event)!==String(first.event))throw new Error('mixed events');
     var link=linkFor(c),params=new URLSearchParams(link.slice(link.indexOf('#')+1));
     var payload=params.get('c');
     if(!payload||params.get('s')!==sig('c|'+payload))throw new Error('invalid link');
     var decoded=decodeCard(payload);
     if(decoded.id!==c.id||String(decoded.event)!==String(c.event)||decoded.team!==String(c.team||'Team')||JSON.stringify(decoded.items)!==JSON.stringify(c.items))throw new Error('mismatched card');
     if(!GOALS[c.goal]||!THEMES[c.theme])throw new Error('unknown card settings');
     if(c.at&&!adminTokOk(c.at))throw new Error('bad admin token');
   });
   out.event=String(first.event);
 }catch(e){
   out.missing=missing;
   out.problem='Rotate is unavailable because the existing card links cannot be rebuilt from the data saved in this browser.';
   return out;
 }
 var keys=cards.map(function(c){return c.sk});
 if(CP.isStreamKey(keys[0])&&keys.every(function(k){return k===keys[0]}))out.key=keys[0];
 else out.missing=missing;
 var exp=cards[0].skExpires;
 if(exp&&isFinite(+new Date(exp))&&cards.every(function(c){return c.skExpires===exp}))out.expires=exp;
 else out.problem='Rotate is unavailable because the saved cards do not include the radio key expiry time.';
 if(!out.problem&&cards.some(function(c){return c.skTest&&!CP.isStreamKey(c.skTest)}))out.problem='Rotate is unavailable because the saved test card links cannot be rebuilt from this browser.';
 return out;
}
function genStreamBase(){
 var u=radioNormalizeUrl(G&&G.stream);
 if(u)return u;
 try{var saved=radioNormalizeUrl(appStore('local').getItem(RADIO_LS_KEY)||'');if(saved)return saved}catch(e){}
 try{if(typeof BOARD_CONFIG!=='undefined'&&BOARD_CONFIG.radioStreamUrl)return radioNormalizeUrl(BOARD_CONFIG.radioStreamUrl)}catch(e){}
 return '';
}
function renderGenStreamKey(){
 var sec=$('#gStreamKey');if(!sec)return;
 var val=$('#gStreamKeyValue'),links=$('#gRotatedLinks'),notice=$('#gStreamRotated');
 if(!genStreamAllowed()){
   gskReveal=false;
   sec.classList.add('hidden');
   if(val)val.textContent='';
   if(links)links.innerHTML='';
   if(notice){notice.textContent='';notice.classList.add('hidden')}
   return;
 }
 sec.classList.remove('hidden');
 var st=genStreamState();
 val.textContent=st.key?(gskReveal?st.key:'••••••••••••••••••••••••••••••••'):'';
 val.classList.toggle('hidden',!st.key);
 var msg=$('#gStreamKeyMsg'),base=genStreamBase();
 var messages=[];
 if(st.missing)messages.push(st.missing);
 if(st.key&&!base)messages.push('No radio stream URL is configured, so the stream URL cannot be copied.');
 if(st.problem)messages.push(st.problem);
 if(gskError)messages.push(gskError);
 msg.textContent=messages.join(' ');
 msg.classList.toggle('hidden',!messages.length);
 $('#gStreamKeyEvent').textContent=st.event?'Event: '+st.event:'';
 var rev=$('#gStreamReveal'),cp=$('#gStreamCopy'),rot=$('#gStreamRotate');
 rev.textContent=gskReveal?'Hide':'Reveal';rev.setAttribute('aria-pressed',gskReveal?'true':'false');
 rev.disabled=!st.key;
 cp.disabled=!(st.key&&base);
 rot.disabled=!!st.problem||gskBusy||gskGenerating;
 rot.textContent=gskBusy?'Rotating…':'Rotate stream key';
 if(gskRotated){
   notice.textContent=GSK_ROTATED_MSG;notice.classList.remove('hidden');
   links.innerHTML=st.cards.map(function(c,ri){
     return '<li><strong>'+esc(c.team)+(c.at?' (Admin card)':'')+'</strong><textarea readonly data-rot="'+ri+'" rows="2" aria-label="New card link for '+esc(c.team)+'">'+esc(linkFor(c))+'</textarea></li>';
   }).join('');
   links.classList.remove('hidden');
 }else{
   notice.textContent='';notice.classList.add('hidden');
   links.innerHTML='';links.classList.add('hidden');
 }
}
async function copyGenStreamUrl(){
 if(!genStreamAllowed())return;
 var st=genStreamState(),base=genStreamBase();
 if(!st.key||!base){renderGenStreamKey();return}
 var ok=await copyText(CP.streamUrlWithKey(base,st.key));
 toast(ok?'📋 Stream URL copied':'Copy failed');
}
function rotateGenStreamPrompt(){
 if(!genStreamAllowed()){showGenerator();return}
 var st=genStreamState();
 if(st.problem||gskBusy||gskGenerating){renderGenStreamKey();return}
 var snapshot=JSON.stringify(st.cards);
 modal('<h2>Rotate radio listening key?</h2><p style="font-weight:700">The current radio key will stop working immediately for live and test cards. Card contents stay the same, but you must re-share the new links with every team and update the radio launcher.</p><div class="row"><button class="btn big" data-act="yes" id="gStreamRotateConfirm">Rotate stream key</button><button class="btn" data-act="no">Cancel</button></div>',
 function(a,m){m.remove();if(a==='yes')rotateGenStreamKey(snapshot)});
}
async function rotateGenStreamKey(snapshot){
 if(!genStreamAllowed()){showGenerator();return}
 var st=genStreamState();
 if(st.problem||gskBusy||gskGenerating){renderGenStreamKey();return}
 if(snapshot!==JSON.stringify(st.cards)){gskError='The saved cards changed. Review them and rotate again.';renderGenStreamKey();return}
 var persisted=lsGet('xlb:gen',null);
 if(!persisted||JSON.stringify(persisted.cards)!==snapshot){gskError='The cards saved in this browser differ from the ones shown here. Reopen the generator and try again.';renderGenStreamKey();return}
 if(typeof BingoBoard==='undefined'||!BingoBoard.postRegisterStreamKey){gskError='Key rotation is unavailable.';renderGenStreamKey();return}
 var key,testKey;
 try{
   do{key=CP.generateStreamKey()}while(key===st.key||st.cards.some(function(c){return c.skTest===key}));
   do{testKey=CP.generateStreamKey()}while(testKey===key||testKey===st.key||st.cards.some(function(c){return c.skTest===testKey}));
 }catch(e){gskError='Could not create a secure radio key. Nothing was changed.';renderGenStreamKey();return}
 gskBusy=true;gskError='';renderGenStreamKey();
 var r=null;
 try{r=await BingoBoard.postRegisterStreamKey(st.event,key,st.expires,adminPw(),{testKey:testKey})}catch(e){r=null}
 gskBusy=false;
 if(!r||!r.ok){
   if(r&&(r.status===401||r.status===403)){
     setAdminPw('');showGenerator();toast('Organizer password was rejected. The radio key was not rotated.',3600);return;
   }
   gskError='Could not rotate the radio key. The existing links were kept. Check your connection and try again.';
   renderGenStreamKey();return;
 }
 st.cards.forEach(function(c){c.sk=key;c.skTest=testKey});
 if(EVENT_CONFIG&&EVENT_CONFIG.event_id===st.event)EVENT_CONFIG.stream_key=key;
 var saved=false;
 try{appStore('local').setItem('xlb:gen',JSON.stringify(G));saved=true}catch(e){}
 if(!saved)gskError='The new key was registered, but this browser could not save it. Copy the new links now before closing this page.';
 gskReveal=false;gskRotated=true;
 renderCards();
 renderGenStreamKey();
 try{$('#gStreamKey').scrollIntoView({behavior:'smooth',block:'start'})}catch(e){}
}

function initRadio(){
  wireRadioAudio();
  document.addEventListener('visibilitychange',refreshRadioMetadataOnVisible);
  radio.url=resolveRadioUrl();
  var btn=$('#btnRadioToggle');
  if(btn)btn.addEventListener('click',function(e){e.preventDefault();radioToggle()});
  if($('#gStreamReveal'))$('#gStreamReveal').addEventListener('click',function(){if(!genStreamAllowed())return;if(!genStreamState().key)return;gskReveal=!gskReveal;renderGenStreamKey()});
  if($('#gStreamCopy'))$('#gStreamCopy').addEventListener('click',copyGenStreamUrl);
  if($('#gStreamRotate'))$('#gStreamRotate').addEventListener('click',rotateGenStreamPrompt);
  ['#gStream'].forEach(function(sel){$(sel)&&$(sel).addEventListener('change',function(){if(!genStreamAllowed())return;readGen();renderCards()})});
  window.addEventListener('hashchange',function(){setTimeout(refreshRadioUrl,0)});
  renderRadio();
}

/* Pause decorative CSS animations while the page is hidden; audio is unaffected. */
(function(){function syncPageVisibility(){if(document.body)document.body.classList.toggle('page-hidden',document.visibilityState==='hidden')}
 document.addEventListener('visibilitychange',syncPageVisibility);syncPageVisibility()})();

// =============== ROUTER ===============
function show(id){var prev=document.querySelector('.screen.on');document.querySelectorAll('.screen').forEach(function(s){s.classList.toggle('on',s.id===id)});var active=document.querySelector('.screen.on'),snow=active&&active.querySelector('.snow');
 if(prev!==active||!snow||!snow.firstChild)buildSnow(snowTheme||document.body.getAttribute('data-theme'));
 else document.querySelectorAll('.snow').forEach(function(el){if(el!==snow&&el.firstChild)el.innerHTML=''});
 if(typeof renderGenStreamKey==='function'){if(id!=='gen'){gskReveal=false;renderGenStreamKey()}else renderGenStreamKey()}}
function route(){var h=location.hash.slice(1),params={};h.split('&').forEach(function(p){var k=p.indexOf('=');if(k>0)params[p.slice(0,k)]=p.slice(k+1)});
 document.querySelectorAll('.modal').forEach(function(m){m.remove()});promptOpen=false;
 if(params.c){try{var c=decodeCard(params.c),v=null,probs=[];if(params.s!==sig('c|'+params.c))probs.push(params.s?'Card details (items, goal, team, etc.) do not match the organizer\'s signature.':'This link has no organizer signature.');
  if(params.wt)c.wt=String(params.wt).toLowerCase();
  adminTok=adminTokOk(String(params.at||'').toLowerCase())?String(params.at).toLowerCase():'';
  if(params.w){var ww=params.w.split('.');v={m:ww[0],ts:ww[1]};if(params.ws!==sig('w|'+params.c+'|'+params.w))probs.push('The marks or lock-in time were edited.');
   var ts=+ww[1];if(!(ts>0)||(c.ct&&ts<c.ct-300000)||ts>Date.now()+300000)probs.push('The lock-in time is impossible for this card.')}
  openCard(c,v,probs);commit.wasWin=!!goalResult();return}catch(e){console.error(e);alert('Sorry, this bingo card link looks broken or incomplete. Ask the organizer to resend it.')}}
 adminTok='';stopCardSync();C=null;startGun.card=null;renderStartingGun(false);syncPrePaintGate(false);resetCardFlip();renderSyncHealth('');renderFinaleButton();refreshRadioUrl();try{if(typeof BingoBoard!=='undefined'&&BingoBoard.setActiveCard)BingoBoard.setActiveCard(null)}catch(e){}document.body.classList.remove('test-mode');var tb=$('#testBanner');if(tb){tb.classList.add('hidden');tb.textContent=''}openGen()}
function iconize(){try{var cv=document.createElement('canvas');cv.width=cv.height=180;var x=cv.getContext('2d');var g=x.createLinearGradient(0,0,0,180);g.addColorStop(0,'#d4142a');g.addColorStop(1,'#7d0b14');x.fillStyle=g;x.fillRect(0,0,180,180);x.font='110px serif';x.textAlign='center';x.textBaseline='middle';x.fillText(pc('icon_emoji'),90,96);
 var l=document.createElement('link');l.rel='apple-touch-icon';l.href=cv.toDataURL();document.head.appendChild(l);var l2=document.createElement('link');l2.rel='icon';l2.href=l.href;document.head.appendChild(l2)}catch(e){}}
// wire up
document.addEventListener('DOMContentLoaded',function(){
 $('#grid').addEventListener('click',onCellTap);
 $('#grid').addEventListener('dblclick',function(e){e.preventDefault()});
 $('#grid').addEventListener('contextmenu',function(e){e.preventDefault()});
 $('#btnLock').addEventListener('click',function(){promptOpen=false;lockPrompt()});
 var bto=$('#btnTakeOver');if(bto)bto.addEventListener('click',takeOverPrimaryPrompt);
 if(typeof BingoBoard!=='undefined'){
   if(BingoBoard.onCardState)BingoBoard.onCardState(applyRemoteState);
   if(BingoBoard.onSyncStatus)BingoBoard.onSyncStatus(function(st){if(st==='not_primary'&&cardSyncSub)cardSyncSub.refresh()});
 }
 $('#btnCert').addEventListener('click',function(){showCert(false)});var btnBoard=$('#btnBoard');if(btnBoard)btnBoard.addEventListener('click',function(){if(C)openLeaderboard(C.event,qTestMode())});$('#btnMenu').addEventListener('click',showMenu);$('#btnHelp').addEventListener('click',showHelp);var gBoard=$('#gBoard');if(gBoard)gBoard.addEventListener('click',function(){readGen();openLeaderboard(G.event,false)});
 var gPwGo=$('#gPwGo');if(gPwGo)gPwGo.addEventListener('click',unlockGenerator);var gPw=$('#gPw');if(gPw)gPw.addEventListener('keydown',function(e){if(e.key==='Enter')unlockGenerator()});
 var gWipe=$('#gWipeAll');if(gWipe)gWipe.addEventListener('click',wipeAllPrompt);
 $('#gGen').addEventListener('click',function(){generate()});
 $('#gTeams').addEventListener('input',function(){fillAdminSelect()});
 if($('#gAdmin'))$('#gAdmin').addEventListener('change',function(){var names=teamNamesNow(),v=this.value;G.adminTeam=(v!==''&&names[+v])?names[+v]:'';lsSet('xlb:gen',G)});$('#gReset').addEventListener('click',function(){if(confirm('Replace the item list with the default list?')){G.addons=[];$('#gItems').value=DEFAULT_ITEMS.join('\n');renderAddons();itemCount();readGen()}});
 $('#gItems').addEventListener('input',itemCount);$('#gCode').addEventListener('change',function(){readGen();itemCount()});$('#gCodeClear').addEventListener('click',function(){delete G.codeKey;$('#gCode').value='';lsSet('xlb:gen',G);codeUI();itemCount();toast('Organizer code removed for new cards')});$('#gFree').addEventListener('change',function(){itemCount();readGen()});
 ['#gEvent','#gTeams','#gGoal','#gTheme','#gItems'].forEach(function(s){$(s).addEventListener('change',function(){readGen();if(s==='#gTheme')setTheme(G.theme==='random'?genTheme():G.theme);if(s==='#gTeams'||s==='#gEvent')checkTeams()})});
 var gTeams=$('#gTeams');if(gTeams)gTeams.addEventListener('input',checkTeams);
 var gTeamWarn=$('#gTeamWarn');if(gTeamWarn)gTeamWarn.addEventListener('click',function(e){if(e.target&&e.target.closest&&e.target.closest('#gTeamTrim'))trimTeams()});
 $('#cardList').addEventListener('click',function(e){var b=e.target.closest('[data-gact]');if(b){syncLinkSettings();genAction(b.dataset.gact,+b.dataset.i)}});
 $('#gShareAll').addEventListener('click',function(){syncLinkSettings();return shareAll()});
 wireGeneratedLinks();
 applyPackChrome();
 var ads=$('#gAddonSearch');if(ads){ads.addEventListener('input',function(){addonQuery=ads.value;renderAddons()});$('#gAddonResults').addEventListener('change',function(e){var t=e.target;if(t&&t.getAttribute('data-addon-toggle'))toggleAddon(t.getAttribute('data-addon-toggle'),t.checked)})}
 $('#gPreview').addEventListener('click',function(){readGen();if(!checkTeams()){toast('Shorten the team names that are over '+(((typeof BingoBoard!=='undefined'&&BingoBoard.TEAM_MAX)||40))+' characters, or tap Trim.',3200);return}var items=itemList(),need=G.free?24:25;if(items.length<need)return alert('Need '+need+' items');location.hash=cardFrag({ct:Date.now(),id:'DEMO'+rid(2),event:G.event,team:'Preview Team',goal:G.goal,theme:G.theme==='random'?genTheme():G.theme,free:G.free,items:items.slice(0,need),q:QBANK.length?Math.floor(Math.random()*QBANK.length):0})});
 var rt;function relayout(){clearTimeout(rt);rt=setTimeout(function(){buildLights();layoutCard()},60)}
 addEventListener('resize',relayout);addEventListener('orientationchange',relayout);if(window.visualViewport)visualViewport.addEventListener('resize',relayout);
 addEventListener('hashchange',route);
 document.addEventListener('gesturestart',function(e){e.preventDefault()});
 addEventListener('pagehide',function(){if(qPromptOpen&&S&&S.qStart&&!S.locked){save()}});
 addEventListener('visibilitychange',function(){if(document.visibilityState==='hidden'&&qPromptOpen&&S&&S.qStart&&!S.locked)save()});
 hookStartPoll();hookStartResume();if($('#btnStartGame'))$('#btnStartGame').addEventListener('click',startGamePrompt);iconize();initSyncHealth();initFlipCard();initRadio();if($('#btnFinale'))$('#btnFinale').addEventListener('click',skipFinalePrompt);route();
 if(document.fonts&&document.fonts.ready)document.fonts.ready.then(layoutCard);
});
window.__bingo={eventConfig:function(){return EVENT_CONFIG},activePack:function(){return PACK},renderAddons:renderAddons,toggleAddon:toggleAddon,get state(){return S},get card(){return C},layoutCard:layoutCard,setTheme:setTheme,GOALS:GOALS,encodeCard:encodeCard,decodeCard:decodeCard,cardFrag:cardFrag,linkFor:linkFor,sig:sig,hmacHex:hmacHex,smsHref:smsHref,orgHash:orgHash,orgKey:orgKey,qrInfo:qrInfo,DEFAULT_ITEMS:DEFAULT_ITEMS,
 qCount:function(){return QBANK.length},qBankScan:function(){var n=QBANK.length,bad=0,curly=0,ellip=0,acute=0,legacy=0,i,blob,reBad=/â|\uFFFD/;
  for(i=0;i<n;i++){blob=[QBANK[i].q,QBANK[i].a].concat(QBANK[i].d||[]).join("\n");
   if(reBad.test(blob)||blob.indexOf("\uFFFD")>=0)bad++;
   if(/[\u201C\u201D]/.test(blob))curly++;
   if(/\u2026/.test(blob))ellip++;
   if(/\u00E9/.test(blob))acute++;
   if(/four main food groups/i.test(blob))legacy++;}
  return {n:n,bad:bad,curly:curly,ellip:ellip,acute:acute,legacy:legacy}},
 qDeckFor:qDeckFor,qTestCount:function(){return TEST_BANK.length},
 qMeta:function(){var bank=qBank(),deck=qDeck(C),k=(S&&S.qAttempt)|0,n=deck.length,idx=n?deck[k%n]:-1,Q=n?bank[idx]:null,lab=Q&&/^TEST(?: \d+)?:/.test(Q.q)?Q.q.split(":")[0]:null;
  return {n:bank.length,test:qTestMode(),attempt:k,start:C&&C.q,idx:idx,wrapped:k>=n,label:lab}},
 get qIndex(){return C&&C.q},qTestMode:qTestMode,stateKey:function(){return C?stateKey():''},get qAttempt(){return S&&S.qAttempt},get qLeft(){return qLeft()},
 startTrivia:startTrivia,forceTimeout:function(){if(S){S.qStart=Date.now()-Q_SECS*1000-50;save()}clearQTimer();document.querySelectorAll('.modal').forEach(function(x){x.remove()});promptOpen=false;qPromptOpen=false;failTrivia('time')},
 simulateClose:function(){if(S){S.qClosed=true;save()}sessionQ(false)},CHEERS:CHEERS,cheerLine:cheerLine,cheerIndex:cheerIndex,cheerFill:cheerFill,cardBanner:cardBanner,familyEvent:familyEvent,familyInput:familyInput,certText:certText,shareText:shareText,fmtShortTime:fmtShortTime,fmtLocal:fmtLocal,fmtUtc:fmtUtc,cheerTime:cheerTime,adminPw:function(){return !!adminPw()},defaultBase:defaultBase,verifyUrl:verifyUrl,certCanvas:certCanvas,claimFooter:claimFooter,copyCertImage:copyCertImage,sendCertToGroup:sendCertToGroup,queueBoardReport:queueBoardReport,boardWriteKey:boardWriteKey,openLeaderboard:openLeaderboard,squaresNeeded:function(g,m){return (typeof BingoBoard!=='undefined')?BingoBoard.squaresNeeded(g,m):null},checkTeams:checkTeams,trimTeams:trimTeams,teamLines:teamLines,generate:generate,lockAdmin:function(){setAdminPw('')},isPrimaryDevice:isPrimaryDevice,refreshEmbeddedLeaderboard:function(){return embLbSub&&embLbSub.refresh?embLbSub.refresh():null},embeddedLeaderboardStatus:function(){return embLbStatus},radioState:function(){var a=radioAudio();return {url:radio.url,wanted:radio.wanted,live:radio.live,state:radio.state,attempt:radio.attempt,reconnects:radio.reconnects,paused:a?a.paused:null,src:a?(a.getAttribute('src')||''):''}},setCardFlipped:setCardFlipped,isCardFlipped:function(){return cardFlipped},WORD_ITEMS:WORD_ITEMS,WORD_CAP:WORD_CAP,isWordItem:isWordItem,pickBalanced:pickBalanced,LEGACY_DEFAULT_ITEMS:LEGACY_DEFAULT_ITEMS,adminTok:function(){return adminTok},getRemotePrimary:function(){return remotePrimary},refreshCardState:function(){return cardSyncSub?cardSyncSub.refresh():Promise.resolve()},applyRemoteState:applyRemoteState};
})();
