'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert');
const root=path.join(__dirname,'..');
const flush=async()=>{for(let i=0;i<12;i++)await new Promise(r=>setImmediate(r))};

function env(initial='visible'){
  const listeners=new Set(),timers=new Map(),requests=[];
  let next=1,hold=false;
  const held=[];
  const document={
    visibilityState:initial,
    addEventListener(type,fn){if(type==='visibilitychange')listeners.add(fn)},
    removeEventListener(type,fn){if(type==='visibilitychange')listeners.delete(fn)},
    getElementById(){return null},querySelector(){return null}
  };
  const mem={};
  const ctx={
    console,document,URLSearchParams,URL,Promise,Date,Math,JSON,
    navigator:{onLine:true},
    localStorage:{getItem:k=>k in mem?mem[k]:null,setItem:(k,v)=>{mem[k]=String(v)},removeItem:k=>{delete mem[k]}},
    BOARD_CONFIG:{provider:'supabase',supabaseUrl:'https://battery-test.supabase.co',supabaseAnonKey:'test',mockUrl:''},
    setTimeout,clearTimeout,
    setInterval(fn,ms){const id=next++;timers.set(id,{fn,ms});return id},
    clearInterval(id){timers.delete(id)},
    addEventListener(){},removeEventListener(){},
    fetch(url){
      requests.push({url:String(url),hidden:document.visibilityState==='hidden'});
      const body=String(url).includes('/rest/v1/board?')?[]:{ok:true};
      const response={ok:true,status:200,text:async()=>JSON.stringify(body),json:async()=>body};
      if(hold)return new Promise(r=>held.push(()=>r(response)));
      return Promise.resolve(response);
    }
  };
  ctx.window=ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(root,'board.js'),'utf8'),ctx);
  const B=ctx.BingoBoard;
  return {
    B,ctx,document,listeners,timers,requests,
    start(kind,opts){
      if(kind==='card')return B.subscribeCardState({id:'BAT1',event:'Battery Event'},true,'a'.repeat(32),()=>{},opts);
      return B.subscribe('Battery Event',true,()=>{},opts);
    },
    vis(state){document.visibilityState=state;for(const fn of [...listeners])fn({type:'visibilitychange'})},
    async fire(){for(const t of [...timers.values()])t.fn();await flush()},
    hold(v){hold=v},
    release(){hold=false;while(held.length)held.shift()()}
  };
}

function keyframes(css){
  const out=[];
  const re=/@(?:-webkit-)?keyframes\s+([\w-]+)\s*\{/g;
  let m;
  while((m=re.exec(css))){
    let depth=1,i=re.lastIndex;
    for(;i<css.length&&depth;i++){if(css[i]==='{')depth++;else if(css[i]==='}')depth--}
    out.push({name:m[1],body:css.slice(re.lastIndex,i-1)});
    re.lastIndex=i;
  }
  return out;
}
function analyze(html){
  const css=[...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m=>m[1]).join('\n').replace(/\/\*[\s\S]*?\*\//g,'');
  const frames=keyframes(css);
  const infinite=new Set();
  for(const m of css.matchAll(/(?:^|[;{])\s*(?:-webkit-)?animation(?:-name|-iteration-count)?\s*:\s*([^;}]+)/g)){
    if(!/\binfinite\b/.test(m[1]))continue;
    for(const f of frames)if(new RegExp('(?:^|[\\s,])'+f.name+'(?:$|[\\s,])').test(m[1]))infinite.add(f.name);
  }
  const bad=frames.filter(f=>infinite.has(f.name)&&/(?:^|[;{\s])(?:-webkit-)?(?:box-shadow|filter|backdrop-filter)\s*:/.test(f.body)).map(f=>f.name);
  return {css,frames,infinite:[...infinite],bad};
}

module.exports=function register(test){
  test('battery: default card polling is 10 seconds and custom intervals still work',async()=>{
    const e=env();
    assert.equal(e.B.CARD_POLL_MS,10000);
    const a=e.start('card');
    assert.equal(a.intervalMs,10000);
    assert.deepEqual([...e.timers.values()].map(t=>t.ms),[10000]);
    a();
    const b=e.start('card',{intervalMs:150});
    assert.equal(b.intervalMs,150);
    assert.deepEqual([...e.timers.values()].map(t=>t.ms),[150]);
    b();await flush();
  });

  for(const kind of ['card','board']){
    test('battery: '+kind+' polling clears its timer while hidden and resumes immediately',async()=>{
      const e=env();
      const s=e.start(kind);await flush();
      assert.equal(e.requests.length,1);
      assert.equal(e.timers.size,1);
      assert.equal([...e.timers.values()][0].ms,kind==='card'?10000:60000);
      const stale=[...e.timers.values()][0].fn;
      e.vis('hidden');
      assert.equal(e.timers.size,0);
      stale();await s.refresh();await e.fire();
      assert.equal(e.requests.length,1);
      assert.equal(e.timers.size,0);
      e.vis('visible');
      assert.equal(e.requests.length,2,'visible must poll immediately');
      assert.equal(e.timers.size,1);
      await flush();
      e.vis('visible');await flush();
      assert.equal(e.requests.length,2,'duplicate visible event must not duplicate polling');
      assert.equal(e.timers.size,1);
      await e.fire();
      assert.equal(e.requests.length,3);
      s();
      assert.equal(e.timers.size,0);
      assert.equal(e.listeners.size,0);
      e.vis('hidden');e.vis('visible');await flush();
      assert.equal(e.requests.length,3);
    });

    test('battery: '+kind+' subscription started hidden waits until visible',async()=>{
      const e=env('hidden');
      const s=e.start(kind);await flush();
      assert.equal(e.requests.length,0);
      assert.equal(e.timers.size,0);
      assert.equal(e.listeners.size,1);
      e.vis('visible');await flush();
      assert.equal(e.requests.length,1);
      assert.equal(e.timers.size,1);
      e.vis('hidden');s();
      assert.equal(e.timers.size,0);
      assert.equal(e.listeners.size,0);
    });

    test('battery: '+kind+' resume refreshes after a request that was in flight when hidden',async()=>{
      const e=env();e.hold(true);
      const s=e.start(kind);await flush();
      assert.equal(e.requests.length,1);
      e.vis('hidden');e.vis('visible');
      e.release();await flush();
      assert.equal(e.requests.length,2);
      s();
    });
  }

  for(const file of ['index.html','leaderboard.html']){
    test('battery: '+file+' infinite keyframes do not animate box-shadow or filter',()=>{
      const html=fs.readFileSync(path.join(root,file),'utf8');
      const a=analyze(html);
      assert.deepEqual(a.bad,[]);
      for(const name of ['tw','vacTwinkle','nose','winp','oneaway'])assert(a.infinite.includes(name),'missing infinite animation '+name);
      for(const f of a.frames.filter(f=>a.infinite.includes(f.name))){
        const props=[...f.body.matchAll(/([-\w]+)\s*:/g)].map(m=>m[1]);
        for(const p of props)assert(['opacity','transform','-webkit-transform'].includes(p),f.name+' animates '+p);
      }
      assert(/body\.page-hidden,body\.page-hidden \*,[^{}]*body\.page-hidden \*::before,body\.page-hidden \*::after\{animation-play-state:paused!important\}/.test(a.css),'hidden animation pause rule');
      const board=fs.readFileSync(path.join(root,'board.css'),'utf8');
      assert(board.includes('body.page-hidden *::before'),'board.css pause rule');
      const bad=analyze('<style>.x{animation:bad 1s infinite}@keyframes bad{to{box-shadow:none;filter:brightness(2)}}</style>');
      assert.deepEqual(bad.bad,['bad'],'static checker detects expensive animations');
    });
  }
};
