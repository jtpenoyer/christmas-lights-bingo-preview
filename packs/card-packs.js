/* Card Manager pack registry: Card Packs, add-on Item Packs, and the event_config boundary. */
(function(root){
'use strict';
var PACKS={}, ADDONS={}, ORDER=[], AORDER=[];
var DEFAULT_PACK='christmas-lights-bingo';
var DEFAULT_MAX_CARDS=120; /* above the trivia bank size so existing large batches keep generating; override with event_config.max_cards or ?max_cards= */
var RADIO_LS_KEY='clbRadioStreamUrl';

function registerCardPack(p){if(!p||!p.pack_id)throw new Error('pack_id required');if(!PACKS[p.pack_id])ORDER.push(p.pack_id);PACKS[p.pack_id]=p;return p}
function registerAddonPack(a){if(!a||!a.id)throw new Error('addon id required');if(!ADDONS[a.id])AORDER.push(a.id);ADDONS[a.id]=a;return a}
function getCardPack(id){var k=id||DEFAULT_PACK;return PACKS[k]||null}
function listCardPacks(){return ORDER.map(function(k){var p=PACKS[k];return {pack_id:p.pack_id,experience_id:p.experience_id,version:p.version,name:p.name}})}
function getAddonPack(id){return ADDONS[id]||null}
function listAddonPacks(packId){var pid=packId||DEFAULT_PACK;return AORDER.map(function(k){return ADDONS[k]}).filter(function(a){return !a.experience_ids||!a.experience_ids.length||a.experience_ids.indexOf(pid)>=0})}
function resolvePackCopy(pack,key,vars){
  var p=typeof pack==='string'?getCardPack(pack):(pack||getCardPack());
  var v=p&&p.copy&&p.copy[key]!=null?p.copy[key]:'';
  if(vars&&typeof v==='string')Object.keys(vars).forEach(function(k){v=v.split('{'+k+'}').join(String(vars[k]))});
  return v;
}
function norm(s){return String(s==null?'':s).trim().toLowerCase()}
function searchAddonPacks(query,opts){
  opts=opts||{};
  var q=norm(query), list=listAddonPacks(opts.packId), out=[];
  if(!q)return list.slice();
  var zip=/^\d{5}$/.test(q)?q:(/^\d{5}-\d{4}$/.test(q)?q.slice(0,5):'');
  list.forEach(function(a){
    var hit=false;
    if(zip){
      if((a.zip_codes||[]).indexOf(zip)>=0)hit=true;
      else if((a.zip_prefixes||[]).indexOf(zip.slice(0,3))>=0)hit=true;
    }else if(/^\d{3}$/.test(q)){
      if((a.zip_prefixes||[]).indexOf(q)>=0)hit=true;
    }else{
      var hay=[].concat(a.keywords||[],a.metro_tags||[],[a.region||'',a.name||'',a.id||'']).map(norm);
      for(var i=0;i<hay.length&&!hit;i++){if(hay[i]&&(hay[i].indexOf(q)>=0||(q.length>2&&q.indexOf(hay[i])>=0)))hit=true}
    }
    if(hit)out.push(a);
  });
  return out;
}
function uniqPush(out,seen,x){var k=String(x).trim().toLowerCase();if(!k||seen[k])return;seen[k]=1;out.push(String(x).trim())}
function resolveItemPool(pack,addonIds,baseItems){
  var p=typeof pack==='string'?getCardPack(pack):(pack||getCardPack());
  var out=[],seen={};
  (baseItems||(p&&p.items)||[]).forEach(function(x){uniqPush(out,seen,x)});
  (addonIds||[]).forEach(function(id){var a=ADDONS[id];if(!a)return;if(a.experience_ids&&a.experience_ids.length&&p&&a.experience_ids.indexOf(p.pack_id)<0)return;(a.items||[]).forEach(function(x){uniqPush(out,seen,x)})});
  return out;
}
function isWordItemIn(pack,x){
  var p=pack||getCardPack();var words=(p&&p.word_items)||[];
  function label(s){s=String(s||'').trim();var m=/^((?:\p{Extended_Pictographic}|\p{Emoji_Presentation}|[\u200d\ufe0f\u20e3]|\p{Emoji_Modifier}|\p{Regional_Indicator})+)\s+(.+)$/u.exec(s);var lab=(m?m[2]:s).trim();return lab.toLowerCase().replace(/\s*\(the word\)\s*$/,'').replace(/[!.,]+$/,'').trim()}
  if(words.indexOf(String(x||'').trim())>=0)return true;
  var lab=label(x);for(var i=0;i<words.length;i++)if(label(words[i])===lab)return true;return false;
}
function wordCountInPool(pack,pool){return (pool||[]).filter(function(x){return isWordItemIn(pack,x)}).length}

function normalizeStreamUrl(raw){var s=String(raw||'').trim();if(!s)return '';try{var u=new URL(s);if(u.protocol==='https:'||u.protocol==='http:')return u.href}catch(e){}return ''}
function paramFrom(str,sep,key){var out='';String(str||'').split(sep).forEach(function(p){if(p.indexOf(key+'=')===0){try{out=decodeURIComponent(p.slice(key.length+1).replace(/\+/g,'%20'))}catch(e){out=p.slice(key.length+1)}}});return out}
function isStreamKey(k){return typeof k==='string'&&k.length===32&&/^[0-9a-f]{32}$/.test(k)}
function generateStreamKey(){
 var c=typeof crypto!=='undefined'?crypto:root.crypto;
 if(!c||typeof c.getRandomValues!=='function')throw new Error('Secure random generator unavailable');
 var a=new Uint8Array(16),s='';c.getRandomValues(a);
 for(var i=0;i<a.length;i++)s+=(a[i]<16?'0':'')+a[i].toString(16);
 return s;
}
function streamUrlWithKey(base,key){
 if(!base||!isStreamKey(key))return '';
 var s=String(base).split('#')[0],qi=s.indexOf('?');
 if(qi>=0){
   var parts=s.slice(qi+1).split('&');
   var kept=parts.filter(function(p){return p.split('=')[0]!=='key'});
   if(kept.length!==parts.length){
     kept=kept.filter(Boolean);
     s=s.slice(0,qi)+(kept.length?'?'+kept.join('&'):'');
   }
 }
 var sep=s.indexOf('?')===-1?'?':(s.slice(-1)==='?'||s.slice(-1)==='&'?'':'&');
 return s+sep+'key='+encodeURIComponent(key);
}
function streamKeyExpiry(lockTime,now){
 var lock=(lockTime==null||lockTime==='')?(now==null?Date.now():+now):(typeof lockTime==='number'?lockTime:+new Date(lockTime));
 if(!isFinite(lock))return '';
 return new Date(lock+6*3600*1000).toISOString();
}
function streamLinkKey(loc,standalone){
 loc=loc||(typeof location!=='undefined'?location:null);
 if(!loc)return '';
 function find(str){
   var names=standalone?['key','sk']:['sk'];
   for(var n=0;n<names.length;n++){
     var found=null;
     String(str||'').replace(/^[?#]/,'').split('&').forEach(function(p){
       var i=p.indexOf('=');
       if(i>0&&p.slice(0,i)===names[n]){try{found=decodeURIComponent(p.slice(i+1))}catch(e){found='invalid'}}
     });
     if(found!==null)return found;
   }
   return null;
 }
 var hashVal=find(loc.hash||''),queryVal=find(loc.search||'');
 if(standalone&&queryVal!==null)return queryVal;
 return hashVal!==null?hashVal:(queryVal!==null?queryVal:'');
}

/* Audio elements do not expose HTTP status. A parallel HEAD probe preserves
   synchronous audio.play() during the user's tap, which iOS Safari requires.
   Only 401/403 stop playback. No response or a 5xx leaves reconnection active.
   If CORS prevents reading the stream response, ask Supabase whether the key
   itself is still valid. */
function createStreamProbe(){
 var seq=0,controller=null,timer=null,pending=null;
 function cancel(){seq++;if(controller){try{controller.abort()}catch(e){}}controller=null;clearTimeout(timer);timer=null;pending=null}
 function check(url,key,validate,onDenied){
   if(pending&&pending.url===url)return pending.promise;
   cancel();
   var id=seq,ctl=null;
   if(typeof AbortController!=='undefined'){ctl=new AbortController();controller=ctl}
   var entry={url:url,promise:null};
   pending=entry;
   function denied(){if(id===seq){pending=null;onDenied()}}
   function finish(){if(id===seq){clearTimeout(timer);timer=null;pending=null;controller=null}}
   if(typeof fetch!=='function'){pending=null;return Promise.resolve()}
   timer=setTimeout(function(){if(id===seq)cancel()},5000);
   var opts={method:'HEAD',mode:'cors',cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'};
   if(ctl)opts.signal=ctl.signal;
   function fallback(){
      if(id!==seq||!validate)return;
      return Promise.resolve().then(function(){return validate(key)}).then(function(r){
        if(id!==seq||!r||!r.ok||!r.data)return;
        var d=r.data;
        if(d.valid===false&&['expired','revoked','malformed','unknown'].indexOf(d.reason)>=0)denied();
      }).catch(function(){});
   }
   entry.promise=Promise.resolve().then(function(){
      if(id!==seq)return null;
      return fetch(url,opts);
   }).then(function(res){
      if(!res||id!==seq)return;
      if(res.status===401||res.status===403){denied();return}
      if(res.status===405||res.status===501)return fallback();
   },function(){return fallback()}).then(finish,finish);
   return entry.promise;
 }
 return {check:check,cancel:cancel};
}
function splitIds(v){if(Array.isArray(v))return v.map(String).map(function(s){return s.trim()}).filter(Boolean);return String(v||'').split(',').map(function(s){return s.trim()}).filter(Boolean)}

/* event_config: the single boundary for event/session configuration.
   event_id maps to the existing event name / event_key on the wire (Supabase RPCs unchanged). */
function createEventConfig(input){
  input=input||{};
  var errors=[];
  var packId=String(input.pack_id||DEFAULT_PACK);
  if(!PACKS[packId]){errors.push('unknown pack_id '+packId);packId=PACKS[DEFAULT_PACK]?DEFAULT_PACK:packId}
  var pack=PACKS[packId];
  var eventId=String(input.event_id!=null?input.event_id:(input.event!=null?input.event:(input.event_key!=null?input.event_key:''))).trim();
  if(!eventId)eventId=resolvePackCopy(pack,'event_default')||'';
  var addonIds=splitIds(input.addon_ids).filter(function(id){if(!ADDONS[id]){errors.push('unknown addon '+id);return false}return true});
  var maxCards=input.max_cards==null||input.max_cards===''?DEFAULT_MAX_CARDS:Number(input.max_cards);
  if(!isFinite(maxCards)||maxCards<1||Math.floor(maxCards)!==maxCards){errors.push('max_cards must be a positive integer');maxCards=DEFAULT_MAX_CARDS}
  var streamKey=input.stream_key==null?'':String(input.stream_key);
  if(streamKey&&!isStreamKey(streamKey)){errors.push('stream_key must be 32 lowercase hex characters');streamKey=''}
  var stream=input.stream_url==null?'':String(input.stream_url).trim();
  if(stream&&!normalizeStreamUrl(stream)){errors.push('stream_url must be http(s)');stream=''}
  else stream=normalizeStreamUrl(stream);
  var tok=input.admin_token==null?'':String(input.admin_token).toLowerCase();
  if(tok&&!/^[0-9a-f]{32}$/.test(tok)){errors.push('admin_token must be a 32-hex card admin token');tok=''}
  var controls=Object.assign({skip_to_finale:!!tok,organizer_password_scope:'event_setup_only'},input.admin_controls||{});
  controls.skip_to_finale=!!tok&&controls.skip_to_finale!==false;
  return {
    event_id:eventId,
    event_key:eventId,
    pack_id:packId,
    addon_ids:addonIds,
    max_cards:maxCards,
    stream_url:stream,
    stream_key:streamKey,
    admin_token:tok,
    admin_controls:controls,
    valid:errors.length===0,
    errors:errors
  };
}
function exceedsMaxCards(cfg,n){return Number(n)>(cfg&&cfg.max_cards||DEFAULT_MAX_CARDS)}

/* Resolve from URL (query + hash), saved generator state, and BOARD_CONFIG.
   Stream precedence preserved: ?stream= (query) > #stream= (hash) > localStorage > BOARD_CONFIG.radioStreamUrl > explicit input. */
function resolveEventConfig(input,env){
  input=input||{};env=env||{};
  var loc=env.location||(typeof location!=='undefined'?location:null);
  var search='',hash='';
  if(loc){search=String(loc.search||'').replace(/^\?/,'');hash=String(loc.hash||'').replace(/^#/,'')}
  var qs=null;try{qs=new URLSearchParams(search)}catch(e){qs=null}
  function q(k){var v=qs?qs.get(k):null;if(v!=null&&v!=='')return v;var h=paramFrom(hash,'&',k);return h||''}
  var merged={};
  Object.keys(input).forEach(function(k){merged[k]=input[k]});
  var ev=q('event_id')||q('event')||q('e');if(ev)merged.event_id=ev;
  var pk=q('pack_id')||q('pack');if(pk)merged.pack_id=pk;
  var ad=q('addons')||q('addon_ids');if(ad)merged.addon_ids=ad;
  var mc=q('max_cards');if(mc)merged.max_cards=mc;
  var at=q('at');if(at)merged.admin_token=at;
  var sk=streamLinkKey(loc,false);if(sk)merged.stream_key=sk;
  var cfg=createEventConfig(merged);
  var fromLink=normalizeStreamUrl(q('stream'));
  function radioStore(){
   var actual=typeof localStorage!=='undefined'?localStorage:null;
   var chosen=env.localStorage||actual;
   if(chosen&&(!env.localStorage||env.localStorage===actual)&&root.XLBStorage)return root.XLBStorage.local;
   return chosen;
  }
  var saved='';try{var ls=radioStore();saved=ls?normalizeStreamUrl(ls.getItem(RADIO_LS_KEY)||''):''}catch(e){}
  var board='';try{var bc=env.boardConfig||(typeof BOARD_CONFIG!=='undefined'?BOARD_CONFIG:null);board=bc&&bc.radioStreamUrl?normalizeStreamUrl(bc.radioStreamUrl):''}catch(e){}
  var stream=fromLink||saved||board||cfg.stream_url||'';
  if(fromLink){try{var ls2=radioStore();if(ls2)ls2.setItem(RADIO_LS_KEY,fromLink)}catch(e){}}
  cfg.stream_url=stream;
  cfg.stream_source=fromLink?'link':saved?'saved':board?'board_config':(cfg.stream_url?'event_config':'');
  return cfg;
}
function activePackId(env){return resolveEventConfig({},env).pack_id}


var RADIO_COPY_DEFAULTS={
 radioPrefix:'Bingo Radio',
 radioStationName:'Bingo Radio',
 radioIdleArtist:'Live DJ',
 radioSpotTitle:'Live',
 radioSpotArtist:'',
 radioArtwork:'radio-artwork-512.png'
};
function radioText(v){return v==null?'':String(v).trim()}
function formatNowPlayingMetadata(nowPlaying,pack,baseHref){
 var p=typeof pack==='string'?getCardPack(pack):pack;
 var copy=p&&p.copy?p.copy:(p||{});
 function c(k){
   if(k==='radioSpotArtist'&&copy[k]==='')return '';
   return radioText(copy[k])||RADIO_COPY_DEFAULTS[k];
 }
 var n=nowPlaying||{},kind=n.now_playing_kind,t=radioText(n.now_playing_title),a=radioText(n.now_playing_artist);
 var prefix=c('radioPrefix'),title=prefix+': Live',artist=c('radioIdleArtist');
 if(kind==='song'&&t){title=prefix+': '+t;artist=a||c('radioIdleArtist')}
 else if(kind==='spot'){title=prefix+': '+(t||c('radioSpotTitle'));artist=a||c('radioSpotArtist')}
 var base=baseHref||(typeof window!=='undefined'&&window.location?window.location.href:(root.location&&root.location.href))||'http://localhost/';
 var artwork=c('radioArtwork');
 if(/^data:/i.test(artwork))artwork=RADIO_COPY_DEFAULTS.radioArtwork;
 var src=new URL(artwork,base).href;
 return {title:title,artist:artist,album:c('radioStationName'),artwork:[{src:src,sizes:'512x512',type:'image/png'}]};
}
function createMediaMetadataUpdater(env){
 var lastKey=null;
 return function update(nowPlaying,pack,baseHref){
   env=env||{};
   var nav=env.navigator||(typeof navigator!=='undefined'?navigator:null);
   var MM=env.MediaMetadata||(typeof MediaMetadata!=='undefined'?MediaMetadata:null);
   if(!nav||!nav.mediaSession||!MM)return false;
   try{
     var m=formatNowPlayingMetadata(nowPlaying,pack,baseHref);
     var key=JSON.stringify([m.title,m.artist,m.album,m.artwork[0].src]);
     if(key===lastKey)return false;
     nav.mediaSession.metadata=new MM(m);
     lastKey=key;
     return true;
   }catch(e){return false}
 };
}

var api={DEFAULT_PACK:DEFAULT_PACK,DEFAULT_MAX_CARDS:DEFAULT_MAX_CARDS,RADIO_LS_KEY:RADIO_LS_KEY,
  formatNowPlayingMetadata:formatNowPlayingMetadata,createMediaMetadataUpdater:createMediaMetadataUpdater,RADIO_COPY_DEFAULTS:RADIO_COPY_DEFAULTS,
  registerCardPack:registerCardPack,registerAddonPack:registerAddonPack,getCardPack:getCardPack,listCardPacks:listCardPacks,
  getAddonPack:getAddonPack,listAddonPacks:listAddonPacks,resolvePackCopy:resolvePackCopy,searchAddonPacks:searchAddonPacks,
  resolveItemPool:resolveItemPool,isWordItemIn:isWordItemIn,wordCountInPool:wordCountInPool,
  isStreamKey:isStreamKey,generateStreamKey:generateStreamKey,streamUrlWithKey:streamUrlWithKey,streamKeyExpiry:streamKeyExpiry,streamLinkKey:streamLinkKey,createStreamProbe:createStreamProbe,
  createEventConfig:createEventConfig,resolveEventConfig:resolveEventConfig,exceedsMaxCards:exceedsMaxCards,normalizeStreamUrl:normalizeStreamUrl,activePackId:activePackId};
root.CardPacks=api;
if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof globalThis!=='undefined'?globalThis:this);
