
'use strict';
const B=require('../board.js');
const CP=require('../packs/card-packs.js');
require('../packs/christmas-lights-bingo.js');
module.exports=async function(report){
  const ok=(n,c,e)=>report(n,!!c,c?undefined:e);
  try{
    const g=B.gameStartedFromStatus;
    ok('no status row means started (legacy / no admin card)',g(null)===true&&g(undefined)===true);
    ok('legacy row without gate is started',g({start_gate_enabled:false,game_started_at:null,game_started:true})===true);
    ok('gated and not started is waiting',g({start_gate_enabled:true,game_started_at:null,game_started:false})===false);
    ok('gated and started is started',g({start_gate_enabled:true,game_started_at:'2026-12-28T20:00:00Z',game_started:true})===true);
    ok('derives from columns when game_started is absent',g({start_gate_enabled:true,game_started_at:null})===false&&g({start_gate_enabled:true,game_started_at:'x'})===true);
    ok('row with only now-playing columns is started',g({now_playing_kind:'song'})===true);

    const s=B.makeStore();
    const ev='Starting Gun Unit Christmas Lights';
    const wt=(n)=>n.repeat(32).slice(0,32);
    const cards=[
      {id:'SGU01',team:'Unit A',goal:'line',theme:'sweater',needed:5,marked:1,free:true,items:Array.from({length:24},(_,i)=>'Item '+(i+1)),wt:wt('a'),wtTest:wt('b')},
      {id:'SGU02',team:'Unit Host',goal:'line',theme:'sweater',needed:5,marked:1,free:true,items:Array.from({length:24},(_,i)=>'Host '+(i+1)),wt:wt('c'),wtTest:wt('d')}
    ];
    const AT='1'.repeat(32),ATT='2'.repeat(32);
    let r=s.register({event:ev,adminCardId:'SGU02',adminToken:AT,adminTokenTest:ATT,startGate:true,cards});
    ok('register gated event',r.ok,JSON.stringify(r));
    let rows=s.controlStatus(ev,true);
    ok('gated registration exposes start columns: gated, not started, seq 0, no request id',rows.length===1&&rows[0].start_gate_enabled===true&&rows[0].game_started===false&&rows[0].start_seq===0&&rows[0].start_request_id===null,JSON.stringify(rows));
    const marks=B.defaultCellMarks(true);marks[0]=true;
    const sync={id:'SGU01',event:ev,team:'Unit A',goal:'line',test:true,deviceId:'dev_unit1',cellMarks:marks,cellTs:marks.map(()=>Date.now())};
    r=s.sync(sync,wt('b'));
    ok('sync_card mark rejected before start with game_not_started',!r.ok&&r.error==='game_not_started',JSON.stringify(r));
    r=s.upsert({id:'SGU01',event:ev,team:'Unit A',goal:'line',needed:4,marked:2,locked:false,updatedMs:Date.now(),test:true},wt('b'));
    ok('report_card rejected before start',!r.ok&&r.error==='game_not_started',JSON.stringify(r));
    r=s.cardContents(ev,'SGU01',true,wt('b'));
    ok('get_card_contents returns started:false before start',r.ok&&r.data.started===false,JSON.stringify(r));
    r=s.cardContents(ev,'SGU01',true,wt('c'));
    ok('get_card_contents rejects another card token',!r.ok,JSON.stringify(r));
    r=s.triggerStart(ev,'SGU02',true,'3'.repeat(32));
    ok('trigger_game_start wrong token denied',!r.ok&&r.status===401,JSON.stringify(r));
    r=s.triggerStart(ev,'SGU01',true,wt('b'));
    ok('trigger_game_start non-admin card denied',!r.ok,JSON.stringify(r));
    r=s.triggerStart(ev,'SGU02',true,ATT,'dev_host');
    const ek=B.eventKey(ev);
    ok('trigger_game_start succeeds with start_request_id <event_key>:test:start:<seq>',r.ok&&r.data.started&&!r.data.already_started&&r.data.start_seq===1&&r.data.start_request_id===ek+':test:start:1',JSON.stringify(r));
    r=s.triggerStart(ev,'SGU02',true,ATT);
    ok('second trigger returns already_started',r.ok&&r.data.already_started===true&&r.data.start_seq===1,JSON.stringify(r));
    rows=s.controlStatus(ev,true);
    ok('status shows started with request id',rows[0].game_started===true&&rows[0].start_request_id===ek+':test:start:1',JSON.stringify(rows));
    ok('live row of same event stays unstarted (separate test flag)',s.controlStatus(ev,false)[0].game_started===false);
    r=s.sync(sync,wt('b'));
    ok('mark write succeeds after start',r.ok,JSON.stringify(r));
    r=s.cardContents(ev,'SGU01',true,wt('b'));
    ok('contents returned after start match registration items',r.ok&&r.data.started===true&&JSON.stringify(r.data.items)===JSON.stringify(cards[0].items),JSON.stringify(r));
    r=s.register({event:ev,adminCardId:'SGU02',adminToken:AT,adminTokenTest:ATT,cards});
    ok('registration without startGate stays ungated (legacy clients)',r.ok&&s.controlStatus(ev,true)[0].game_started===true&&s.controlStatus(ev,true)[0].start_gate_enabled===false);
    r=s.sync(sync,wt('b'));
    ok('ungated event accepts marks immediately',r.ok,JSON.stringify(r));

    const pack=CP.getCardPack('christmas-lights-bingo');
    ok('pack copy has waiting_title and waiting_body',/Waiting for the starting gun/.test(CP.resolvePackCopy(pack,'waiting_title'))&&CP.resolvePackCopy(pack,'waiting_body').length>10,CP.resolvePackCopy(pack,'waiting_title'));

    const vm=require('vm'),fs=require('fs'),path=require('path');
    const src=fs.readFileSync(path.join(__dirname,'..','app.js'),'utf8');
    const part=src.slice(src.indexOf('// =============== Starting gun (v0.2)'),src.indexOf('// ---- Admin card: Start the Game ----'));
    function harness(copy,admin){
      const els={};
      const el=k=>{if(!els[k]){const set=new Set();els[k]={offsetWidth:300,offsetHeight:300,offsetLeft:0,offsetTop:0,style:{},textContent:'',
        classList:{toggle(c,v){if(v)set.add(c);else set.delete(c)},add(c){set.add(c)},remove(c){set.delete(c)},contains(c){return set.has(c)}}}};return els[k]};
      const store={},card={id:'X',event:'E'};
      const ctx={C:card,S:{},BingoBoard:B,$:el,pc:k=>copy[k]||'',lsGet:(k,d)=>store[k]||d,lsSet:(k,v)=>{store[k]=v},
        qTestMode:()=>true,adminCardEligible:()=>!!admin,render(){},renderStartButton(){},
        queueBoardReport(){ctx.reports++},boardWriteKey(){return ''},setTimeout(){},reports:0};
      vm.createContext(ctx);vm.runInContext(part.replace('function startGunApplies()','function startGunAppliesUnused()'),ctx);
      ctx.startGunApplies=()=>true;
      vm.runInContext('startGun.card=C',ctx);
      return {ctx,el};
    }
    const h=harness({},false);
    h.ctx.applyStartStatus({start_gate_enabled:true,game_started:false});
    ok('waiting copy falls back to generic defaults',h.el('#startWaitTitle').textContent==='🏁 Waiting for the starting gun…'&&h.ctx.waitingPanelShown());
    const themed=harness({waiting_title:'Themed wait',waiting_body:'Themed body'},false);
    themed.ctx.applyStartStatus(null);
    ok('legacy event reveals with no animation',!themed.ctx.waitingPanelShown()&&!themed.el('#board').classList.contains('gun-reveal'));
    themed.ctx.applyStartStatus({start_gate_enabled:true,game_started:false});
    ok('waiting panel uses pack copy',themed.el('#startWaitTitle').textContent==='Themed wait'&&themed.el('#startWaitBody').textContent==='Themed body');
    themed.ctx.applyStartStatus({now_playing_kind:'song',now_playing_title:'Song'});
    ok('metadata-only response does not reveal a waiting card',themed.ctx.waitingPanelShown());
    themed.ctx.applyStartStatus({start_gate_enabled:true,game_started:true,game_started_at:'2026-12-28T20:00:00Z'});
    ok('transition to started reveals grid with animation and reports once',!themed.ctx.waitingPanelShown()&&themed.el('#board').classList.contains('gun-reveal')&&themed.ctx.reports===1);
    ok('pack has Start helper copy and started-at copy',CP.resolvePackCopy(pack,'start_hint')==='Reveals every card at once. Confirm required.'&&CP.resolvePackCopy(pack,'started_at_hint',{time:'21:04'})==='Started at 21:04');
    const fallback=harness({},true);
    ok('Start helper copy has a generic default',fallback.ctx.startCopy('start_hint')==='Reveals every card at once. Confirm required.'&&fallback.ctx.startCopy('started_at_hint').includes('{time}'));
    const adm=harness({},true);adm.ctx.applyStartStatus({start_gate_enabled:true,game_started:false});
    ok('admin card shows the waiting panel and cannot mark before start',adm.ctx.waitingPanelShown()&&adm.ctx.marksBlockedByStart());
  }catch(e){ok('starting gun unit completed',false,e&&e.stack||String(e))}
};

if(require.main===module){let f=0,n=0;module.exports((name,pass,err)=>{n++;if(!pass)f++;console.log((pass?'PASS ':'FAIL ')+name+(err?' — '+err:''))}).then(()=>{console.log('starting gun unit '+n+': '+(n-f)+' passed, '+f+' failed');process.exitCode=f?1:0})}
