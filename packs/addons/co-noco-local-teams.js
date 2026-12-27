/* Add-on Item Pack: Colorado / Northern Colorado Local Teams. */
(function(root){
'use strict';
function range(a,b){var o=[];for(var i=a;i<=b;i++)o.push(String(i));return o}
var ADDON={
  id:"co-noco-local-teams",
  experience_ids:["christmas-lights-bingo"],
  name:"Colorado / Northern Colorado Local Teams",
  region:"Northern Colorado",
  metro_tags:["fort collins","loveland","greeley","denver","boulder","northern colorado","front range","colorado"],
  zip_codes:[].concat(range(80521,80528),range(80537,80538),["80550"],range(80631,80639),range(80202,80299),range(80301,80305)),
  zip_prefixes:["805","806","802","803","800","801","804"],
  keywords:["broncos","rams","csu","colorado","nfl","ncaa","sports","local teams"],
  items:["🏈 Broncos Decor","🏈 Bo Nix","🐏 CSU Ram","🦬 CU Buffs","🏒 Avalanche","🏀 Nuggets","⚾ Rockies"]
};
if(root.CardPacks&&root.CardPacks.registerAddonPack)root.CardPacks.registerAddonPack(ADDON);
if(typeof module!=='undefined'&&module.exports)module.exports=ADDON;
})(typeof globalThis!=='undefined'?globalThis:this);
