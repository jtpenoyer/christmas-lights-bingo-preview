#!/usr/bin/env node
/* Local stand-in of the Supabase REST surface used by the leaderboard.
   Enforces the same write rules as board.js (registration, hashed-or-raw
   token, no token in reads). Password checks are skipped here; the live
   database is what enforces the generator password. */
'use strict';
const http=require('http');
const path=require('path');
const B=require(path.join(__dirname,'..','board.js'));

function readBody(req){return new Promise(resolve=>{let raw='';req.on('data',c=>raw+=c);req.on('end',()=>resolve(raw))})}

function createBoardMock(opts){
  const store=B.makeStore();
  const streamKeys={};
  const port=(opts&&opts.port)||0;
  const server=http.createServer((req,res)=>{
    const url=new URL(req.url,'http://127.0.0.1');
    const send=(code,body,type)=>{res.writeHead(code,{'Content-Type':type||'application/json','Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Authorization,Content-Type,apikey,Prefer'});res.end(typeof body==='string'?body:JSON.stringify(body))};
    if(req.method==='OPTIONS')return send(204,'');
    if(req.method==='POST'&&url.pathname.startsWith('/rest/v1/rpc/')){
      const name=url.pathname.slice('/rest/v1/rpc/'.length);
      readBody(req).then(raw=>{
        try{
          const body=JSON.parse(raw||'{}');
          if(name==='report_card'){
            const r=store.upsert(body.payload,body.wt||body.wk);
            if(!r.ok)return send(r.status||400,{message:r.error||'rejected'});
            return send(204,'');
          }
          if(name==='sync_card'){
            const r=store.sync(body.payload,body.wt||body.wk);
            if(!r.ok)return send(r.status||400,{message:r.error||'rejected',code:r.code});
            return send(200,r.data);
          }
          if(name==='read_card_state'){
            const r=store.readState(body.p_event||body.event||'',body.p_card_id||body.card_id||'',!!(body.p_test!=null?body.p_test:body.test),body.wt||body.wk,body.p_device_id||body.device_id||null);
            if(!r.ok)return send(r.status||400,{message:r.error||'rejected'});
            return send(200,r.data);
          }
          if(name==='claim_primary'){
            const r=store.claimPrimary(body.p_event||body.event||'',body.p_card_id||body.card_id||'',!!(body.p_test!=null?body.p_test:body.test),body.p_device_id||body.device_id||'',body.wt||body.wk);
            if(!r.ok)return send(r.status||400,{message:r.error||'rejected'});
            return send(200,r.data);
          }
          if(name==='register_cards'){
            const r=store.register(body.p_payload||body.payload||{});
            if(!r.ok)return send(r.status||400,{message:r.error||'rejected'});
            return send(200,JSON.stringify(r.count||0),'application/json');
          }
          if(name==='event_card_count'){
            return send(200,JSON.stringify(store.eventCardCount(body.p_event||body.event||'')),'application/json');
          }
          if(name==='verify_admin'){
            return send(200,'true','application/json');
          }
          if(name==='wipe_event'){
            const r=store.wipeEvent(body.p_event||body.event);
            return send(200,JSON.stringify(r.removed||0),'application/json');
          }
          if(name==='wipe_all'){
            const r=store.wipeAll();
            return send(200,JSON.stringify(r.removed||0),'application/json');
          }
          if(name==='register_stream_key'||name==='rotate_stream_key'||name==='validate_stream_key'){
            let sr;
            if(name==='register_stream_key')sr=B.localStreamKeys.register(body,streamKeys);
            else if(name==='validate_stream_key')sr={ok:true,status:200,data:B.localStreamKeys.validate(body.p_key,streamKeys)};
            else return send(401,JSON.stringify({code:'42501',details:null,hint:null,message:'permission denied for function rotate_stream_key'}),'application/json');
            if(!sr.ok)return send(sr.status||400,{message:sr.error||'rejected'});
            return send(200,JSON.stringify(sr.data),'application/json');
          }
          if(name==='trigger_skip_to_finale'){
            const r=store.triggerSkip(body.p_event||'',body.p_card_id||'',!!body.p_test,body.p_admin_token||'',body.p_device_id||null);
            if(!r.ok)return send(r.status||401,{message:r.error||'not authorized',code:r.code||'42501'});
            return send(200,r.data);
          }
          if(name==='trigger_game_start'){
            const r=store.triggerStart(body.p_event||'',body.p_card_id||'',!!body.p_test,body.p_admin_token||'',body.p_device_id||null);
            if(!r.ok)return send(r.status||401,{message:r.error||'not authorized',code:'42501'});
            return send(200,r.data);
          }
          if(name==='get_card_contents'){
            const r=store.cardContents(body.p_event||'',body.p_card_id||'',!!body.p_test,body.wt||'');
            if(!r.ok)return send(r.status||401,{message:r.error||'rejected',code:'42501'});
            return send(200,r.data);
          }
          if(name==='reset_card'){
            const r=store.reset(body.p_payload||body.payload||{},body.p_org_key,body.p_pw);
            if(!r.ok)return send(r.status||400,{message:r.error||'rejected'});
            return send(204,'');
          }
          return send(404,{message:'not found'});
        }catch(e){send(400,{message:String(e&&e.message||e)})}
      });
      return;
    }
    if(req.method==='GET'&&url.pathname==='/rest/v1/board'){
      let event=null,test=false;
      url.searchParams.forEach((v,k)=>{
        if(k==='event')event=String(v).replace(/^eq\./,'');
        if(k==='test')test=String(v).replace(/^eq\./,'')==='true';
      });
      if(event&&event.indexOf('eq.')===0)event=event.slice(3);
      const rows=store.list(event,test).map(r=>({
        card_id:r.id,event:r.event,event_key:r.eventKey,team:r.team,goal:r.goal,
        needed:r.needed,marked:r.marked,locked:r.locked,lock_ms:r.lockMs,
        updated_ms:r.updatedMs,theme:r.theme,test:!!r.test,received_at:r.receivedAt||null,
        free:r.free!==false,cell_marks:r.cellMarks||[],items:r.locked?(r.items||null):null
      }));
      const blob=JSON.stringify(rows);
      if(/"wt"|wt_hash|org_key_hash|primary_device_id|trivia_device_id/.test(blob))return send(500,{message:'private field leaked'});
      return send(200,rows);
    }
    if(req.method==='GET'&&url.pathname==='/rest/v1/event_control_status'){
      let event=null,test=null;
      url.searchParams.forEach((v,k)=>{
        if(k==='event')event=String(v).replace(/^eq\./,'');
        if(k==='test')test=String(v).replace(/^eq\./,'')==='true';
      });
      const rows=store.controlStatus(event,test);
      const blob=JSON.stringify(rows);
      const cols=Object.keys(rows[0]||{}).sort().join(',');
      if(rows.length&&cols!=='bingo_count,event,event_key,game_started,game_started_at,request_id,skip_finale_ack,skip_to_finale,skip_to_finale_at,skip_to_finale_seq,start_gate_enabled,start_request_id,start_seq,test,triggered_at,updated_at')return send(500,{message:'unexpected status columns '+cols});
      let ekey=null;url.searchParams.forEach((v,k)=>{if(k==='event_key')ekey=String(v).replace(/^eq\./,'')});
      const out=ekey?store.controls().filter(c=>c.eventKey===ekey&&(test==null||!!c.test===test)).map(c=>store.controlStatus(null,null).find(x=>x.event_key===c.eventKey&&x.test===!!c.test)).filter(Boolean):rows;
      if(/admin_token_hash|admin_card_id|triggered_by/.test(blob))return send(500,{message:'private field leaked'});
      return send(200,out);
    }
    if(req.method==='GET'&&url.pathname==='/rest/v1/event_controls'){
      return send(401,{message:'permission denied for table event_controls'});
    }
    send(404,{message:'not found'});
  });
  return new Promise(resolve=>{
    server.listen(port,'127.0.0.1',()=>{
      const addr=server.address();
      resolve({server,streamKeys,port:addr.port,url:'http://127.0.0.1:'+addr.port,store,close:()=>new Promise(r=>server.close(r))});
    });
  });
}

if(require.main===module){
  createBoardMock({port:process.env.PORT||8787}).then(m=>{
    console.log('board mock listening on',m.url);
  });
}

module.exports=createBoardMock;
