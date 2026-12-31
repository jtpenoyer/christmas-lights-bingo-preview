/* Christmas Lights Bingo — live leaderboard core.
   Works in the browser and in Node tests. No CDN. */
(function(root){
'use strict';

var LINES=(function(){var L=[],r,c;for(r=0;r<5;r++)L.push([0,1,2,3,4].map(function(x){return r*5+x}));for(c=0;c<5;c++)L.push([0,1,2,3,4].map(function(x){return x*5+c}));L.push([0,6,12,18,24]);L.push([4,8,12,16,20]);return L})();
var SHAPES={
  corners:[0,4,20,24],
  x:[0,6,12,18,24,4,8,16,20],
  plus:[10,11,12,13,14,2,7,17,22],
  frame:[0,1,2,3,4,5,9,10,14,15,19,20,21,22,23,24],
  blackout:(function(){var a=[],i;for(i=0;i<25;i++)a.push(i);return a})()
};
var GOAL_N={line:1,two:2,three:3};
var GOAL_IDS=['line','two','three','corners','x','plus','frame','blackout'];
var DEFAULT_EVENT='2026 Penoyer Family Christmas Lights';
/* Shared limits. TEAM_MAX is the generator/card/report cap (header readability).
   EVENT_MAX and THEME_MAX match board.sql char_length checks. Postgres char_length
   counts Unicode code points, so we count and truncate by code points and never
   split a surrogate pair / grapheme cluster. */
var TEAM_MAX=40;
var EVENT_MAX=120;
var EVENT_INPUT_MAX=60; /* year+family field; plus " Christmas Lights" stays <= EVENT_MAX */
var THEME_MAX=20;
var CARD_ID_MAX=16;
var WK_LEN=32; /* random write token; not the &s= signature */
var PAYLOAD_MAX=2000;
var RATE_MAX=8;
var SYNC_RATE_MAX=16;
var RATE_WINDOW_MS=10000;
var LOCK_MIN_MS=1577836800000; /* 2020-01-01 UTC */
var LOCK_FUTURE_MS=3600000;
var POLL_MS=60000; /* leaderboard refresh: once a minute (plus first load, manual refresh, tab focus) */
var QUEUE_KEY='xlb:board:queue';
var DEMO_KEY='xlb:board:demo';
var WT_RE=/^[0-9a-f]{32}$/;
var WK_RE=WT_RE; /* alias: tests and older names */
var ID_RE=/^[A-Za-z0-9]{1,16}$/;
var DEVICE_RE=/^[A-Za-z0-9_-]{4,64}$/;
var SYNC_PAYLOAD_MAX=12000;
var CARD_POLL_MS=10000;
var DEVICE_ID_KEY='xlb:deviceId';
var _memDeviceId=null;

function boardStorage(){
 if(typeof window!=='undefined'&&window.XLBStorage)return window.XLBStorage.local;
 return localStorage;
}
function getDeviceId(){
  try{
    if(typeof localStorage!=='undefined'){
      var existing=boardStorage().getItem(DEVICE_ID_KEY);
      if(existing&&DEVICE_RE.test(existing))return existing;
      var created='dev_'+mintWriteToken().slice(0,16);
      boardStorage().setItem(DEVICE_ID_KEY,created);
      return created;
    }
  }catch(e){}
  if(!_memDeviceId)_memDeviceId='dev_'+mintWriteToken().slice(0,16);
  return _memDeviceId;
}
function setDeviceId(id){
  _memDeviceId=id||null;
  try{
    if(typeof localStorage!=='undefined'){
      if(id)boardStorage().setItem(DEVICE_ID_KEY,String(id));
      else boardStorage().removeItem(DEVICE_ID_KEY);
    }
  }catch(e){}
}
function defaultCellMarks(free){
  var m=[],i;
  for(i=0;i<25;i++)m.push(false);
  if(free!==false)m[12]=true;
  return m;
}
function defaultCellTs(ts){
  var t=[],i,v=+ts>0?Math.floor(+ts):0;
  for(i=0;i<25;i++)t.push(v);
  return t;
}
function winningCells(goal,marks){
  marks=marks||[];
  var n=GOAL_N[goal],i,j,wins,u,out;
  if(n){
    wins=[];
    for(i=0;i<LINES.length;i++){
      var ok=true;
      for(j=0;j<LINES[i].length;j++)if(!marks[LINES[i][j]]){ok=false;break}
      if(ok)wins.push(LINES[i]);
    }
    if(wins.length<n)return [];
    u={};out=[];
    for(i=0;i<wins.length;i++)for(j=0;j<wins[i].length;j++)if(!u[wins[i][j]]){u[wins[i][j]]=1;out.push(wins[i][j])}
    return out;
  }
  if(SHAPES[goal]){
    for(i=0;i<SHAPES[goal].length;i++)if(!marks[SHAPES[goal][i]])return [];
    return SHAPES[goal].slice();
  }
  return winningCells('line',marks);
}

function codePointCount(s){return Array.from(String(s==null?'':s)).length}
function truncateTo(s,max){
  s=String(s==null?'':s);
  if(!(max>=0))return s;
  if(codePointCount(s)<=max)return s;
  try{
    if(typeof Intl!=='undefined'&&Intl.Segmenter){
      var out='',n=0,it=new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(s),part,add;
      for(part of it){
        add=Array.from(part.segment).length;
        if(n+add>max)break;
        out+=part.segment;n+=add;
      }
      return out;
    }
  }catch(e){}
  return Array.from(s).slice(0,max).join('');
}
function clipTeam(s){return truncateTo(String(s||'').trim(),TEAM_MAX)}
function clipEvent(s){return truncateTo(eventName(s),EVENT_MAX)}
function clipTheme(s){return truncateTo(String(s||''),THEME_MAX)}
function clampInt(n,lo,hi){n=n|0;if(n<lo)return lo;if(n>hi)return hi;return n}
function sanitizePayload(p){
  p=p&&typeof p==='object'?Object.assign({},p):{};
  p.id=String(p.id||'').slice(0,CARD_ID_MAX);
  p.team=clipTeam(p.team);
  p.event=clipEvent(p.event);
  p.goal=GOAL_IDS.indexOf(p.goal)>=0?p.goal:'line';
  p.needed=clampInt(p.needed,0,25);
  p.marked=clampInt(p.marked,0,25);
  p.locked=!!p.locked;
  p.lockMs=(p.locked&&+p.lockMs>0)?secMs(+p.lockMs):null;
  p.updatedMs=secMs(+p.updatedMs||Date.now());
  p.theme=clipTheme(p.theme);
  p.test=!!p.test;
  return p;
}
function secMs(n){n=+n;if(!isFinite(n))return null;return Math.floor(n/1000)*1000}
function isAuthError(status){return status===401||status===403}
function isRateLimited(status,error){return status===429||(status===400&&/rate limited/i.test(String(error||'')))}
function isFatalClientError(status,error){
  if(isAuthError(status)||isRateLimited(status,error)||status===408)return false;
  return status>=400&&status<500;
}
function pad2(n){return (n<10?'0':'')+n}
function zoneLabel(d){
  try{
    var parts=new Intl.DateTimeFormat(undefined,{timeZoneName:'short'}).formatToParts(d instanceof Date?d:new Date(d));
    var z=parts.filter(function(x){return x.type==='timeZoneName'}).map(function(x){return x.value})[0];
    return z||'';
  }catch(e){return ''}
}
function fmtClock(ms,withZone){
  if(!ms)return '';
  var d=new Date(+ms);
  if(isNaN(+d))return '';
  try{
    var opts={hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'};
    if(withZone)opts.timeZoneName='short';
    return new Intl.DateTimeFormat(undefined,opts).format(d);
  }catch(e){
    var t=pad2(d.getHours())+':'+pad2(d.getMinutes())+':'+pad2(d.getSeconds());
    if(withZone){var z=zoneLabel(d);if(z)t+=' '+z}
    return t;
  }
}
function fmtLocal(d){
  d=d instanceof Date?d:new Date(d);
  if(isNaN(+d))return '';
  try{return new Intl.DateTimeFormat(undefined,{weekday:'short',year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',timeZoneName:'short'}).format(d)}
  catch(e){return d.getFullYear()+'-'+pad2(d.getMonth()+1)+'-'+pad2(d.getDate())+' '+fmtClock(+d,true)}
}
function fmtUtc(d){
  d=d instanceof Date?d:new Date(d);
  if(isNaN(+d))return '';
  return d.getUTCFullYear()+'-'+pad2(d.getUTCMonth()+1)+'-'+pad2(d.getUTCDate())+' '+pad2(d.getUTCHours())+':'+pad2(d.getUTCMinutes())+':'+pad2(d.getUTCSeconds())+' UTC';
}
function mintWriteToken(){
  var a=new Uint8Array(16),i,s='';
  try{if(typeof crypto!=='undefined'&&crypto.getRandomValues)crypto.getRandomValues(a);else throw 0}
  catch(e){for(i=0;i<16;i++)a[i]=Math.floor(Math.random()*256)}
  for(i=0;i<16;i++)s+=(a[i]<16?'0':'')+a[i].toString(16);
  return s;
}


function eventName(event){var s=String(event||'').trim();return s||DEFAULT_EVENT}
function eventKey(event){var s=eventName(event),n=0,i;for(i=0;i<s.length;i++)n=(n*33+s.charCodeAt(i))>>>0;return ('00000000'+n.toString(16)).slice(-8)}

function combos(arr,k){var out=[];(function rec(start,cur){var i;if(cur.length===k){out.push(cur.slice());return}for(i=start;i<arr.length;i++){cur.push(arr[i]);rec(i+1,cur);cur.pop()}})(0,[]);return out}
function unmarked(marks,idx){var n=0,i;for(i=0;i<idx.length;i++)if(!marks[idx[i]])n++;return n}
function unionNeed(marks,lines){var u={},i,j,n=0;for(i=0;i<lines.length;i++)for(j=0;j<lines[i].length;j++)u[lines[i][j]]=1;Object.keys(u).forEach(function(k){if(!marks[+k])n++});return n}

/* Min unmarked squares still needed to satisfy the goal (min over every
   way to complete it). Returns 0 when the goal is already met. */
function squaresNeeded(goal,marks){
  marks=marks||[];
  var i,best,sets,n=GOAL_N[goal];
  if(n){
    sets=combos(LINES,n);best=Infinity;
    for(i=0;i<sets.length;i++)best=Math.min(best,unionNeed(marks,sets[i]));
    return best===Infinity?25:best;
  }
  if(SHAPES[goal])return unmarked(marks,SHAPES[goal]);
  return squaresNeeded('line',marks);
}

function markedCount(marks){var n=0,i;for(i=0;i<(marks||[]).length;i++)if(marks[i])n++;return n}

/* Sort: locked teams first (earliest lock-in time wins); then fewest
   squares still needed; then most squares marked; then most recent
   progress; then team name. */
function rankTeams(rows){
  return (rows||[]).slice().sort(function(a,b){
    var al=a.locked?1:0,bl=b.locked?1:0;
    if(al!==bl)return bl-al;
    if(al&&bl){
      var at=+(a.lockMs||0),bt=+(b.lockMs||0);
      var aOk=at>0,bOk=bt>0;
      if(aOk!==bOk)return aOk? -1:1; /* timed locks beat a missing/zero time */
      if(aOk&&at!==bt)return at-bt;
      return String(a.team||'').localeCompare(String(b.team||''));
    }
    var an=+a.needed,bn=+b.needed;
    if(an!==bn)return an-bn;
    var am=+(a.marked||0),bm=+(b.marked||0);
    if(am!==bm)return bm-am;
    var au=+(a.updatedMs||0),bu=+(b.updatedMs||0);
    if(au!==bu)return bu-au;
    return String(a.team||'').localeCompare(String(b.team||''));
  }).map(function(r,i){var o={};Object.keys(r).forEach(function(k){if(k!=='wk'&&k!=='writeKey')o[k]=r[k]});o.rank=i+1;return o});
}

function publicRow(row){
  if(!row)return null;
  var free=row.free!==false;
  var rawMarks=row.cellMarks||row.cell_marks;
  var cellMarks=(Array.isArray(rawMarks)&&rawMarks.length===25)?rawMarks.map(Boolean):defaultCellMarks(free);
  var locked=!!row.locked;
  var rawItems=row.items;
  var items=(locked&&Array.isArray(rawItems)&&(rawItems.length===24||rawItems.length===25))?rawItems.slice():null;
  return {
    id:row.id||row.card_id,
    team:String(row.team||''),
    event:String(row.event||''),
    eventKey:row.eventKey||row.event_key||eventKey(row.event),
    goal:String(row.goal||'line'),
    needed:+row.needed,
    marked:+row.marked,
    locked:locked,
    lockMs:row.lockMs==null&&row.lock_ms==null?null:+(row.lockMs||row.lock_ms),
    updatedMs:+(row.updatedMs||row.updated_ms||0),
    theme:row.theme||'',
    test:!!row.test,
    receivedAt:row.receivedAt||row.received_at||null,
    free:free,
    cellMarks:cellMarks,
    items:items
  };
}

function lsGet(k,d){try{if(typeof localStorage==='undefined')return d;var v=boardStorage().getItem(k);return v?JSON.parse(v):d}catch(e){return d}}
function lsSet(k,v){try{if(typeof localStorage==='undefined')return;boardStorage().setItem(k,JSON.stringify(v))}catch(e){}}

/* ---- in-memory / demo store with the same write rules as board.sql ---- */
function rowKey(eventKey,id,test){return String(eventKey)+'\0'+String(id)+'\0'+(test?'1':'0')}
function findRow(rows,eventKey,id,test){
  var k=rowKey(eventKey,id,test),i;
  for(i=0;i<rows.length;i++)if(rowKey(rows[i].eventKey,rows[i].id,rows[i].test)===k)return i;
  return -1;
}

function makeStore(seed){
  var rows=seed?seed.slice():[];
  return {
    _rows:rows,
    list:function(event,test){
      var ek=eventKey(event),want=!!test;
      return rankTeams(rows.filter(function(r){return r.eventKey===ek&&!!r.test===want}).map(publicRow));
    },
    eventCardCount:function(event){
      var ev=eventName(event),ek=eventKey(ev),seen={},n=0,i,r;
      for(i=0;i<rows.length;i++){
        r=rows[i];
        if(r.seed)continue;
        if(r.eventKey===ek&&r.event===ev&&!seen[r.id]){seen[r.id]=1;n++}
      }
      return n;
    },
    register:function(payload){return registerCards(rows,payload)},
    upsert:function(payload,wt){return applyReport(rows,payload,wt)},
    sync:function(payload,wt){return syncCard(rows,payload,wt)},
    readState:function(event,cardId,test,wt,deviceId){return readCardState(rows,event,cardId,test,wt,deviceId)},
    claimPrimary:function(event,cardId,test,deviceId,wt){return claimPrimary(rows,event,cardId,test,deviceId,wt)},
    reset:function(payload,orgKey,pw){return resetCard(rows,payload,orgKey,pw)},
    wipeEvent:function(event){
      var ev=eventName(event),ek=eventKey(ev),kept=[],i,n=0;
      for(i=0;i<rows.length;i++){
        if(rows[i].eventKey===ek&&rows[i].event===ev&&!rows[i].seed){n++;continue}
        kept.push(rows[i]);
      }
      rows.length=0;for(i=0;i<kept.length;i++)rows.push(kept[i]);
      var cs=controlsOf(rows);for(i=cs.length-1;i>=0;i--)if(cs[i].eventKey===ek&&cs[i].event===ev)cs.splice(i,1);
      return {ok:true,status:200,removed:n};
    },
    wipeAll:function(){
      var n=0,kept=[],i;
      for(i=0;i<rows.length;i++){if(rows[i].seed)kept.push(rows[i]);else n++}
      rows.length=0;for(i=0;i<kept.length;i++)rows.push(kept[i]);
      controlsOf(rows).length=0;
      return {ok:true,status:200,removed:n};
    },
    controls:function(){return controlsOf(rows)},
    controlStatus:function(event,test){return listControlStatus(rows,event,test)},
    triggerSkip:function(event,cardId,test,token,deviceId){return triggerSkipLocal(rows,event,cardId,test,token,deviceId)},
    triggerStart:function(event,cardId,test,token,deviceId){return triggerStartLocal(rows,event,cardId,test,token,deviceId)},
    cardContents:function(event,cardId,test,wt){return getCardContentsLocal(rows,event,cardId,test,wt)}
  };
}

/* Local mirror of the v4 event_controls rules (demo + mock). Controls live in
   rows._controls on the store's row array (or a side array passed in). */
var ctlSide=[];
function controlsOf(rows){if(rows&&rows._controls)return rows._controls;if(!rows._controls){try{Object.defineProperty(rows,'_controls',{value:[],writable:true,enumerable:false})}catch(e){return ctlSide}}return rows._controls}
function sha256HexLocal(t){
  /* compact SHA-256 for token hashing in the local store */
  var K=[0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
  var H=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  var bytes=[],s=unescape(encodeURIComponent(String(t))),i;
  for(i=0;i<s.length;i++)bytes.push(s.charCodeAt(i));
  var bitLen=bytes.length*8;bytes.push(0x80);while(bytes.length%64!==56)bytes.push(0);
  for(i=7;i>=0;i--)bytes.push(Math.floor(bitLen/Math.pow(2,i*8))&255);
  function rr(x,n){return (x>>>n)|(x<<(32-n))}
  for(var off=0;off<bytes.length;off+=64){
    var w=[],j;
    for(j=0;j<16;j++)w[j]=(bytes[off+j*4]<<24)|(bytes[off+j*4+1]<<16)|(bytes[off+j*4+2]<<8)|bytes[off+j*4+3];
    for(j=16;j<64;j++){var s0=rr(w[j-15],7)^rr(w[j-15],18)^(w[j-15]>>>3),s1=rr(w[j-2],17)^rr(w[j-2],19)^(w[j-2]>>>10);w[j]=(w[j-16]+s0+w[j-7]+s1)|0}
    var a=H[0],bb=H[1],c=H[2],d=H[3],e=H[4],f=H[5],g=H[6],h=H[7];
    for(j=0;j<64;j++){var S1=rr(e,6)^rr(e,11)^rr(e,25),ch=(e&f)^(~e&g),t1=(h+S1+ch+K[j]+w[j])|0,S0=rr(a,2)^rr(a,13)^rr(a,22),mj=(a&bb)^(a&c)^(bb&c),t2=(S0+mj)|0;h=g;g=f;f=e;e=(d+t1)|0;d=c;c=bb;bb=a;a=(t1+t2)|0}
    H[0]=(H[0]+a)|0;H[1]=(H[1]+bb)|0;H[2]=(H[2]+c)|0;H[3]=(H[3]+d)|0;H[4]=(H[4]+e)|0;H[5]=(H[5]+f)|0;H[6]=(H[6]+g)|0;H[7]=(H[7]+h)|0;
  }
  return H.map(function(x){return ('00000000'+(x>>>0).toString(16)).slice(-8)}).join('');
}
function registerControls(rows,payload,ev,ek,validateOnly){
  var cs=controlsOf(rows),i;
  var adminId=payload.adminCardId!=null?String(payload.adminCardId).trim():'';
  if(adminId){
    var tok=String(payload.adminToken||'').trim().toLowerCase(),tokT=String(payload.adminTokenTest||'').trim().toLowerCase();
    if(!ID_RE.test(adminId))return {ok:false,status:400,error:'bad admin card id'};
    if(!WT_RE.test(tok)||!WT_RE.test(tokT))return {ok:false,status:400,error:'bad admin token'};
    var found=(payload.cards||[]).some(function(c){return c&&String(c.id)===adminId});
    if(!found)return {ok:false,status:400,error:'admin card not in cards'};
  }
  if(validateOnly)return null;
  for(i=cs.length-1;i>=0;i--)if(cs[i].eventKey===ek)cs.splice(i,1);
  if(adminId){
    var tok2=String(payload.adminToken||'').trim().toLowerCase(),tokT2=String(payload.adminTokenTest||'').trim().toLowerCase();
    var gate=payload.startGate===true;
    cs.push({eventKey:ek,test:false,event:ev,adminCardId:adminId,adminTokenHash:sha256HexLocal(tok2),skipAt:null,seq:0,device:null,updatedAt:new Date().toISOString(),gate:gate,startedAt:null,startSeq:0});
    cs.push({eventKey:ek,test:true,event:ev,adminCardId:adminId,adminTokenHash:sha256HexLocal(tokT2),skipAt:null,seq:0,device:null,updatedAt:new Date().toISOString(),gate:gate,startedAt:null,startSeq:0});
  }
  return null;
}
function controlRequestId(c){return c.skipAt?(c.eventKey+':'+(c.test?'test':'live')+':'+String(c.seq)):null}
function startRequestId(c){return c.startedAt?(c.eventKey+':'+(c.test?'test':'live')+':start:'+String(c.startSeq||0)):null}
function controlStatusRow(c){return {event_key:c.eventKey,test:!!c.test,event:c.event,skip_to_finale:!!c.skipAt,request_id:controlRequestId(c),triggered_at:c.skipAt,skip_to_finale_at:c.skipAt,skip_to_finale_seq:c.seq,updated_at:c.updatedAt,
  start_gate_enabled:!!c.gate,game_started:!c.gate||!!c.startedAt,game_started_at:c.startedAt||null,start_seq:c.startSeq||0,start_request_id:startRequestId(c)}}
/* Starting gun helpers shared by the local store (demo + mock). */
function controlFor(rows,ek,test){var cs=controlsOf(rows),i;for(i=0;i<cs.length;i++)if(cs[i].eventKey===ek&&!!cs[i].test===!!test)return cs[i];return null}
function gameStartedLocal(rows,ek,test){var c=controlFor(rows,ek,test);return !c||!c.gate||!!c.startedAt}
function gameStartedFromStatus(row){
  /* No status row (no controls, no now-playing) means the event predates the gate or has no admin card: started. */
  if(!row)return true;
  if(typeof row.game_started==='boolean')return row.game_started;
  return !row.start_gate_enabled||!!row.game_started_at;
}
function triggerStartLocal(rows,event,cardId,test,token,deviceId){
  var ev=clipEvent(event),tok=String(token||'').trim().toLowerCase();
  var deny={ok:false,status:401,error:'not authorized'};
  if(!ev||!ID_RE.test(String(cardId||''))||!WT_RE.test(tok))return deny;
  var r=controlFor(rows,eventKey(ev),test);
  if(!r||r.adminCardId!==String(cardId)||r.adminTokenHash!==sha256HexLocal(tok))return deny;
  function out(already){return {ok:true,status:200,data:{started:true,already_started:already,game_started_at:r.startedAt||null,start_seq:r.startSeq||0,start_request_id:startRequestId(r)}}}
  if(!r.gate||r.startedAt)return out(true);
  r.startedAt=new Date().toISOString();r.startSeq=(r.startSeq||0)+1;r.startDevice=deviceId?String(deviceId).slice(0,80):null;r.updatedAt=r.startedAt;
  return out(false);
}
function getCardContentsLocal(rows,event,cardId,test,wt){
  var ev=clipEvent(event),ek=eventKey(ev),ri=findRow(rows,ek,String(cardId||''),!!test),row=ri>=0?rows[ri]:null;
  if(!WT_RE.test(String(wt||'').toLowerCase()))return {ok:false,status:401,error:'bad write token'};
  if(!row||!row.registered)return {ok:false,status:401,error:'not registered'};
  if(row.wt!==String(wt).toLowerCase())return {ok:false,status:401,error:'not your card'};
  if(!gameStartedLocal(rows,ek,test))return {ok:true,status:200,data:{started:false}};
  var items=Array.isArray(row.cardContents)?row.cardContents:(Array.isArray(row.items)?row.items:null);
  return {ok:true,status:200,data:{started:true,card_id:row.id,free:row.free!==false,items:items?items.slice():null}};
}
function notStarted(){return {ok:false,status:400,error:'game_not_started',code:'P0001'}}
function listControlStatus(rows,event,test){
  var cs=controlsOf(rows);
  return cs.filter(function(c){return (event==null||c.eventKey===eventKey(event))&&(test==null||!!c.test===!!test)}).map(function(c){
    var out=controlStatusRow(c);
    out.bingo_count=finaleBingoCount(rows,c);
    out.skip_finale_ack=c.skipAt&&c.skipAck||null;
    return out;
  });
}
function finaleBingoCount(rows,c){
 var seen={},n=0;
 for(var i=0;i<rows.length;i++){
  var r=rows[i];
  if(r.locked&&r.eventKey===c.eventKey&&r.event===c.event&&!!r.test===!!c.test&&!seen['c'+r.id]){seen['c'+r.id]=1;n++}
 }
 return n;
}
function triggerSkipLocal(rows,event,cardId,test,token,deviceId){
  var ev=clipEvent(event),tok=String(token||'').trim().toLowerCase(),cs=controlsOf(rows),i,r=null;
  var deny={ok:false,status:401,error:'not authorized'};
  if(!ev||!ID_RE.test(String(cardId||''))||!WT_RE.test(tok))return deny;
  for(i=0;i<cs.length;i++)if(cs[i].eventKey===eventKey(ev)&&!!cs[i].test===!!test)r=cs[i];
  if(!r||r.adminCardId!==String(cardId)||r.adminTokenHash!==sha256HexLocal(tok))return deny;
  if(r.skipAt)return {ok:true,status:200,data:{triggered:true,already_triggered:true,skip_to_finale_at:r.skipAt,skip_to_finale_seq:r.seq,request_id:controlRequestId(r)}};
  if(r.gate&&!r.startedAt)return {ok:false,status:400,error:'game_not_started: Skip to Finale unlocks after the 3rd bingo (awards).',code:'P0001'};
  if(finaleBingoCount(rows,r)<3)return {ok:false,status:400,error:'finale_requires_3_bingos: Skip to Finale unlocks after the 3rd bingo (awards).',code:'P0001'};
  r.skipAt=new Date().toISOString();r.seq=(r.seq||0)+1;r.device=deviceId?String(deviceId).slice(0,80):null;r.updatedAt=r.skipAt;
  return {ok:true,status:200,data:{triggered:true,already_triggered:false,skip_to_finale_at:r.skipAt,skip_to_finale_seq:r.seq,request_id:controlRequestId(r)}};
}
function registerCards(rows,payload){
  payload=payload&&typeof payload==='object'?payload:{};
  var ev=clipEvent(payload.event),ek=eventKey(ev),cards=payload.cards||[],org=payload.orgKeyHash||null,i,c,marks,needed,marked,wt,wtt,now=Date.now();
  if(!ev)return {ok:false,status:400,error:'bad event'};
  var ctl=registerControls(rows,payload,ev,ek,true);if(ctl)return ctl;
  /* wipe previous registered (non-seed) cards for this event */
  for(i=rows.length-1;i>=0;i--)if(rows[i].eventKey===ek&&rows[i].event===ev&&!rows[i].seed)rows.splice(i,1);
  registerControls(rows,payload,ev,ek,false);
  for(i=0;i<cards.length;i++){
    c=cards[i]||{};
    wt=String(c.wt||'').toLowerCase();wtt=String(c.wtTest||'').toLowerCase();
    if(!ID_RE.test(String(c.id||'')))return {ok:false,status:400,error:'bad card id'};
    if(!WT_RE.test(wt)||!WT_RE.test(wtt)||wt===wtt)return {ok:false,status:400,error:'bad write token'};
    needed=clampInt(c.needed!=null?c.needed:25,0,25);
    marked=clampInt(c.marked!=null?c.marked:0,0,25);
    var free=c.free!==false;
    var items=(Array.isArray(c.items)&&(c.items.length===24||c.items.length===25))?c.items.map(String):null;
    function stub(test,token){
      return {
        id:String(c.id),team:clipTeam(c.team),event:ev,eventKey:ek,
        goal:GOAL_IDS.indexOf(c.goal)>=0?c.goal:'line',needed:needed,marked:marked,
        locked:false,lockMs:null,updatedMs:0,theme:clipTheme(c.theme||''),
        test:!!test,wt:token,orgKeyHash:org,registeredAt:now,receivedAt:null,
        writeWindowStart:null,writesInWindow:0,registered:true,
        free:free,items:items?items.slice():null,cardContents:items?items.slice():null,
        cellMarks:defaultCellMarks(free),cellTs:defaultCellTs(0),
        stateRev:0,primaryDeviceId:null,triviaDeviceId:null,triviaUntilMs:null
      };
    }
    rows.push(stub(false,wt));
    rows.push(stub(true,wtt));
  }
  return {ok:true,status:201,count:cards.length};
}

function applyReport(rows,payload,wt){
  payload=sanitizePayload(payload);
  var err=validatePayload(payload,wt);
  if(err)return {ok:false,status:400,error:err};
  var test=!!payload.test,id=String(payload.id),ek=eventKey(payload.event);
  var idx=findRow(rows,ek,id,test),existing=idx>=0?rows[idx]:null;
  if(!existing)return {ok:false,status:403,error:'not registered'};
  if(existing.wt!==wt)return {ok:false,status:403,error:'not your card'};
  if(!gameStartedLocal(rows,ek,test))return notStarted();
  var now=Date.now(),lockMs=payload.locked?secMs(payload.lockMs):null,updated=secMs(payload.updatedMs||now);
  if(payload.locked){
    if(!(lockMs>0))return {ok:false,status:400,error:'bad lock time'};
    if(lockMs<LOCK_MIN_MS||lockMs>now+LOCK_FUTURE_MS)return {ok:false,status:400,error:'bad lock time'};
    if(existing.registeredAt&&lockMs<existing.registeredAt-300000)return {ok:false,status:400,error:'bad lock time'};
  }
  if(existing.writeWindowStart!=null&&now-existing.writeWindowStart<RATE_WINDOW_MS){
    if((existing.writesInWindow||0)>=RATE_MAX)return {ok:false,status:429,error:'rate limited'};
  }
  var inWin=existing.writeWindowStart!=null&&now-existing.writeWindowStart<RATE_WINDOW_MS;
  /* Locked rows are frozen (same rule as board.sql): an identical re-send is a
     no-op success; any change gets 409, which the queue drops (no retry loop). */
  if(existing.locked){
    if(!payload.locked)return {ok:false,status:409,error:'card is locked: already locked'};
    if(existing.lockMs!==lockMs)return {ok:false,status:409,error:'card is locked: lock time is fixed'};
    if(existing.team!==payload.team||existing.goal!==payload.goal||+existing.needed!==+payload.needed||+existing.marked!==+payload.marked)
      return {ok:false,status:409,error:'card is locked: score and team are frozen'};
    existing.receivedAt=now;
    existing.writeWindowStart=inWin?existing.writeWindowStart:now;
    existing.writesInWindow=inWin?(existing.writesInWindow||0)+1:1;
    return {ok:true,status:200,row:publicRow(existing),unchanged:true};
  }
  if(!(updated>=coalesceNum(existing.updatedMs,0)))return {ok:false,status:400,error:'updated_ms not monotonic'};
  var row={
    id:id,team:payload.team,event:payload.event,eventKey:ek,goal:payload.goal,
    needed:+payload.needed,marked:+payload.marked,
    locked:!!payload.locked,
    lockMs:lockMs,
    updatedMs:updated,theme:payload.theme,test:test,wt:existing.wt,
    orgKeyHash:existing.orgKeyHash,registeredAt:existing.registeredAt,
    receivedAt:now,registered:true,seed:existing.seed,
    free:existing.free!==false,
    items:existing.items?existing.items.slice():null,
    cellMarks:Array.isArray(existing.cellMarks)&&existing.cellMarks.length===25?existing.cellMarks.slice():defaultCellMarks(existing.free!==false),
    cellTs:Array.isArray(existing.cellTs)&&existing.cellTs.length===25?existing.cellTs.slice():defaultCellTs(0),
    stateRev:(existing.stateRev||0)+1,
    primaryDeviceId:existing.primaryDeviceId||null,
    triviaDeviceId:existing.triviaDeviceId||null,
    triviaUntilMs:existing.triviaUntilMs||null,
    writeWindowStart:inWin?existing.writeWindowStart:now,
    writesInWindow:inWin?(existing.writesInWindow||0)+1:1
  };
  rows[idx]=row;
  return {ok:true,status:200,row:publicRow(row)};
}
function coalesceNum(n,d){n=+n;return isFinite(n)?n:d}

function resetCard(rows,payload,orgKey,pw){
  payload=payload||{};
  var ev=clipEvent(payload.event),ek=eventKey(ev),id=String(payload.id||''),test=!!payload.test;
  var idx=findRow(rows,ek,id,test),row;
  if(idx<0)return {ok:false,status:403,error:'not registered'};
  row=rows[idx];
  var admin=!!pw; /* demo/mock: a non-empty pw is treated as already-verified by the caller */
  if(!admin){
    if(!row.orgKeyHash||!orgKey||row.orgKeyHash!==orgKey)return {ok:false,status:403,error:'bad organizer code'};
  }
  if(!gameStartedLocal(rows,ek,test))return notStarted();
  var now=Date.now();
  var free=row.free!==false;
  row.locked=false;row.lockMs=null;row.receivedAt=now;
  row.cellMarks=defaultCellMarks(free);
  row.cellTs=defaultCellTs(now);
  row.marked=markedCount(row.cellMarks);
  row.needed=squaresNeeded(row.goal,row.cellMarks);
  row.triviaDeviceId=null;row.triviaUntilMs=null;
  row.stateRev=(row.stateRev||0)+1;
  rows[idx]=row;
  return {ok:true,status:200,row:publicRow(row)};
}

function cardStateJson(row,nowMs){
  var now=nowMs||Date.now();
  var free=row.free!==false;
  var cm=(Array.isArray(row.cellMarks)&&row.cellMarks.length===25)?row.cellMarks.map(Boolean):defaultCellMarks(free);
  var ct=(Array.isArray(row.cellTs)&&row.cellTs.length===25)?row.cellTs.map(function(x){return +x||0}):defaultCellTs(0);
  var activeTrivia=row.triviaUntilMs!=null&&+row.triviaUntilMs>now;
  return {
    card_id:row.id,
    event:row.event,
    test:!!row.test,
    state_rev:row.stateRev||0,
    cell_marks:cm,
    cell_ts:ct,
    items:Array.isArray(row.items)?row.items.slice():null,
    free:free,
    marked:+row.marked,
    needed:+row.needed,
    locked:!!row.locked,
    lock_ms:row.lockMs!=null?+row.lockMs:null,
    primary_device_id:row.primaryDeviceId||null,
    trivia_device_id:activeTrivia?(row.triviaDeviceId||null):null,
    trivia_until_ms:activeTrivia?+row.triviaUntilMs:null,
    server_now_ms:now
  };
}

function syncCard(rows,payload,wt){
  if(!WT_RE.test(String(wt||'')))return {ok:false,status:403,error:'bad write token'};
  if(!payload||typeof payload!=='object')return {ok:false,status:400,error:'bad payload'};
  if(JSON.stringify(payload).length>SYNC_PAYLOAD_MAX)return {ok:false,status:400,error:'bad payload'};
  var id=String(payload.id||'');
  var ev=clipEvent(payload.event);
  var test=!!payload.test;
  var team=payload.team!=null?clipTeam(payload.team):null;
  var goal=payload.goal!=null?String(payload.goal):null;
  var theme=payload.theme!=null?clipTheme(payload.theme):'';
  var deviceId=payload.deviceId?String(payload.deviceId).trim():null;
  if(!ID_RE.test(id))return {ok:false,status:400,error:'bad card id'};
  if(!ev)return {ok:false,status:400,error:'bad event'};
  if(team!==null&&!team)return {ok:false,status:400,error:'bad team'};
  if(goal!==null&&GOAL_IDS.indexOf(goal)<0)return {ok:false,status:400,error:'bad goal'};
  if(deviceId!==null&&!DEVICE_RE.test(deviceId))return {ok:false,status:400,error:'bad device id'};

  var ek=eventKey(ev);
  var idx=findRow(rows,ek,id,test),existing=idx>=0?rows[idx]:null;
  if(!existing)return {ok:false,status:403,error:'not registered'};
  if(existing.wt!==wt)return {ok:false,status:403,error:'not your card'};
  if(!gameStartedLocal(rows,ek,test))return notStarted();

  var now=Date.now();
  var inWin=existing.writeWindowStart!=null&&now-existing.writeWindowStart<RATE_WINDOW_MS;
  if(inWin&&(existing.writesInWindow||0)>=SYNC_RATE_MAX)return {ok:false,status:429,error:'rate limited'};

  if(existing.locked){
    existing.receivedAt=now;
    existing.writeWindowStart=inWin?existing.writeWindowStart:now;
    existing.writesInWindow=inWin?(existing.writesInWindow||0)+1:1;
    return {ok:true,status:200,data:cardStateJson(existing,now),row:publicRow(existing),frozen:true};
  }

  var primary=existing.primaryDeviceId||null;
  if(!primary&&deviceId)primary=deviceId;

  var locked=!!payload.locked;
  if(locked&&(!deviceId||deviceId!==primary))return {ok:false,status:403,error:'not primary device'};
  if(payload.triviaActive===true&&(!deviceId||deviceId!==primary))return {ok:false,status:403,error:'not primary device'};

  var items=Array.isArray(existing.items)?existing.items.slice():null;
  if(Array.isArray(payload.items)&&(payload.items.length===24||payload.items.length===25)){
    var incItems=payload.items.map(String);
    if(!items){
      items=incItems;
    }else if(incItems.join('\0')!==items.join('\0')){
      if(!deviceId||deviceId!==primary)return {ok:false,status:403,error:'not primary device'};
      items=incItems;
    }
  }

  var lockMs=locked?secMs(payload.lockMs):null;
  if(locked){
    if(!(lockMs>0))return {ok:false,status:400,error:'bad lock time'};
    if(lockMs<LOCK_MIN_MS||lockMs>now+LOCK_FUTURE_MS)return {ok:false,status:400,error:'bad lock time'};
    if(existing.registeredAt&&lockMs<existing.registeredAt-300000)return {ok:false,status:400,error:'bad lock time'};
  }

  var free=existing.free!==false;
  var curMarks=(Array.isArray(existing.cellMarks)&&existing.cellMarks.length===25)?existing.cellMarks.map(Boolean):defaultCellMarks(free);
  var curTs=(Array.isArray(existing.cellTs)&&existing.cellTs.length===25)?existing.cellTs.map(function(x){return +x||0}):defaultCellTs(0);
  var incMarks=(Array.isArray(payload.cellMarks)&&payload.cellMarks.length===25)?payload.cellMarks:null;
  var incTs=(Array.isArray(payload.cellTs)&&payload.cellTs.length===25)?payload.cellTs:null;
  var mergedMarks=[],mergedTs=[],i;
  for(i=0;i<25;i++){
    var cm=!!curMarks[i],ct=+curTs[i]||0;
    if(incMarks&&incTs){
      var im=!!incMarks[i],it=Math.max(0,+incTs[i]||0);
      if(free&&i===12){
        cm=true;ct=Math.max(ct,it);
      }else if(it>ct||(it===ct&&im&&!cm)){
        cm=im;ct=it;
      }
    }else if(free&&i===12){
      cm=true;
    }
    mergedMarks.push(cm);
    mergedTs.push(ct);
  }

  var useGoal=existing.goal;
  var marked=markedCount(mergedMarks);
  var needed=squaresNeeded(useGoal,mergedMarks);

  var triviaDev=existing.triviaDeviceId||null;
  var triviaUntil=existing.triviaUntilMs!=null?+existing.triviaUntilMs:null;
  if(triviaUntil!=null&&triviaUntil<=now){triviaDev=null;triviaUntil=null}
  if(locked){
    triviaDev=null;triviaUntil=null;
  }else if(payload.triviaActive!==undefined&&deviceId===primary){
    if(payload.triviaActive){
      triviaDev=deviceId;
      var reqUntil=+payload.triviaUntilMs;
      triviaUntil=(reqUntil>0)?Math.min(now+20000,Math.max(now,reqUntil)):(now+16000);
    }else{
      triviaDev=null;triviaUntil=null;
    }
  }

  var updated=secMs(+payload.updatedMs||now)||secMs(now);
  var row={
    id:existing.id,
    team:team||existing.team,
    event:existing.event,
    eventKey:ek,
    goal:useGoal,
    needed:needed,
    marked:marked,
    locked:locked,
    lockMs:lockMs,
    updatedMs:Math.max(coalesceNum(existing.updatedMs,0),updated),
    theme:theme||existing.theme,
    test:test,
    wt:existing.wt,
    orgKeyHash:existing.orgKeyHash,
    registeredAt:existing.registeredAt,
    receivedAt:now,
    registered:true,
    seed:existing.seed,
    free:free,
    items:items,
    cellMarks:mergedMarks,
    cellTs:mergedTs,
    stateRev:(existing.stateRev||0)+1,
    primaryDeviceId:primary,
    triviaDeviceId:triviaDev,
    triviaUntilMs:triviaUntil,
    writeWindowStart:inWin?existing.writeWindowStart:now,
    writesInWindow:inWin?(existing.writesInWindow||0)+1:1
  };
  rows[idx]=row;
  return {ok:true,status:200,data:cardStateJson(row,now),row:publicRow(row)};
}

function readCardState(rows,event,cardId,test,wt,deviceId){
  if(!WT_RE.test(String(wt||'')))return {ok:false,status:403,error:'bad write token'};
  var id=String(cardId||'');
  var ev=clipEvent(event);
  if(!ID_RE.test(id))return {ok:false,status:400,error:'bad card id'};
  if(!ev)return {ok:false,status:400,error:'bad event'};
  var dev=deviceId?String(deviceId).trim():null;
  if(dev!==null&&!DEVICE_RE.test(dev))return {ok:false,status:400,error:'bad device id'};
  var ek=eventKey(ev);
  var idx=findRow(rows,ek,id,!!test),existing=idx>=0?rows[idx]:null;
  if(!existing)return {ok:false,status:403,error:'not registered'};
  if(existing.wt!==wt)return {ok:false,status:403,error:'not your card'};
  if(!existing.primaryDeviceId&&dev&&!existing.locked){
    existing.primaryDeviceId=dev;
    existing.stateRev=(existing.stateRev||0)+1;
  }
  return {ok:true,status:200,data:cardStateJson(existing,Date.now())};
}

function claimPrimary(rows,event,cardId,test,deviceId,wt){
  if(!WT_RE.test(String(wt||'')))return {ok:false,status:403,error:'bad write token'};
  var id=String(cardId||'');
  var ev=clipEvent(event);
  var dev=deviceId?String(deviceId).trim():'';
  if(!ID_RE.test(id))return {ok:false,status:400,error:'bad card id'};
  if(!ev)return {ok:false,status:400,error:'bad event'};
  if(!DEVICE_RE.test(dev))return {ok:false,status:400,error:'bad device id'};
  var ek=eventKey(ev);
  var idx=findRow(rows,ek,id,!!test),existing=idx>=0?rows[idx]:null;
  if(!existing)return {ok:false,status:403,error:'not registered'};
  if(existing.wt!==wt)return {ok:false,status:403,error:'not your card'};
  var now=Date.now();
  if(existing.locked)return {ok:false,status:409,error:'card is locked'};
  if(existing.triviaUntilMs!=null&&+existing.triviaUntilMs>now&&existing.triviaDeviceId&&existing.triviaDeviceId!==dev){
    return {ok:false,status:409,error:'trivia in progress'};
  }
  existing.primaryDeviceId=dev;
  if(existing.triviaUntilMs!=null&&+existing.triviaUntilMs<=now){existing.triviaDeviceId=null;existing.triviaUntilMs=null}
  existing.stateRev=(existing.stateRev||0)+1;
  existing.receivedAt=now;
  return {ok:true,status:200,data:cardStateJson(existing,now)};
}

function validatePayload(p,wt){
  if(!p||typeof p!=='object')return 'missing payload';
  if(!WT_RE.test(String(wt||'')))return 'bad write token';
  if(!ID_RE.test(String(p.id||'')))return 'bad card id';
  if(!p.team||codePointCount(String(p.team).trim())<1||codePointCount(String(p.team).trim())>TEAM_MAX)return 'bad team';
  if(!p.event||codePointCount(String(p.event).trim())<1||codePointCount(String(p.event).trim())>EVENT_MAX)return 'bad event';
  if(p.theme!=null&&codePointCount(String(p.theme))>THEME_MAX)return 'bad theme';
  if(GOAL_IDS.indexOf(p.goal)<0)return 'bad goal';
  if(!(p.needed>=0&&p.needed<=25)||p.needed!==(p.needed|0))return 'bad needed';
  if(!(p.marked>=0&&p.marked<=25)||p.marked!==(p.marked|0))return 'bad marked';
  if(typeof p.locked!=='boolean'&&p.locked!==0&&p.locked!==1)return 'bad locked';
  if(p.locked&&!(+p.lockMs>0))return 'bad lock time';
  if(p.items!=null||p.marks!=null||p.question!=null||p.q!=null||p.trivia!=null)return 'forbidden field';
  if(JSON.stringify(p).length>PAYLOAD_MAX)return 'too large';
  return null;
}

function demoSeed(event,test){
  var ev=eventName(event),now=Date.now(),rows=[],i;
  var teams=test?[
    {id:'TDEMO1',team:'🧪 Test Dasher',goal:'line',needed:1,marked:8,locked:false,theme:'sweater'},
    {id:'TDEMO2',team:'🧪 Test Dancer',goal:'corners',needed:0,marked:6,locked:true,lockMs:now-120000,theme:'candy'},
    {id:'TDEMO3',team:'🧪 Test Prancer',goal:'two',needed:4,marked:7,locked:false,theme:'rudolph'}
  ]:[
    {id:'DEMO1',team:'Demo Dasher',goal:'line',needed:0,marked:10,locked:true,lockMs:now-300000,theme:'sweater'},
    {id:'DEMO2',team:'Demo Dancer',goal:'line',needed:1,marked:8,locked:false,theme:'wonderland'},
    {id:'DEMO3',team:'Demo Prancer',goal:'corners',needed:1,marked:5,locked:false,theme:'vacation'},
    {id:'DEMO4',team:'Demo Vixen',goal:'two',needed:3,marked:9,locked:false,theme:'candy'},
    {id:'DEMO5',team:'Demo Comet',goal:'blackout',needed:11,marked:14,locked:false,theme:'meanone'},
    {id:'DEMO6',team:'Demo Cupid',goal:'plus',needed:0,marked:12,locked:true,lockMs:now-180000,theme:'rudolph'}
  ];
  for(i=0;i<teams.length;i++){
    var t=teams[i];
    rows.push({
      id:t.id,team:t.team,event:ev,eventKey:eventKey(ev),goal:t.goal,
      needed:t.needed,marked:t.marked,locked:!!t.locked,lockMs:t.lockMs||null,
      updatedMs:now-i*15000,theme:t.theme,test:!!test,wt:new Array(33).join('0'),seed:true,registeredAt:now-86400000,lockMs:t.lockMs?secMs(t.lockMs):null
    });
  }
  return rows;
}

function config(){return (root&&root.BOARD_CONFIG)||(typeof BOARD_CONFIG!=='undefined'?BOARD_CONFIG:{provider:'demo'})}

function demoBucket(event,test){
  var all=lsGet(DEMO_KEY,{});
  var k=eventKey(event)+':'+(test?'t':'l');
  if(!all[k]){all[k]=(eventName(event)===DEFAULT_EVENT)?demoSeed(event,test):[];lsSet(DEMO_KEY,all)}
  return {
    list:function(){return rankTeams((all[k]||[]).map(publicRow))},
    upsert:function(payload,wk){
      if(!all[k])all[k]=[];
      var r=applyReport(all[k],payload,wk);
      if(r.ok){lsSet(DEMO_KEY,all)}
      return r;
    }
  };
}

/* ---- adapters ---- */
function httpHeaders(anon){
  return {
    'Content-Type':'application/json',
    'apikey':anon||'local',
    'Authorization':'Bearer '+(anon||'local'),
    'Prefer':'return=minimal'
  };
}
function httpRpc(base,anon,name,body){
  return fetch(String(base).replace(/\/$/,'')+'/rest/v1/rpc/'+name,{
    method:'POST',headers:httpHeaders(anon),body:JSON.stringify(body)
  }).then(function(res){
    return res.text().then(function(t){
      if(res.ok){
        var data=null;
        if(t){try{data=JSON.parse(t)}catch(e){data=t}}
        return {ok:true,status:res.status,data:data};
      }
      return {ok:false,status:res.status,error:t||('http '+res.status)};
    });
  });
}
function httpReport(base,anon,payload,wt){
  return httpRpc(base,anon,'report_card',{payload:payload,wt:wt});
}
function httpList(base,anon,event,test){
  var u=String(base).replace(/\/$/,'')+'/rest/v1/board?event=eq.'+encodeURIComponent(eventName(event))+'&test=eq.'+(test?'true':'false')+'&select=card_id,event,event_key,team,goal,needed,marked,locked,lock_ms,updated_ms,theme,test,received_at,free,cell_marks,items';
  return fetch(u,{headers:{'apikey':anon||'local','Authorization':'Bearer '+(anon||'local')}}).then(function(res){
    if(!res.ok)return Promise.reject(new Error('list failed '+res.status));
    return res.json();
  }).then(function(rows){
    return rankTeams((rows||[]).map(function(r){
      return publicRow({
        id:r.card_id||r.id,team:r.team,event:r.event,eventKey:r.event_key||r.eventKey,
        goal:r.goal,needed:r.needed,marked:r.marked,locked:r.locked,
        lockMs:r.lock_ms,updatedMs:r.updated_ms,theme:r.theme,test:r.test,receivedAt:r.received_at,free:r.free,cellMarks:r.cell_marks,items:r.items
      });
    }));
  });
}

function activeProvider(){
  var c=config(),p=c.provider||'demo';
  if(c.mockUrl)return 'mock';
  if(p==='supabase'&&c.supabaseUrl&&c.supabaseAnonKey)return 'supabase';
  return 'demo';
}

function listBoard(event,test){
  var c=config(),p=activeProvider();
  if(p==='supabase')return httpList(c.supabaseUrl,c.supabaseAnonKey,event,test);
  if(p==='mock')return httpList(c.mockUrl,c.supabaseAnonKey||'local',event,test);
  return Promise.resolve(demoList(event,test));
}
function demoList(event,test){
  var all=lsGet(DEMO_KEY,{});
  var ev=eventName(event),ek=eventKey(ev),want=!!test,rows=[],i,r,seen={};
  if(!(all._all||[]).length&&eventName(event)===DEFAULT_EVENT){
    /* first open of the default event in demo: show the sample roster */
    return rankTeams(demoSeed(event,test).map(publicRow));
  }
  for(i=0;i<(all._all||[]).length;i++){
    r=all._all[i];
    if(r.eventKey===ek&&!!r.test===want){rows.push(publicRow(r));seen[r.id]=1}
  }
  if(!rows.length&&eventName(event)===DEFAULT_EVENT){
    return rankTeams(demoSeed(event,test).map(publicRow));
  }
  return rankTeams(rows);
}

function postReport(payload,wt){
  var c=config(),p=activeProvider();
  if(p==='supabase')return httpReport(c.supabaseUrl,c.supabaseAnonKey,payload,wt);
  if(p==='mock')return httpReport(c.mockUrl,c.supabaseAnonKey||'local',payload,wt);
  try{
    return Promise.resolve(demoStore().upsert(payload,wt));
  }catch(e){return Promise.resolve({ok:false,status:0,error:String(e&&e.message||e)})}
}

function demoControls(all){var rows=all._all||[];try{Object.defineProperty(rows,'_controls',{value:all._controls||[],writable:true,enumerable:false,configurable:true})}catch(e){}return rows}
function demoStore(){
  var all=lsGet(DEMO_KEY,{});
  if(!all._all)all._all=[];
  if(!all._controls)all._controls=[];
  return {
    upsert:function(payload,wt){
      var r=applyReport(all._all,payload,wt);
      if(r.ok)lsSet(DEMO_KEY,all);
      return r;
    },
    sync:function(payload,wt){
      var r=syncCard(all._all,payload,wt);
      if(r.ok)lsSet(DEMO_KEY,all);
      return r;
    },
    readState:function(event,cardId,test,wt,deviceId){
      var r=readCardState(all._all,event,cardId,test,wt,deviceId);
      if(r.ok)lsSet(DEMO_KEY,all);
      return r;
    },
    claimPrimary:function(event,cardId,test,deviceId,wt){
      var r=claimPrimary(all._all,event,cardId,test,deviceId,wt);
      if(r.ok)lsSet(DEMO_KEY,all);
      return r;
    },
    register:function(payload){
      var rows=demoControls(all);
      var r=registerCards(rows,payload);
      all._all=rows;all._controls=rows._controls||[];
      if(r.ok)lsSet(DEMO_KEY,all);
      return r;
    },
    eventCardCount:function(event){
      var ev=eventName(event),ek=eventKey(ev),seen={},n=0,i,row;
      for(i=0;i<(all._all||[]).length;i++){
        row=all._all[i];
        if(row.seed)continue;
        if(row.eventKey===ek&&row.event===ev&&!seen[row.id]){seen[row.id]=1;n++}
      }
      return n;
    },
    reset:function(payload,orgKey,pw){
      var r=resetCard(all._all,payload,orgKey,pw);
      if(r.ok)lsSet(DEMO_KEY,all);
      return r;
    },
    wipeEvent:function(event){
      var ev=eventName(event),ek=eventKey(ev),kept=[],i,n=0;
      for(i=0;i<(all._all||[]).length;i++){
        if(all._all[i].eventKey===ek&&all._all[i].event===ev&&!all._all[i].seed){n++;continue}
        kept.push(all._all[i]);
      }
      all._all=kept;
      all._controls=(all._controls||[]).filter(function(c){return !(c.eventKey===ek&&c.event===ev)});
      lsSet(DEMO_KEY,all);
      return {ok:true,status:200,removed:n};
    },
    wipeAll:function(){
      var kept=[],n=0,i;
      for(i=0;i<(all._all||[]).length;i++){if(all._all[i].seed)kept.push(all._all[i]);else n++}
      all._all=kept;all._controls=[];lsSet(DEMO_KEY,all);
      return {ok:true,status:200,removed:n};
    },
    controlStatus:function(event,test){var rows=demoControls(all);return listControlStatus(rows,event,test)},
    triggerSkip:function(event,cardId,test,token,deviceId){var rows=demoControls(all);var r=triggerSkipLocal(rows,event,cardId,test,token,deviceId);all._controls=rows._controls;lsSet(DEMO_KEY,all);return r},
    triggerStart:function(event,cardId,test,token,deviceId){var rows=demoControls(all);var r=triggerStartLocal(rows,event,cardId,test,token,deviceId);all._controls=rows._controls;lsSet(DEMO_KEY,all);return r},
    cardContents:function(event,cardId,test,wt){return getCardContentsLocal(all._all,event,cardId,test,wt)}
  };
}

function verifyAdmin(pw){
  var c=config(),p=activeProvider();
  if(p==='supabase')return httpRpc(c.supabaseUrl,c.supabaseAnonKey,'verify_admin',{p_pw:pw});
  if(p==='mock')return httpRpc(c.mockUrl,c.supabaseAnonKey||'local','verify_admin',{p_pw:pw});
  /* demo: UI may unlock with any non-empty password; the live DB still enforces it */
  return Promise.resolve({ok:!!String(pw||'').length,status:!!String(pw||'').length?200:401,error:pw?'':'bad password'});
}
function eventCardCount(event,pw){
  var c=config(),p=activeProvider();
  if(p==='supabase')return httpRpc(c.supabaseUrl,c.supabaseAnonKey,'event_card_count',{p_event:eventName(event),p_pw:pw});
  if(p==='mock')return httpRpc(c.mockUrl,c.supabaseAnonKey||'local','event_card_count',{p_event:eventName(event),p_pw:pw});
  return Promise.resolve({ok:true,status:200,data:demoStore().eventCardCount(event)});
}
function postRegister(payload,pw){
  var c=config(),p=activeProvider();
  if(p==='supabase')return httpRpc(c.supabaseUrl,c.supabaseAnonKey,'register_cards',{p_payload:payload,p_pw:pw});
  if(p==='mock')return httpRpc(c.mockUrl,c.supabaseAnonKey||'local','register_cards',{p_payload:payload,p_pw:pw});
  return Promise.resolve(demoStore().register(payload));
}
function postWipeEvent(event,pw){
  var c=config(),p=activeProvider();
  if(p==='supabase')return httpRpc(c.supabaseUrl,c.supabaseAnonKey,'wipe_event',{p_event:eventName(event),p_pw:pw});
  if(p==='mock')return httpRpc(c.mockUrl,c.supabaseAnonKey||'local','wipe_event',{p_event:eventName(event),p_pw:pw});
  return Promise.resolve(demoStore().wipeEvent(event));
}
function postWipeAll(pw){
  var c=config(),p=activeProvider();
  if(p==='supabase')return httpRpc(c.supabaseUrl,c.supabaseAnonKey,'wipe_all',{p_pw:pw});
  if(p==='mock')return httpRpc(c.mockUrl,c.supabaseAnonKey||'local','wipe_all',{p_pw:pw});
  return Promise.resolve(demoStore().wipeAll());
}
function postSyncCard(payload,wt){
  var c=config(),p=activeProvider();
  if(p==='supabase')return httpRpc(c.supabaseUrl,c.supabaseAnonKey,'sync_card',{payload:payload,wt:wt});
  if(p==='mock')return httpRpc(c.mockUrl,c.supabaseAnonKey||'local','sync_card',{payload:payload,wt:wt});
  try{return Promise.resolve(demoStore().sync(payload,wt))}
  catch(e){return Promise.resolve({ok:false,status:0,error:String(e&&e.message||e)})}
}
function fetchCardState(event,cardId,test,wt,deviceId){
  var c=config(),p=activeProvider();
  var body={p_event:eventName(event),p_card_id:String(cardId||''),p_test:!!test,wt:wt,p_device_id:deviceId||null};
  if(p==='supabase')return httpRpc(c.supabaseUrl,c.supabaseAnonKey,'read_card_state',body);
  if(p==='mock')return httpRpc(c.mockUrl,c.supabaseAnonKey||'local','read_card_state',body);
  try{return Promise.resolve(demoStore().readState(event,cardId,test,wt,deviceId))}
  catch(e){return Promise.resolve({ok:false,status:0,error:String(e&&e.message||e)})}
}
function postClaimPrimary(event,cardId,test,deviceId,wt){
  var c=config(),p=activeProvider();
  var body={p_event:eventName(event),p_card_id:String(cardId||''),p_test:!!test,p_device_id:String(deviceId||''),wt:wt};
  if(p==='supabase')return httpRpc(c.supabaseUrl,c.supabaseAnonKey,'claim_primary',body);
  if(p==='mock')return httpRpc(c.mockUrl,c.supabaseAnonKey||'local','claim_primary',body);
  try{return Promise.resolve(demoStore().claimPrimary(event,cardId,test,deviceId,wt))}
  catch(e){return Promise.resolve({ok:false,status:0,error:String(e&&e.message||e)})}
}
function postResetCard(payload,orgKey,pw){
  var c=config(),p=activeProvider();
  var body={p_payload:payload,p_org_key:orgKey||null,p_pw:pw||null};
  if(p==='supabase')return httpRpc(c.supabaseUrl,c.supabaseAnonKey,'reset_card',body);
  if(p==='mock')return httpRpc(c.mockUrl,c.supabaseAnonKey||'local','reset_card',body);
  return Promise.resolve(demoStore().reset(payload,orgKey,pw));
}

function postSkipToFinale(event,cardId,test,adminToken,deviceId){
  var c=config(),p=activeProvider();
  var body={p_event:eventName(event),p_card_id:String(cardId||''),p_test:!!test,p_admin_token:String(adminToken||'').toLowerCase(),p_device_id:deviceId||null};
  if(p==='supabase')return httpRpc(c.supabaseUrl,c.supabaseAnonKey,'trigger_skip_to_finale',body);
  if(p==='mock')return httpRpc(c.mockUrl,c.supabaseAnonKey||'local','trigger_skip_to_finale',body);
  try{return Promise.resolve(demoStore().triggerSkip(event,cardId,test,adminToken,deviceId))}
  catch(e){return Promise.resolve({ok:false,status:0,error:String(e&&e.message||e)})}
}

function postGameStart(event,cardId,test,adminToken,deviceId){
  var c=config(),p=activeProvider();
  var body={p_event:eventName(event),p_card_id:String(cardId||''),p_test:!!test,p_admin_token:String(adminToken||'').toLowerCase(),p_device_id:deviceId||null};
  if(p==='supabase')return httpRpc(c.supabaseUrl,c.supabaseAnonKey,'trigger_game_start',body);
  if(p==='mock')return httpRpc(c.mockUrl,c.supabaseAnonKey||'local','trigger_game_start',body);
  try{return Promise.resolve(demoStore().triggerStart(event,cardId,test,adminToken,deviceId))}
  catch(e){return Promise.resolve({ok:false,status:0,error:String(e&&e.message||e)})}
}
function fetchCardContents(event,cardId,test,wt){
  var c=config(),p=activeProvider();
  var body={p_event:eventName(event),p_card_id:String(cardId||''),p_test:!!test,wt:String(wt||'').toLowerCase()};
  if(p==='supabase')return httpRpc(c.supabaseUrl,c.supabaseAnonKey,'get_card_contents',body);
  if(p==='mock')return httpRpc(c.mockUrl,c.supabaseAnonKey||'local','get_card_contents',body);
  try{return Promise.resolve(demoStore().cardContents(event,cardId,test,wt))}
  catch(e){return Promise.resolve({ok:false,status:0,error:String(e&&e.message||e)})}
}

/* ---- Per-event radio listening keys (demo and mock stores keep hashes only) ---- */
var DEMO_STREAM_KEYS='xlb:board:demo:streamkeys';
function localStreamKeyId(event,test){return eventKey(eventName(event))+':'+(test?'test':'live')}
function localRegisterStreamKey(body,store){
 var all=store||lsGet(DEMO_STREAM_KEYS,{})||{},ev=eventName(body.p_event),test=!!body.p_test;
 var exp=body.p_expires_at?+new Date(body.p_expires_at):NaN;
 if(!isFinite(exp)||exp>Date.now()+14*86400000)return {ok:false,status:400,error:'bad expires_at'};
 if(!/^[0-9a-f]{64}$/.test(String(body.p_key_hash||'')))return {ok:false,status:400,error:'bad key hash'};
 function put(t,h){all[localStreamKeyId(ev,t)]={event:ev,eventKey:eventKey(ev),test:t,keyHash:h,expiresAt:new Date(exp).toISOString(),revokedAt:null}}
 put(test,body.p_key_hash);
 if(body.p_test_key_hash)put(true,body.p_test_key_hash);
 if(!store)lsSet(DEMO_STREAM_KEYS,all);
 return {ok:true,status:200,data:{ok:true,event_key:eventKey(ev),test:test,expires_at:new Date(exp).toISOString()}};
}
function postRegisterStreamKey(event,key,expiresAt,pw,opts){
 opts=opts||{};
 var c=config(),p=activeProvider();
 var body={p_event:eventName(event),p_test:!!opts.test,p_key_hash:sha256HexLocal(key),p_expires_at:expiresAt||null,p_pw:pw};
 if(opts.testKey)body.p_test_key_hash=sha256HexLocal(opts.testKey);
 if(p==='supabase')return httpRpc(c.supabaseUrl,c.supabaseAnonKey,'register_stream_key',body);
 if(p==='mock')return httpRpc(c.mockUrl,c.supabaseAnonKey||'local','register_stream_key',body);
 try{return Promise.resolve(localRegisterStreamKey(body))}catch(e){return Promise.resolve({ok:false,status:0,error:String(e&&e.message||e)})}
}
function localRotateStreamKey(body,store,rows){
 var all=store||lsGet(DEMO_STREAM_KEYS,{})||{},ev=eventName(body.p_event),test=!!body.p_test;
 if(!rows)rows=demoControls(lsGet(DEMO_KEY,{}));
 var cs=controlsOf(rows),tok=String(body.p_admin_token||'').toLowerCase(),authorized=false;
 for(var i=0;i<cs.length;i++){var c=cs[i];if(c.eventKey===eventKey(ev)&&!!c.test===test&&c.adminCardId===String(body.p_card_id)&&/^[0-9a-f]{32}$/.test(tok)&&c.adminTokenHash===sha256HexLocal(tok))authorized=true}
 if(!authorized)return {ok:false,status:403,error:'not authorized'};
 var id=localStreamKeyId(ev,test),old=all[id],a=new Uint8Array(16),key='';
 var cr=(typeof crypto!=='undefined')?crypto:require('crypto').webcrypto;
 cr.getRandomValues(a);
 for(var j=0;j<a.length;j++)key+=(a[j]<16?'0':'')+a[j].toString(16);
 var exp=old?old.expiresAt:new Date(Date.now()+6*3600000).toISOString();
 all[id]={event:ev,eventKey:eventKey(ev),test:test,keyHash:sha256HexLocal(key),expiresAt:exp,revokedAt:null};
 if(!store)lsSet(DEMO_STREAM_KEYS,all);
 return {ok:true,status:200,data:{key:key,expires_at:exp}};
}
function postRotateStreamKey(event,cardId,test,adminToken){
 var c=config(),p=activeProvider();
 var body={p_event:eventName(event),p_card_id:String(cardId||''),p_test:!!test,p_admin_token:String(adminToken||'').toLowerCase()};
 if(p==='supabase')return httpRpc(c.supabaseUrl,c.supabaseAnonKey,'rotate_stream_key',body);
 if(p==='mock')return httpRpc(c.mockUrl,c.supabaseAnonKey||'local','rotate_stream_key',body);
 return Promise.resolve({ok:false,status:401,error:'permission denied for function rotate_stream_key'});
}
function localValidateStreamKey(key,store){
 var all=store||lsGet(DEMO_STREAM_KEYS,{})||{};
 if(typeof key!=='string'||key.length!==32||!/^[0-9a-f]{32}$/.test(key))return {valid:false,event_key:null,test:null,expires_at:null,reason:'malformed'};
 var h=sha256HexLocal(key),ids=Object.keys(all);
 for(var i=0;i<ids.length;i++){var r=all[ids[i]];if(r.keyHash===h){
   var reason=r.revokedAt?'revoked':(+new Date(r.expiresAt)<=Date.now()?'expired':'ok');
   return {valid:reason==='ok',event_key:r.eventKey,test:r.test,expires_at:r.expiresAt,reason:reason};
 }}
 return {valid:false,event_key:null,test:null,expires_at:null,reason:'unknown'};
}
function postValidateStreamKey(key){
 var c=config(),p=activeProvider();
 if(p==='supabase')return httpRpc(c.supabaseUrl,c.supabaseAnonKey,'validate_stream_key',{p_key:key});
 if(p==='mock')return httpRpc(c.mockUrl,c.supabaseAnonKey||'local','validate_stream_key',{p_key:key});
 /* Demo storage is local to this browser and is not authoritative for the radio server. */
 return Promise.resolve({ok:false,status:0});
}

/* ---- Radio now-playing: shares the existing event status reads and visible polls ---- */
var NOW_PLAYING_TIMEUPDATE_MS=14000;
var START_FIELDS='start_gate_enabled,game_started,game_started_at,start_seq,start_request_id';
var NOW_PLAYING_FIELDS='now_playing_title,now_playing_artist,now_playing_kind,now_playing_updated_at';
var controlStatusListeners=[],pollListeners=[];
function addBoardListener(list,fn){
 if(typeof fn!=='function')return function(){};
 list.push(fn);
 return function(){var i=list.indexOf(fn);if(i>=0)list.splice(i,1)};
}
function emitBoard(list,value){list.slice().forEach(function(fn){try{fn(value)}catch(e){}})}
function onEventControlStatus(fn){return addBoardListener(controlStatusListeners,fn)}
function onVisiblePoll(fn){return addBoardListener(pollListeners,fn)}

function requestNowPlaying(key,test){
 var c=config(),p=activeProvider();
 if(p!=='supabase'&&p!=='mock')return Promise.resolve({ok:true,status:200,data:null});
 var base=p==='mock'?c.mockUrl:c.supabaseUrl,anon=p==='mock'?(c.supabaseAnonKey||'local'):c.supabaseAnonKey;
 var u=String(base).replace(/\/$/,'')+'/rest/v1/event_control_status?event_key=eq.'+encodeURIComponent(key)+'&test=eq.'+(test?'true':'false')+'&select='+NOW_PLAYING_FIELDS+','+START_FIELDS+',bingo_count,skip_finale_ack&limit=1';
 var opts={headers:{'apikey':anon||'local','Authorization':'Bearer '+(anon||'local')}};
 var controller=null,timer=null;
 if(typeof AbortController!=='undefined'){
   controller=new AbortController();opts.signal=controller.signal;
   timer=setTimeout(function(){controller.abort()},12000);
 }
 function done(){if(timer!==null){clearTimeout(timer);timer=null}}
 try{
   return fetch(u,opts).then(function(res){
     if(!res.ok)return {ok:false,status:res.status,error:'now playing failed '+res.status};
     return res.json().then(function(rows){return {ok:true,status:res.status,data:rows&&rows.length?rows[0]:null}});
   }).then(function(r){done();return r},function(e){done();return {ok:false,status:0,error:String(e&&e.message||e)}});
 }catch(e){done();return Promise.resolve({ok:false,status:0,error:String(e&&e.message||e)})}
}
function fetchNowPlaying(event,test){
 var promise;
 if(activeProvider()==='demo'){
   try{var rows=demoStore().controlStatus(event,test);promise=Promise.resolve({ok:true,status:200,data:rows.length?rows[0]:null})}
   catch(e){promise=Promise.resolve({ok:false,status:0,error:String(e&&e.message||e)})}
 }else promise=requestNowPlaying(eventKey(event),test);
 /* Share this event_control_status read (visibility refresh, timeupdate) with the starting gun. */
 emitBoard(controlStatusListeners,{event:event,test:!!test,promise:promise,fromNowPlaying:true});
 return promise;
}

function createNowPlayingTracker(opts){
 var key='',contextVersion=0,lastNowPlayingFetchAt=null,current=null,hasData=false,inflight=null,seq=0,appliedSeq=0;
 function sync(){
   var c=opts.getContext();
   var k=c?eventKey(c.event)+':'+(c.test?'true':'false'):'';
   if(k!==key){
     var changed=key!=='';
     key=k;contextVersion++;lastNowPlayingFetchAt=null;current=null;hasData=false;inflight=null;seq=0;appliedSeq=0;
     if(changed&&opts.onReset)opts.onReset();
   }
   return c;
 }
 function begin(promise){
   var v=contextVersion,id=++seq;
   lastNowPlayingFetchAt=Date.now();
   var p=Promise.resolve(promise).then(function(r){
     if(v===contextVersion&&r&&r.ok&&id>=appliedSeq){
       var d=r.data;
       if(!d||Object.prototype.hasOwnProperty.call(d,'now_playing_kind')||Object.prototype.hasOwnProperty.call(d,'now_playing_title')){
         appliedSeq=id;current=d||null;hasData=true;
         if(opts.onData)opts.onData(current);
       }
     }
   }).catch(function(){}).then(function(){if(inflight===p)inflight=null;});
   if(!inflight)inflight=p;
   return p;
 }
 function refresh(force){
   var c=sync();
   if(!c)return Promise.resolve();
   if(inflight)return inflight;
   var now=Date.now();
   if(!force&&lastNowPlayingFetchAt!==null&&!(now-lastNowPlayingFetchAt>=NOW_PLAYING_TIMEUPDATE_MS))return Promise.resolve();
   var req;
   /* Set the timestamp before starting; begin() also installs the in-flight guard. */
   try{req=fetchNowPlaying(c.event,c.test)}
   catch(e){req=Promise.resolve({ok:false,status:0})}
   return begin(req);
 }
 function start(){
   sync();
   return refresh(false);
 }
 var unsubscribe=onEventControlStatus(function(e){
   if(e.fromNowPlaying)return;
   var c=sync();
   if(!c||eventKey(c.event)!==eventKey(e.event)||!!c.test!==!!e.test)return;
   begin(e.promise);
 });
 return {
   refresh:refresh,start:start,sync:sync,
   current:function(){sync();return current},
   hasData:function(){sync();return hasData},
   isInflight:function(){return !!inflight},
   dispose:unsubscribe
 };
}

function requestEventControlStatus(event,test){
  var c=config(),p=activeProvider();
  if(p==='demo'){
    try{var rows=demoStore().controlStatus(event,test);return Promise.resolve({ok:true,status:200,data:rows.length?rows[0]:null})}
    catch(e){return Promise.resolve({ok:false,status:0,error:String(e&&e.message||e)})}
  }
  var base=(p==='mock')?c.mockUrl:c.supabaseUrl,anon=(p==='mock')?(c.supabaseAnonKey||'local'):c.supabaseAnonKey;
  var u=String(base).replace(/\/$/,'')+'/rest/v1/event_control_status?event=eq.'+encodeURIComponent(eventName(event))+'&test=eq.'+(test?'true':'false')+'&select=event_key,test,event,skip_to_finale_at,skip_to_finale_seq,updated_at,'+NOW_PLAYING_FIELDS+','+START_FIELDS+',bingo_count,skip_finale_ack&limit=1';
  return fetch(u,{headers:{'apikey':anon||'local','Authorization':'Bearer '+(anon||'local')}}).then(function(res){
    if(!res.ok)return {ok:false,status:res.status,error:'status failed '+res.status};
    return res.json().then(function(rows){
      /* Mocked/partial rows without an event column are kept; real rows must match the event name. */
      rows=(rows||[]).filter(function(r){return r&&(r.event==null||r.event===eventName(event))});
      return {ok:true,status:res.status,data:rows.length?rows[0]:null};
    });
  }).catch(function(e){return {ok:false,status:0,error:String(e&&e.message||e)}});
}


function fetchEventControlStatus(event,test){
 var promise=requestEventControlStatus(event,test);
 emitBoard(controlStatusListeners,{event:event,test:!!test,promise:promise});
 return promise;
}

/* ---- M3: visible sync-health (live / syncing / offline / reconnecting) ---- */
var healthListeners=[],healthInflight=0,healthWriteFailed=false,healthPollFailed=false,healthLastOk=0,healthRetryTimer=null;
function isOffline(){try{return typeof navigator!=='undefined'&&navigator.onLine===false}catch(e){return false}}
function activeQueueState(){
  var q=readQueue(),pending=false,backoff=false,now=Date.now(),i;
  for(i=0;i<q.length;i++){
    var e=q[i];if(!e)continue;
    if(activeCard&&!isActiveItem(e))continue;
    pending=true;
    if(e.nextTry&&now<e.nextTry)backoff=true;
  }
  return {pending:pending,backoff:backoff};
}
function computeSyncHealth(){
  if(isOffline())return 'offline';
  var qs=activeQueueState();
  if(healthWriteFailed||healthPollFailed||qs.backoff)return 'reconnecting';
  if(healthInflight>0||qs.pending||flushing)return 'syncing';
  return 'live';
}
var healthLastSent='';
function emitSyncHealth(force){
  var st=computeSyncHealth();
  if(!force&&st===healthLastSent)return st;
  healthLastSent=st;
  for(var i=0;i<healthListeners.length;i++){try{healthListeners[i]({state:st,online:!isOffline(),lastOkMs:healthLastOk,pending:activeQueueState().pending})}catch(e){}}
  return st;
}
function onSyncHealth(fn){if(typeof fn==='function'){healthListeners.push(fn);try{fn({state:computeSyncHealth(),online:!isOffline(),lastOkMs:healthLastOk})}catch(e){}}}
function getSyncHealth(){return {state:computeSyncHealth(),online:!isOffline(),lastOkMs:healthLastOk}}
function healthBegin(){healthInflight++;emitSyncHealth()}
function healthEndWrite(ok){healthInflight=Math.max(0,healthInflight-1);if(ok){healthWriteFailed=false;healthLastOk=Date.now()}else healthWriteFailed=true;emitSyncHealth();scheduleHealthRetry()}
function healthPollResult(ok){if(ok){healthPollFailed=false;healthLastOk=Date.now()}else healthPollFailed=true;emitSyncHealth()}
/* While something is backed off or failed, re-check periodically and retry due entries. */
function scheduleHealthRetry(){
  if(healthRetryTimer||typeof setTimeout!=='function')return;
  var qs=activeQueueState();
  if(!qs.pending&&!healthWriteFailed&&!healthPollFailed)return;
  healthRetryTimer=setTimeout(function(){
    healthRetryTimer=null;
    if(!isOffline()&&!flushing){try{flushQueue()}catch(e){}}
    emitSyncHealth();
    scheduleHealthRetry();
  },2000);
}

/* ---- offline queue: never throws into the card UI ---- */
function readQueue(){var q=lsGet(QUEUE_KEY,[]);return Array.isArray(q)?q:[]}
function writeQueue(q){lsSet(QUEUE_KEY,q)}

function enqueue(payload,wt,mode){
  try{
    var q=readQueue(),i,seq=0,item;
    /* each queued entry gets a unique seq so a completed send can tell whether it is still the entry it sent */
    for(i=0;i<q.length;i++)if(q[i]&&+q[i].seq>seq)seq=+q[i].seq;
    seq=Math.max(seq,queueSeq)+1;queueSeq=seq;
    item={payload:payload,wt:wt,wk:wt,mode:mode||'report',tries:0,queuedMs:Date.now(),nextTry:0,seq:seq};
    for(i=0;i<q.length;i++)if(q[i]&&q[i].payload&&q[i].payload.id===payload.id&&!!q[i].payload.test===!!payload.test){
      /* a queued lock-in is never replaced by an older, unlocked state */
      if(q[i].payload.locked&&!(payload&&payload.locked))return;
      q[i]=item;writeQueue(q);try{emitSyncHealth()}catch(e){}
      return
    }
    q.push(item);writeQueue(q);
  }catch(e){}
  try{emitSyncHealth()}catch(e){}
}

var flushing=false,authFailCount=0,syncListeners=[],cardStateListeners=[],queueSeq=0;
function onSyncStatus(fn){if(typeof fn==='function')syncListeners.push(fn)}
function onCardState(fn){if(typeof fn==='function')cardStateListeners.push(fn)}
function notifyCardState(data){
  if(!data)return;
  for(var i=0;i<cardStateListeners.length;i++){try{cardStateListeners[i](data)}catch(e){}}
}
var activeCard=null,activeRejected=false;
var OUTDATED_MSG='This card link is outdated or unregistered \u2014 ask the organizer for the latest link.';
/* The card page tells the queue which card is open, so a rejection of some other
   (stale) card left in the shared queue never shows a banner on this card. */
function cardKey(id,event,test){return eventKey(event)+'\0'+String(id||'')+'\0'+(test?'1':'0')}
function setActiveCard(card,test){
  var k=(card&&card.id)?cardKey(card.id,card.event,test):null;
  if(k!==activeCard){activeCard=k;activeRejected=false;renderSyncBanner()}
  else if(activeRejected)renderSyncBanner();
}
function isActiveItem(item){
  try{return !!activeCard&&!!item&&!!item.payload&&cardKey(item.payload.id,item.payload.event,item.payload.test)===activeCard}catch(e){return false}
}
function renderSyncBanner(){
  try{
    if(typeof document==='undefined')return;
    var el=document.getElementById('boardSyncFail');
    if(!el)return;
    if(activeRejected&&activeCard){el.classList.remove('hidden');el.textContent=OUTDATED_MSG}
    else el.classList.add('hidden');
  }catch(e){}
}
function setSyncStatus(state,detail){
  try{for(var i=0;i<syncListeners.length;i++)syncListeners[i](state,detail)}catch(e){}
  renderSyncBanner();
}
/* Find the queued entry that is the exact one sent (same seq). Entries queued by an
   older build have no seq; fall back to identity/queuedMs for those. */
function findSent(q,item){
  var i;
  for(i=0;i<q.length;i++){
    var e=q[i];if(!e)continue;
    if(item.seq!=null&&e.seq!=null){if(e.seq===item.seq)return i}
    else if(e===item||(e.queuedMs===item.queuedMs&&e.payload&&item.payload&&e.payload.id===item.payload.id&&!!e.payload.test===!!item.payload.test))return i;
  }
  return -1;
}
/* Remove the sent entry only if it has not been replaced by a newer state meanwhile. */
function removeSent(item){
  var q=readQueue(),i=findSent(q,item);
  if(i>=0)q.splice(i,1);
  writeQueue(q);return q;
}
function bumpSent(item,retryMs){
  var q=readQueue(),i=findSent(q,item);
  if(i>=0){q[i].tries=(q[i].tries||0)+1;if(retryMs!=null)q[i].nextTry=Date.now()+retryMs}
  writeQueue(q);
}
/* Position of the first queued entry that is ready to send now and has not
   already been tried in this flush pass. A backed-off or already-tried entry
   for one card never blocks a ready entry for another card behind it. */
function nextReadyIndex(q,attempted){
  var now=Date.now(),i;
  for(i=0;i<q.length;i++){
    var e=q[i];
    if(!e)return i;
    if(e.nextTry&&now<e.nextTry)continue;
    if(attempted[entryKey(e,i)])continue;
    return i;
  }
  return -1;
}
function entryKey(e,i){
  if(e&&e.seq!=null)return 's'+e.seq;
  return 'q'+(e&&e.queuedMs)+'|'+(e&&e.payload&&e.payload.id)+'|'+i;
}
/* Permanent card rejections: the server says this card is not registered
   (e.g. its event was regenerated) or the write token is not its own.
   Retrying can never succeed, so the entry is dropped. */
function isNotPrimaryError(status,error){
  return status===403&&/not primary/i.test(String(error||''));
}
function isDeadCardRejection(status,error){
  return isAuthError(status)&&!isNotPrimaryError(status,error);
}
function flushQueue(){
  if(flushing)return Promise.resolve();
  flushing=true;
  var flushDone=function(v){try{emitSyncHealth();scheduleHealthRetry()}catch(e){}return v};
  var attempted={},q;
  function next(){
    q=readQueue();
    if(!q.length){flushing=false;return Promise.resolve().then(flushDone)}
    var idx=nextReadyIndex(q,attempted);
    if(idx<0){flushing=false;return Promise.resolve().then(flushDone)}
    var item=q[idx];
    if(!item){q.splice(idx,1);writeQueue(q);return next()}
    attempted[entryKey(item,idx)]=1;
    var sendFn=(item.mode==='sync')?postSyncCard:postReport;
    var trackHealth=isActiveItem(item)||!activeCard;
    if(trackHealth)healthBegin();
    return sendFn(item.payload,item.wt||item.wk).then(function(r){
      if(trackHealth)healthEndWrite(!!(r&&(r.ok||(r.status>=400&&r.status<500))));
      if(r&&r.ok){
        authFailCount=0;
        removeSent(item);
        if(item.mode==='sync'&&r.data)notifyCardState(r.data);
        if(isActiveItem(item)){activeRejected=false;setSyncStatus('ok')}
        return next();
      }
      if(r&&isRateLimited(r.status,r.error)){
        bumpSent(item,Math.min(30000,2000*Math.pow(2,Math.min((item.tries||0)+1,4))));
        return next();
      }
      if(r&&isNotPrimaryError(r.status,r.error)){
        removeSent(item);
        if(isActiveItem(item))setSyncStatus('not_primary',r.error);
        return next();
      }
      if(r&&isDeadCardRejection(r.status,r.error)){
        authFailCount=(authFailCount||0)+1;
        try{console.warn('Leaderboard report dropped: card '+(item.payload&&item.payload.id||'')+' was rejected ('+r.status+' '+(r.error||'')+'); its link is outdated or unregistered.')}catch(e){}
        var before=readQueue().length;
        var left=removeSent(item);
        if(isActiveItem(item)){
          /* only if that exact entry was dropped; if a newer state for this card
             replaced it meanwhile, that newer entry decides */
          var stillSame=false,j;
          for(j=0;j<left.length;j++)if(left[j]&&isActiveItem(left[j]))stillSame=true;
          if(left.length<before||!stillSame){activeRejected=true;setSyncStatus('outdated',r.status)}
        }
        return next();
      }
      if(r&&isFatalClientError(r.status,r.error)){
        try{if(r.status===409)console.info('Leaderboard report ignored: this card is already locked on the board (409). Its locked row stays as it was.');else console.warn('Leaderboard report dropped after a validation error ('+r.status+'): '+(r.error||'rejected')+' (card '+(item.payload&&item.payload.id||'')+')')}catch(e){}
        removeSent(item);return next();
      }
      /* 5xx / 408: keep it queued and retry on a later flush; try other cards now */
      bumpSent(item,null);
      return next();
    }).catch(function(){if(trackHealth)healthEndWrite(false);bumpSent(item,null);flushing=false;scheduleHealthRetry()});
  }
  return next();
}

function reportProgress(card,state,opts){
  try{
    if(!card||!state||!state.marks)return;
    if(opts&&opts.verify)return;
    if(opts&&opts.tamper)return;
    var test=!!(opts&&opts.test);
    var wt=String((opts&&opts.wt)||(opts&&opts.wk)||'');
    if(!WT_RE.test(wt))return;
    var payload=sanitizePayload({
      id:String(card.id||''),
      team:card.team,
      event:eventName(card.event),
      goal:card.goal||'line',
      needed:squaresNeeded(card.goal,state.marks),
      marked:markedCount(state.marks),
      locked:!!state.locked,
      lockMs:state.locked&&state.locked.ms?secMs(+state.locked.ms):null,
      updatedMs:secMs(Date.now()),
      theme:(state.theme||card.theme||''),
      test:test
    });
    if(!payload.team||!ID_RE.test(payload.id))return;
    setActiveCard({id:payload.id,event:payload.event},payload.test);
    enqueue(payload,wt);
    flushQueue();
  }catch(e){}
}

function syncProgress(card,state,opts){
  try{
    if(!card||!state||!state.marks)return;
    if(opts&&opts.verify)return;
    if(opts&&opts.tamper)return;
    var test=!!(opts&&opts.test);
    var wt=String((opts&&opts.wt)||(opts&&opts.wk)||'');
    if(!WT_RE.test(wt))return;
    var cellMarks=state.marks.slice(0,25).map(Boolean);
    while(cellMarks.length<25)cellMarks.push(false);
    if(card.free!==false)cellMarks[12]=true;
    var cellTs=Array.isArray(state.cellTs)&&state.cellTs.length===25
      ?state.cellTs.map(function(x){return Math.max(0,+x||0)})
      :defaultCellTs(0);
    var payload={
      id:String(card.id||'').slice(0,CARD_ID_MAX),
      team:clipTeam(card.team),
      event:clipEvent(card.event),
      goal:GOAL_IDS.indexOf(card.goal)>=0?card.goal:'line',
      locked:!!state.locked,
      lockMs:state.locked&&state.locked.ms?secMs(+state.locked.ms):null,
      updatedMs:secMs(Date.now()),
      theme:clipTheme(state.theme||card.theme||''),
      test:test,
      deviceId:(opts&&opts.deviceId)||getDeviceId(),
      cellMarks:cellMarks,
      cellTs:cellTs
    };
    if(opts&&opts.includeItems&&Array.isArray(card.items)&&(card.items.length===24||card.items.length===25)){
      payload.items=card.items.slice();
    }
    if(opts&&opts.triviaActive!==undefined){
      payload.triviaActive=!!opts.triviaActive;
      if(opts.triviaUntilMs)payload.triviaUntilMs=+opts.triviaUntilMs;
    }
    if(!payload.team||!ID_RE.test(payload.id))return;
    setActiveCard({id:payload.id,event:payload.event},payload.test);
    enqueue(payload,wt,'sync');
    flushQueue();
  }catch(e){}
}

function pollPageHidden(){return typeof document!=='undefined'&&!!document&&document.visibilityState==='hidden'}
/* Polling lifecycle shared by card sync and both leaderboard views.
   Hidden pages have no polling timer; becoming visible polls immediately. */
function visibilityPoller(tick,every,onBusyResume){
  var stopped=false,timer=null,paused=pollPageHidden();
  var target=(typeof document!=='undefined'&&document&&typeof document.addEventListener==='function'&&typeof document.removeEventListener==='function')?document:
    (typeof addEventListener==='function'&&root&&typeof root.addEventListener==='function'?root:null);
  function clear(){if(timer!==null){clearInterval(timer);timer=null}}
  function arm(){clear();if(stopped||pollPageHidden())return;timer=setInterval(tick,every)}
  function onVis(){
    if(stopped)return;
    if(pollPageHidden()){paused=true;clear();return}
    if(typeof document!=='undefined'&&document.visibilityState!=='visible')return;
    if(!paused&&timer!==null)return;
    paused=false;
    onBusyResume();
    tick(true);
    arm();
  }
  if(target)target.addEventListener('visibilitychange',onVis);
  tick();arm();
  var stop=function(){
    stopped=true;clear();
    if(target){target.removeEventListener('visibilitychange',onVis);target=null}
  };
  stop.refresh=function(){if(stopped||pollPageHidden())return Promise.resolve();arm();return tick()};
  stop.intervalMs=every;
  return stop;
}

function subscribeCardState(card,test,wt,onState,opts){
  var stopped=false,inflight=false,resumePending=false;
  var every=(opts&&+opts.intervalMs>0)?+opts.intervalMs:CARD_POLL_MS;
  var dev=(opts&&opts.deviceId)||getDeviceId();
  function tick(resumed){
    if(!stopped&&!pollPageHidden()&&card)emitBoard(pollListeners,{event:card.event,test:!!test,resumed:resumed===true});
    if(stopped||inflight||pollPageHidden()||!card||!WT_RE.test(String(wt||'')))return Promise.resolve();
    inflight=true;
    /* Starting gun: the same 10 s card poll (and its visible-resume tick) reads event_control_status
       once, shared with the now-playing tracker through onEventControlStatus. No new interval. */
    /* On a visible-resume tick the radio metadata visibility handler already reads the same row. */
    try{if(resumed!==true&&(pollListeners.length||controlStatusListeners.length))fetchEventControlStatus(card.event,!!test)}catch(e){}
    return fetchCardState(card.event,card.id,!!test,wt,dev).then(function(r){
      inflight=false;
      if(stopped)return;
      if(r&&r.ok&&r.data){
        healthPollResult(true);
        if(typeof onState==='function')onState(r.data);
      }else if(r&&isDeadCardRejection(r.status,r.error)){
        healthPollResult(true);
        if(activeCard===cardKey(card.id,card.event,!!test)){
          activeRejected=true;
          setSyncStatus('outdated',r.status);
        }
      }else healthPollResult(false);
    }).catch(function(){inflight=false;healthPollResult(false)}).then(function(){if(resumePending){resumePending=false;if(!stopped&&!pollPageHidden())return tick()}});
  }
  var stop=visibilityPoller(tick,every,function(){if(inflight)resumePending=true});
  var unsubscribe=function(){stopped=true;resumePending=false;stop()};
  unsubscribe.refresh=stop.refresh;
  unsubscribe.intervalMs=every;
  return unsubscribe;
}

/* Loads the board immediately, then every POLL_MS (60 s). The returned stop
   function also has .refresh() for a manual refresh / tab-focus refresh;
   a refresh restarts the 60 s timer so loads never bunch up. */

/* Leaderboard status pill: steps only when a poll finishes (no 1-second timer).
   Before any success: Connecting… -> 1 failure Retrying… -> 2+ failures Offline.
   After a success: 0 failures "Live: updated just now", 1 "Retrying: updated Nm ago", 2+ "Offline: updated Nm ago". */
function boardStatusInit(){return {lastSuccessAt:0,failCount:0,polls:0}}
function boardStatusNote(st,ok,now){
  st=st||boardStatusInit();st.polls++;
  if(ok){st.failCount=0;st.lastSuccessAt=now||Date.now()}else{st.failCount++}
  return st;
}
function boardStatusView(st,now){
  st=st||boardStatusInit();now=now||Date.now();
  if(!st.lastSuccessAt){
    if(st.failCount===0)return {tone:'progress',text:'Board Connecting…'};
    if(st.failCount===1)return {tone:'progress',text:'Board Retrying…'};
    return {tone:'bad',text:'Board Offline'};
  }
  if(st.failCount===0)return {tone:'ok',text:'Board Live: updated just now'};
  var mins=Math.max(1,Math.round((now-st.lastSuccessAt)/60000));
  if(st.failCount===1)return {tone:'progress',text:'Board Retrying: updated '+mins+'m ago'};
  return {tone:'bad',text:'Board Offline: updated '+mins+'m ago'};
}
function boardStatusHtml(st,now){
  var v=boardStatusView(st,now),cls=v.tone==='ok'?'live':v.tone==='progress'?'progress':'offline';
  return '<div class="board-flag status-pill '+cls+'" data-tone="'+v.tone+'" role="status"><span class="sfdot" aria-hidden="true"></span><span class="sftext">'+v.text+'</span></div>';
}

function subscribe(event,test,onRows,opts){
  var stopped=false,inflight=false,resumePending=false,every=(opts&&+opts.intervalMs>0)?+opts.intervalMs:POLL_MS;
  function tick(resumed){
    if(!stopped&&!pollPageHidden())emitBoard(pollListeners,{event:event,test:!!test,resumed:resumed===true});
    if(stopped||inflight||pollPageHidden())return Promise.resolve();
    inflight=true;
    return listBoard(event,test).then(function(rows){inflight=false;if(!stopped&&typeof onRows==='function')onRows(rows,activeProvider())}).catch(function(){inflight=false;if(!stopped&&typeof onRows==='function')onRows(null,activeProvider(),'offline')}).then(function(){if(resumePending){resumePending=false;if(!stopped&&!pollPageHidden())return tick()}});
  }
  var stop=visibilityPoller(tick,every,function(){if(inflight)resumePending=true});
  var unsubscribe=function(){stopped=true;resumePending=false;stop()};
  unsubscribe.refresh=stop.refresh;
  unsubscribe.intervalMs=every;
  return unsubscribe;
}

function boardUrl(event,test){
  try{
    var path=(root.location&&root.location.pathname||'/').replace(/index\.html$/,'').replace(/leaderboard\.html$/,'');
    var u=(root.location?root.location.origin:'')+path+'leaderboard.html';
    u+='?event='+encodeURIComponent(eventName(event));
    if(test)u+='&test=1';
    return u;
  }catch(e){return 'leaderboard.html?event='+encodeURIComponent(eventName(event))+(test?'&test=1':'')}
}

function goalName(id){
  return ({line:'Single Line',two:'Two Lines',three:'Three Lines',corners:'Four Corners',x:'The Big X',plus:'Plus Sign',frame:'Picture Frame',blackout:'Blackout'})[id]||id||'Single Line';
}

var api={
  DEFAULT_EVENT:DEFAULT_EVENT,
  TEAM_MAX:TEAM_MAX,EVENT_MAX:EVENT_MAX,EVENT_INPUT_MAX:EVENT_INPUT_MAX,THEME_MAX:THEME_MAX,CARD_ID_MAX:CARD_ID_MAX,WK_LEN:WK_LEN,PAYLOAD_MAX:PAYLOAD_MAX,
  RATE_MAX:RATE_MAX,RATE_WINDOW_MS:RATE_WINDOW_MS,POLL_MS:POLL_MS,CARD_POLL_MS:CARD_POLL_MS,LOCK_MIN_MS:LOCK_MIN_MS,SYNC_PAYLOAD_MAX:SYNC_PAYLOAD_MAX,DEVICE_ID_KEY:DEVICE_ID_KEY,
  codePointCount:codePointCount,truncateTo:truncateTo,clipTeam:clipTeam,clipEvent:clipEvent,clipTheme:clipTheme,sanitizePayload:sanitizePayload,isFatalClientError:isFatalClientError,isAuthError:isAuthError,isRateLimited:isRateLimited,secMs:secMs,mintWriteToken:mintWriteToken,
  GOAL_IDS:GOAL_IDS,
  LINES:LINES,
  SHAPES:SHAPES,
  eventName:eventName,
  eventKey:eventKey,
  squaresNeeded:squaresNeeded,
  markedCount:markedCount,
  winningCells:winningCells,
  defaultCellMarks:defaultCellMarks,
  defaultCellTs:defaultCellTs,
  getDeviceId:getDeviceId,
  setDeviceId:setDeviceId,
  rankTeams:rankTeams,
  publicRow:publicRow,
  applyReport:applyReport,
  syncCard:syncCard,
  readCardState:readCardState,
  claimPrimary:claimPrimary,
  registerCards:registerCards,
  resetCard:resetCard,
  validatePayload:validatePayload,
  makeStore:makeStore,
  demoSeed:demoSeed,
  activeProvider:activeProvider,
  listBoard:listBoard,
  postReport:postReport,
  postSyncCard:postSyncCard,
  fetchCardState:fetchCardState,
  postClaimPrimary:postClaimPrimary,
  verifyAdmin:verifyAdmin,
  eventCardCount:eventCardCount,
  postRegister:postRegister,
  postWipeEvent:postWipeEvent,
  postWipeAll:postWipeAll,
  postResetCard:postResetCard,
  enqueue:enqueue,
  flushQueue:flushQueue,
  readQueue:readQueue,
  writeQueue:writeQueue,
  reportProgress:reportProgress,
  syncProgress:syncProgress,
  onSyncStatus:onSyncStatus,
  onSyncHealth:onSyncHealth,
  getSyncHealth:getSyncHealth,
  postSkipToFinale:postSkipToFinale,
  postGameStart:postGameStart,fetchCardContents:fetchCardContents,gameStartedFromStatus:gameStartedFromStatus,
  postRegisterStreamKey:postRegisterStreamKey,postRotateStreamKey:postRotateStreamKey,postValidateStreamKey:postValidateStreamKey,
  localStreamKeys:{register:localRegisterStreamKey,rotate:localRotateStreamKey,validate:localValidateStreamKey},
  fetchEventControlStatus:fetchEventControlStatus,
  fetchNowPlaying:fetchNowPlaying,fetchNowPlayingByKey:requestNowPlaying,
  createNowPlayingTracker:createNowPlayingTracker,onVisiblePoll:onVisiblePoll,onEventControlStatus:onEventControlStatus,
  NOW_PLAYING_TIMEUPDATE_MS:NOW_PLAYING_TIMEUPDATE_MS,
  onCardState:onCardState,
  setActiveCard:setActiveCard,
  subscribe:subscribe,boardStatusInit:boardStatusInit,boardStatusNote:boardStatusNote,boardStatusView:boardStatusView,boardStatusHtml:boardStatusHtml,
  subscribeCardState:subscribeCardState,
  boardUrl:boardUrl,
  fmtClock:fmtClock,
  fmtLocal:fmtLocal,
  fmtUtc:fmtUtc,
  zoneLabel:zoneLabel,
  goalName:goalName,
  QUEUE_KEY:QUEUE_KEY,
  DEMO_KEY:DEMO_KEY
};

if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.BingoBoard=api;

if(typeof addEventListener==='function'){
  addEventListener('online',function(){try{flushQueue()}catch(e){}try{emitSyncHealth()}catch(e){}});
  addEventListener('offline',function(){try{emitSyncHealth()}catch(e){}});
  addEventListener('visibilitychange',function(){if(typeof document!=='undefined'&&document.visibilityState==='visible')try{flushQueue()}catch(e){}});
}
})(typeof window!=='undefined'?window:typeof global!=='undefined'?global:this);
