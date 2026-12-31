'use strict';
const B=require('../board.js');

function setMockBingos(store,event,test,count){
 const rows=store._rows,ek=B.eventKey(event);
 for(let i=rows.length-1;i>=0;i--){
  const r=rows[i];
  if(r.finaleFixture&&r.eventKey===ek&&!!r.test===!!test)rows.splice(i,1);
 }
 const base=rows.find(r=>r.eventKey===ek&&!!r.test===!!test)||rows.find(r=>r.eventKey===ek);
 if(!base)throw new Error('no board rows for '+event);
 for(let i=0;i<count;i++){
  rows.push(Object.assign({},base,{id:'FB'+String(i),team:'Bingo Team '+(i+1),test:!!test,needed:0,marked:5,locked:true,lockMs:Date.now()+i,finaleFixture:true}));
 }
}

async function unlockDemoFinale(p){
 await p.evaluate(()=>{
  const B=window.BingoBoard,c=window.__bingo.card;
  const test=/(?:^|[?#&])qtest=1(?:&|$)/.test(location.hash)||/(?:^|[?&])qtest=1(?:&|$)/.test(location.search);
  const all=JSON.parse(window.XLBStorage.local.getItem('xlb:board:demo')||'{}');
  const rows=all._all||(all._all=[]);
  const ek=B.eventKey(c.event);
  const base=rows.find(r=>r.eventKey===ek&&!!r.test===test);
  if(!base)throw new Error('no demo rows for '+c.event);
  for(let i=0;i<3;i++)rows.push(Object.assign({},base,{id:'FB'+i,team:'Bingo Team '+(i+1),needed:0,marked:5,locked:true,lockMs:Date.now()+i}));
  window.XLBStorage.local.setItem('xlb:board:demo',JSON.stringify(all));
  document.dispatchEvent(new Event('visibilitychange'));
 });
 await p.waitForFunction(()=>!document.getElementById('btnFinale').disabled,null,{timeout:5000});
}
module.exports={setMockBingos,unlockDemoFinale};
