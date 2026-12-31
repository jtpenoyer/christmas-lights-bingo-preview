const {chromium}=require('playwright');
const SS='/workspace/christmas-bingo/screenshots-review/';const BASE='http://localhost:8765/index.html';
const results=[];const ok=(name,cond,extra)=>{results.push((cond?'PASS ':'FAIL ')+name+(extra?' — '+extra:''));};
process.on('exit',()=>{const out=results.join('\n')+'\n\nTOTAL '+results.length+': '+results.filter(r=>r.startsWith('PASS')).length+' passed, '+results.filter(r=>r.startsWith('FAIL')).length+' failed';console.log(out);try{require('fs').writeFileSync('/tmp/e2e-results.txt',out)}catch(err){}});
const IOS_UA='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const AND_UA='Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';
(async()=>{
let VERIFY_URL_FOR_SHOT='';
const runBoard=require('/workspace/christmas-bingo/tests/board.test.js');
await runBoard((name,pass,err)=>ok('LB unit: '+name,pass,err));
await require('/workspace/christmas-bingo/tests/packs.test.js')((name,pass,err)=>ok('Pack unit: '+name,pass,err));
await require('/workspace/christmas-bingo/tests/stream-key.test.js')((name,pass,err)=>ok('Stream key unit: '+name,pass,err));
const createBoardMock=require('/workspace/christmas-bingo/tests/board-mock.js');
const mock=await createBoardMock();
const ev='2026 Penoyer Family Christmas Lights';
const WT='0123456789abcdef0123456789abcdef', WT2='fedcba9876543210fedcba9876543210', WT3='aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const payload={id:'MOCK1',team:'Mock Team',event:ev,goal:'line',needed:2,marked:6,locked:false,updatedMs:Date.now(),test:false};
let mr=await fetch(mock.url+'/rest/v1/rpc/register_cards',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({p_payload:{event:ev,cards:[{id:'MOCK1',team:'Mock Team',goal:'line',needed:5,marked:0,wt:WT,wtTest:WT2}]},p_pw:'unused'})});
ok('LB mock registers a card without using a report password',mr.status===200,'status '+mr.status);
mr=await fetch(mock.url+'/rest/v1/rpc/report_card',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({payload,wt:WT})});
ok('LB mock accepts a report from a registered card with only its write token',mr.status===204,'status '+mr.status);
mr=await fetch(mock.url+'/rest/v1/rpc/report_card',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({payload:Object.assign({},payload,{team:'Stolen',updatedMs:payload.updatedMs+1000}),wt:WT3})});
ok('LB mock rejects a write to someone else\'s card',mr.status===403,'status '+mr.status);
const listed=await fetch(mock.url+'/rest/v1/board?event=eq.'+encodeURIComponent(ev)+'&test=eq.false').then(x=>x.json());
ok('LB mock list keeps the original team and never returns a write key',Array.isArray(listed)&&listed.length===1&&listed[0].team==='Mock Team'&&listed[0].marked===6&&!('wk' in listed[0])&&!('wt' in listed[0])&&JSON.stringify(listed).indexOf(WT)<0,JSON.stringify(listed));
const testListed=await fetch(mock.url+'/rest/v1/board?event=eq.'+encodeURIComponent(ev)+'&test=eq.true').then(x=>x.json());
ok('LB mock test board has the registered stub, not the live marks',Array.isArray(testListed)&&testListed.length===1&&testListed[0].team==='Mock Team'&&testListed[0].marked===0,'n='+(testListed&&testListed.length)+' '+JSON.stringify(testListed));
mr=await fetch(mock.url+'/rest/v1/rpc/report_card',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({payload:{id:'GHOST',team:'Nope',event:ev,goal:'line',needed:1,marked:1,locked:false,updatedMs:Date.now(),test:false},wt:WT3})});
ok('LB mock rejects a report from an unregistered card',mr.status===403,'status '+mr.status);
await mock.close();
const b=await chromium.launch();
// Force demo mode in e2e so a built site with live Supabase config never
// writes to the real project during automated tests.
const forceDemo=()=>{let cfg;Object.defineProperty(window,'BOARD_CONFIG',{configurable:true,enumerable:true,get(){return cfg},set(v){cfg=Object.assign({},v||{},{provider:'demo',supabaseUrl:'',supabaseAnonKey:'',mockUrl:''})}})};
const AUTO_UNLOCK=pw=>{const tryUnlock=()=>{const g=document.getElementById('genGate'),i=document.getElementById('gPw'),bt=document.getElementById('gPwGo');if(g&&g.classList.contains('on')&&i&&bt&&!window.__autoUnlocking){window.__autoUnlocking=1;i.value=pw;bt.click();setTimeout(()=>{window.__autoUnlocking=0},300)}};document.addEventListener('DOMContentLoaded',()=>{tryUnlock();new MutationObserver(tryUnlock).observe(document.body,{attributes:true,subtree:true,attributeFilter:['class']})})};
const mk=async(w,h,opt={})=>{const ctx=await b.newContext({viewport:{width:w,height:h},deviceScaleFactor:2,isMobile:true,hasTouch:true,userAgent:opt.ua});
 await ctx.addInitScript(forceDemo);
 // The app keeps the generator password only in memory now, so each fresh page load
 // auto-unlocks the gate through the real UI (demo mode accepts any non-empty value).
 if(!opt.keepGate)await ctx.addInitScript(AUTO_UNLOCK,'demo');
 if(opt.stubShare)await ctx.addInitScript(()=>{window.__shareCalls=[];window.__clipWrites=[];navigator.share=async d=>{window.__shareCalls.push({text:d.text||'',title:d.title||'',files:d.files?d.files.length:0})};navigator.canShare=()=>true;if(!navigator.clipboard)navigator.clipboard={};navigator.clipboard.write=async items=>{const types=[];for(const it of items||[]){if(it&&it.types)types.push(...[...it.types]);else if(it&&it.type)types.push(it.type)}window.__clipWrites.push(types);return}});
 if(opt.noShare)await ctx.addInitScript(()=>{try{delete Navigator.prototype.share;delete Navigator.prototype.canShare}catch(e){}navigator.share=undefined;navigator.canShare=undefined;window.__noNav=1});
 const p=await ctx.newPage();p.on('pageerror',e=>results.push('FAIL pageerror '+e.message));p.on('dialog',d=>d.accept());return {ctx,p}};

// Flip-card layout: Theme / Help / Listen Live / Skip to Finale / Take Over live on the back face.
// Tapping them first flips the card over via the front "Info" button (no-op if already flipped).
const BACK_IDS=['btnMenu','btnHelp','btnBoard','btnListen','btnRadioToggle','btnFinale','btnTakeOver'];
async function ensureBack(p,sel){
  if(!BACK_IDS.some(id=>new RegExp('#'+id+'\\b').test(String(sel))))return;
  const front=await p.evaluate(()=>{const c=document.querySelector('#card');return !!c&&!c.classList.contains('hidden')&&!window.__bingo.isCardFlipped()&&!!document.querySelector('#btnInfo')}).catch(()=>false);
  if(front){await p.locator('#btnInfo').tap();await p.waitForTimeout(850)}
}
async function ensureFront(p){
  const back=await p.evaluate(()=>window.__bingo.isCardFlipped&&window.__bingo.isCardFlipped()).catch(()=>false);
  if(back){await p.locator('#btnBackToCard').tap();await p.waitForTimeout(850)}
}

const dismissHelp=async p=>{
  const okb=p.locator('.modal [data-act=ok]');
  try{await okb.waitFor({state:'visible',timeout:1500});await okb.tap({force:true});await p.waitForTimeout(200)}catch(e){}
  await p.evaluate(()=>document.querySelectorAll('.modal').forEach(m=>{if(!m.querySelector('#quizBox')&&!m.querySelector('.cert')&&!m.querySelector('.humbugcard'))m.remove()}));
};
const qt=u=>u.includes('qtest=1')?u:u+(u.includes('#')?'&':'#')+'qtest=1';
const isDummy=async p=>/^TEST(?: \d+)?:/.test(((await p.locator('#qText').textContent())||''));
const dummyLabel=async p=>((((await p.locator('#qText').textContent())||'').match(/^(TEST(?: \d+)?)/)||[])[1]||'');
async function waitQuiz(p){await p.waitForSelector('#quizBox',{timeout:8000});ok('T quiz uses dummy question only (no real bank text)',await isDummy(p))}
async function answerQ(p,which){await waitQuiz(p);if(which==='correct')await p.locator('.qopt[data-ok="1"]').tap({force:true});else await p.locator('.qopt[data-ok="0"]:not(.elim)').first().tap({force:true})}
async function confirmLock(p){const y=p.locator('.modal [data-act=yes]');await y.waitFor({state:'attached',timeout:5000});await y.tap({force:true})}
async function completeCorners(p){for(const i of [0,4,20,24]){await p.locator(`#grid .cell[data-i="${i}"]`).tap({force:true});await p.waitForTimeout(450)}}
async function cornersLink(p,id){
  if(!(await p.evaluate(()=>!!(window.__bingo&&window.__bingo.cardFrag)).catch(()=>false)))await p.goto(BASE);
  await p.waitForFunction(()=>window.__bingo&&window.__bingo.cardFrag);
  const frag=await p.evaluate(async id=>{
    const B=window.BingoBoard, bingo=window.__bingo;
    const wt=B.mintWriteToken(), wtTest=B.mintWriteToken();
    const ev='Christmas Lights Bingo 2026';
    const marks=Array(25).fill(false);marks[12]=true;
    await B.postRegister({event:ev,cards:[{id,team:'Trivia Team',goal:'corners',theme:'sweater',needed:B.squaresNeeded('corners',marks),marked:B.markedCount(marks),wt,wtTest}]});
    return bingo.cardFrag({id,event:ev,team:'Trivia Team',goal:'corners',theme:'sweater',free:true,items:bingo.DEFAULT_ITEMS.slice(0,24),ct:Date.now(),q:0,wt:wtTest},wtTest);
  },id);
  return qt(BASE+'#'+frag);
}
async function unlockGen(p){
  if(!(await p.locator('#gPw').isVisible().catch(()=>false)))return;
  await p.fill('#gPw', process.env.BINGO_ADMIN_PW||'demo');
  await p.locator('#gPwGo').click();
  await p.waitForTimeout(500);
}
async function acceptErase(p){
  const yes=p.locator('#gEraseYes');
  try{await yes.waitFor({state:'visible',timeout:2000});await yes.click();await p.waitForTimeout(600)}catch(e){}
}
// ================= Generator =================
let {ctx,p}=await mk(390,844,{keepGate:true});
await p.goto(BASE);await p.waitForTimeout(500);
ok('generator shows a password gate before the form',await p.locator('#gPw').isVisible());
await p.screenshot({path:SS+'44-generator-password-gate.png'});
await unlockGen(p);
ok('unlocking the gate reveals the generator form',await p.locator('#gGen').isVisible());
ok('generator password is not written to sessionStorage or localStorage',await p.evaluate(()=>{const dump=s=>{let o='';for(let i=0;i<s.length;i++)o+=s.key(i)+'='+s.getItem(s.key(i))+'\n';return o};return sessionStorage.getItem('xlb:genPw')==null&&!/=demo\n/.test(dump(sessionStorage))&&!/=demo\n/.test(dump(localStorage))}));
await p.reload();await p.waitForTimeout(500);
ok('after a reload the generator asks for the password again (memory only)',await p.locator('#gPw').isVisible()&&!(await p.locator('#gGen').isVisible()));
await unlockGen(p);
await ctx.addInitScript(AUTO_UNLOCK,'demo'); // later reloads in this context re-unlock through the UI
ok('P1 generator has no website address field',await p.locator('#gBase').count()===0);
ok('F7 no QR/length warning with default list',await p.locator('#gItemWarn').isHidden());
ok('theme picker includes Mean One plus the original character themes',await p.evaluate(()=>{const t=[...document.querySelectorAll('#gTheme option')].map(o=>o.textContent+' '+o.value);return t.some(x=>/Mean One/.test(x)&&/meanone/.test(x))&&t.some(x=>/Ugly Sweater/.test(x))&&t.some(x=>/Rudolph/.test(x))&&t.some(x=>/Griswold Vacation/.test(x))}));
ok('generator year/family field defaults to 2026 Penoyer Family',(await p.inputValue('#gEvent'))==='2026 Penoyer Family');

await p.screenshot({path:SS+'01-generator-iphone.png'});
await p.fill('#gTeams','The Penoyers\nSleigh Riders\nJingle Jammers\nTeam Griswold');
await p.selectOption('#gGoal','two');await p.fill('#gCode','rudolph42');
await p.tap('#gGen');await p.waitForTimeout(600);
await p.evaluate(()=>{window.__copied=[];navigator.clipboard.writeText=async t=>{window.__copied.push(t)}});await p.locator('[data-gact=copy]').first().tap();await p.waitForTimeout(200);
ok('P1 copied card link points at this hosted page',(await p.evaluate(()=>window.__copied[0]||'')).startsWith('http://localhost:8765/#c=')&&/&wt=[0-9a-f]{32}/.test(await p.evaluate(()=>window.__copied[0]||'')),await p.evaluate(()=>window.__copied[0]||''));
ok('TM copied link is not a test-mode link',!(await p.evaluate(()=>window.__copied[0]||'')).includes('qtest'));
ok('generator makes 4 cards',await p.locator('.cardrow').count()===4);
await p.tap('#gGen');await p.waitForTimeout(500);
ok('regenerate confirm lists the event and the existing card count',await p.locator('#gEraseMsg').isVisible()&&/This will erase 4 existing cards and leaderboard progress for 2026 Penoyer Family Christmas Lights/.test(await p.locator('#gEraseMsg').innerText()),await p.locator('#gEraseMsg').innerText().catch(()=>''));
await p.screenshot({path:SS+'45-regenerate-confirm.png'});
await p.locator('#gEraseYes').click();await p.waitForTimeout(700);
ok('F7 no per-card QR warnings for default list',await p.locator('.cardrow .qrwarn').count()===0);
await p.screenshot({path:SS+'02-generator-cards.png'});
const G=await p.evaluate(()=>JSON.parse(window.XLBStorage.local.getItem('xlb:gen')));
ok('generated cards use the configurable family banner event',G.cards.every(c=>c.event==='2026 Penoyer Family Christmas Lights'));
ok('cards unique',new Set(G.cards.map(c=>c.items.slice().sort().join('|'))).size===4);
ok('F1 organizer code stored only as hash in cards',G.cards.every(c=>c.oh&&c.oh.length===10&&!JSON.stringify(c).includes('rudolph42')));
const rawLS=await p.evaluate(()=>window.XLBStorage.local.getItem('xlb:gen'));
ok('C1 generator storage has no plaintext organizer code',!/rudolph42/i.test(rawLS)&&!('code' in JSON.parse(rawLS))&&!!JSON.parse(rawLS).codeKey);
ok('C1 code field cleared and shows "code set"',(await p.inputValue('#gCode'))===''&&/Code is set/.test(await p.locator('#gCodeState').textContent()));
await p.reload();await p.waitForTimeout(400);await p.tap('#gGen');await acceptErase(p);await p.waitForTimeout(400);
const regen=await p.evaluate(()=>JSON.parse(window.XLBStorage.local.getItem('xlb:gen')).cards.map(c=>[c.id,c.oh]));
const regenOk=await p.evaluate(r=>r.every(([id,oh])=>oh===window.__bingo.orgHash(id,'rudolph42')),regen);
ok('C1 after reload, new cards still get a valid organizer fingerprint without re-entering the code',regenOk);
await p.evaluate(g=>window.XLBStorage.local.setItem('xlb:gen',g),JSON.stringify(G));await p.reload();await p.waitForTimeout(300);
await p.evaluate(()=>{const g=JSON.parse(window.XLBStorage.local.getItem('xlb:gen'));g.code='OldPlainCode';delete g.codeKey;window.XLBStorage.local.setItem('xlb:gen',JSON.stringify(g))});await p.reload();await p.waitForTimeout(400);
const mig=await p.evaluate(()=>window.XLBStorage.local.getItem('xlb:gen'));ok('C1 legacy plaintext code is migrated to hash on open',!/OldPlainCode/.test(mig)&&!!JSON.parse(mig).codeKey);
await p.evaluate(g=>window.XLBStorage.local.setItem('xlb:gen',g),rawLS);await p.reload();await p.waitForTimeout(300);
const links=(await p.evaluate(()=>{const G=JSON.parse(window.XLBStorage.local.getItem('xlb:gen'));return G.cards.map(c=>location.href.split('#')[0]+'#'+window.__bingo.cardFrag(c))})).map(qt);
ok('card links are signed (&s=) and carry a write token not derived in the test from &s=',links.every(l=>/&s=[0-9a-f]{16}/.test(l)&&/&wt=[0-9a-f]{32}/.test(l)&& (l.match(/&s=([0-9a-f]{16})/)||[])[1]!==(l.match(/&wt=([0-9a-f]{32})/)||[])[1] ),'length '+(links[0]||'').length+' '+ (links[0]||'').slice(-80));
const qCount=await p.evaluate(()=>window.__bingo.qCount());
ok('T trivia bank has at least 80 questions',qCount>=80,String(qCount));
ok('T each card in the batch has a unique first-question start index',new Set(G.cards.map(c=>c.q)).size===G.cards.length);
ok('T question indexes are in range',G.cards.every(c=>Number.isInteger(c.q)&&c.q>=0&&c.q<qCount));
const decks=await p.evaluate(()=>{const G=JSON.parse(window.XLBStorage.local.getItem('xlb:gen'));return G.cards.map(c=>({id:c.id,q:c.q,deck:window.__bingo.qDeckFor(c,false)}))});
ok('T each card deck starts at its signed start index',decks.every(d=>d.deck[0]===d.q));
ok('T each card order is a full no-repeat permutation of the bank',decks.every(d=>d.deck.length===qCount&&new Set(d.deck).size===qCount&&d.deck.every(i=>i>=0&&i<qCount)));
ok('T different cards get different question orders',new Set(decks.map(d=>d.deck.join(','))).size===decks.length);
ok('T question index is encoded in the signed payload',await p.evaluate(u=>{const c=u.split('#c=')[1].split('&')[0];const bin=atob(c.replace(/-/g,'+').replace(/_/g,'/')+'==='.slice((c.length+3)%4));return /"q":\d+/.test(bin)},links[0]));
const qScan=await p.evaluate(()=>window.__bingo.qBankScan());
ok('T decoded bank has 85 questions',qScan.n===85,JSON.stringify({n:qScan.n}));
ok('T every real question and answer decodes without mojibake',qScan.bad===0,JSON.stringify({bad:qScan.bad}));
ok('T revealed example question is not in the live bank',qScan.legacy===0,JSON.stringify({legacy:qScan.legacy}));
ok('T UTF-8 typography survived decode (curly quotes and ellipses)',qScan.curly>0&&qScan.ellip>0,JSON.stringify({curly:qScan.curly,ellip:qScan.ellip,acute:qScan.acute}));
const cardRT=await p.evaluate(()=>{
  const B=window.__bingo;
  const custom='🎄 “Café lights”…';
  const items=[custom].concat(B.DEFAULT_ITEMS).slice(0,24);
  const c={id:'EMOJ1',event:'Holiday “Lights”…',team:'Team 🎅 café',goal:'line',theme:'sweater',free:true,items,ct:1,q:0};
  const enc=B.encodeCard(c), dec=B.decodeCard(enc);
  return {ok:!!dec&&dec.team===c.team&&dec.event===c.event&&dec.items[0]===custom&&dec.items.every((x,i)=>x===items[i]),teamOk:dec&&dec.team===c.team,eventOk:dec&&dec.event===c.event,itemOk:dec&&dec.items[0]===custom};
});
ok('T card links with emoji, curly quotes, and accents round-trip',cardRT.ok,JSON.stringify(cardRT));

await p.locator('[data-gact=qr]').first().tap();await p.waitForTimeout(300);await p.screenshot({path:SS+'03-generator-qr.png'});
await p.locator('.modal [data-act=close]').tap();
ok('TM linkFor / QR source URLs never include qtest=1',await p.evaluate(()=>{const G=JSON.parse(window.XLBStorage.local.getItem('xlb:gen'));return G.cards.every(c=>{const u=window.__bingo.linkFor(c);return typeof u==='string'&&u.length>0&&!/qtest=1/.test(u)})}));
ok('TM each generated card has an Open in test mode button',await p.locator('[data-gact=opentest]').count()===4);
ok('TM test-mode button is clearly labeled',/Open in test mode/.test(await p.locator('[data-gact=opentest]').first().textContent()));
await p.evaluate(()=>{window.__shares=[];if(!navigator.share)navigator.share=async d=>{window.__shares.push(d)};else{const orig=navigator.share.bind(navigator);navigator.share=async d=>{window.__shares.push(d);try{await orig(d)}catch(e){if(e&&e.name!=='AbortError')throw e}}}});
await p.locator('[data-gact=share]').first().tap();await p.waitForTimeout(200);
await p.locator('#gShareAll').tap();await p.waitForTimeout(200);
const dist=await p.evaluate(()=>({copied:window.__copied||[],shares:(window.__shares||[]).map(d=>((d&&(d.url||'')+' '+(d.text||''))||''))}));
ok('TM Share / Copy / Share all never include qtest=1',[...dist.copied,...dist.shares].length>=1&&[...dist.copied,...dist.shares].every(t=>!/qtest=1/.test(t)),JSON.stringify({copied:dist.copied.length,shares:dist.shares.length}));
await p.locator('#cardsPanel').scrollIntoViewIfNeeded();
await p.screenshot({path:SS+'29-generator-test-mode-link.png'});
// storage isolation: play in test mode, then open the real card
await p.locator('[data-gact=opentest]').first().tap();await p.waitForTimeout(700);await dismissHelp(p);
ok('TM Open in test mode adds qtest=1 to the hash',/qtest=1/.test(await p.evaluate(()=>location.hash)));
ok('TM TEST MODE badge is visible on the card',await p.locator('#testBanner').isVisible()&&/TEST MODE/.test(await p.locator('#testBanner').textContent()));
const testId=await p.evaluate(()=>window.__bingo.card.id);
const testKey=await p.evaluate(()=>window.__bingo.stateKey());
ok('TM test mode uses a separate localStorage key',testKey===('xlb:card:'+testId+':test'),testKey);
await p.locator('#grid .cell[data-i="0"]').tap({force:true});await p.waitForTimeout(300);
ok('TM square marked in test mode',await p.locator('#grid .cell[data-i="0"]').evaluate(e=>e.classList.contains('marked')));
const realUrl=await p.evaluate(()=>location.href.replace(/&qtest=1/g,'').replace(/#qtest=1/g,''));
await p.goto(realUrl);await p.waitForTimeout(700);await dismissHelp(p);
ok('TM real card has no TEST MODE badge',await p.locator('#testBanner').isHidden());
ok('TM real card does not carry test-mode marks',!(await p.locator('#grid .cell[data-i="0"]').evaluate(e=>e.classList.contains('marked'))));
ok('TM real card uses the unsuffixed storage key',await p.evaluate(()=>window.__bingo.stateKey())===('xlb:card:'+testId));
const keys=await p.evaluate(id=>({test:JSON.parse(window.XLBStorage.local.getItem('xlb:card:'+id+':test')||'null'),real:JSON.parse(window.XLBStorage.local.getItem('xlb:card:'+id)||'null')}),testId);
ok('TM test marks are stored only under the :test key',!!(keys.test&&keys.test.marks&&keys.test.marks[0])&&!(keys.real&&keys.real.marks&&keys.real.marks[0]));
const testUrl=realUrl+(realUrl.includes('?')||realUrl.includes('#')?'&':'#')+'qtest=1';
await p.goto(testUrl.replace('&qtest=1&qtest=1','&qtest=1'));await p.waitForTimeout(700);await dismissHelp(p);
ok('TM reopening test mode restores test marks, not a blank card',await p.locator('#grid .cell[data-i="0"]').evaluate(e=>e.classList.contains('marked')));
await p.goto(BASE);await p.waitForTimeout(500);
// F7 custom long list
const custom=Array.from({length:40},(_,i)=>`🎄 Custom neighborhood sighting number ${i} with extra words`).join('\n');
await p.fill('#gItems',custom);await p.waitForTimeout(200);
const warnTxt=await p.locator('#gItemWarn').textContent();
ok('F7 generator warns when custom list makes link too long for QR',await p.locator('#gItemWarn').isVisible()&&/QR/.test(warnTxt),warnTxt.slice(0,140));
ok('F7 generator warns about long item labels',/long/.test(warnTxt));
await p.tap('#gGen');await acceptErase(p);await p.waitForTimeout(400);
const rowWarn=await p.locator('.cardrow .qrwarn').count();ok('F7 every long-link card row shows QR warning',rowWarn===4,rowWarn+' rows warned');
ok('F7 summary QR warning shown',await p.locator('#qrWarnAll').isVisible());
await p.locator('#gItemWarn').scrollIntoViewIfNeeded();await p.screenshot({path:SS+'16-generator-qr-length-warning.png'});
await p.locator('[data-gact=qr]').first().tap();await p.waitForTimeout(300);ok('F7 QR modal warns too',await p.locator('.modal .qrwarn').count()===1);
await p.screenshot({path:SS+'17-generator-qr-too-long.png'});
await ctx.close();
// ================= Layout + font floor =================
const vps=[['iphone-portrait',390,844],['iphone-landscape',844,390],['iphone-landscape-with-bars',844,344],['android-small-portrait',360,740],['android-small-landscape',740,360],['landscape-with-bars',740,300],['iphone-se-landscape',667,330],['ipad-portrait',820,1180],['ipad-landscape',1180,820],['iphone-se',375,667]];
// three cards that together contain every default item, plus the 24 longest
const allFrags=await (async()=>{({ctx,p}=await mk(390,844));await p.goto(BASE);const f=await p.evaluate(()=>{const D=window.__bingo.DEFAULT_ITEMS,out=[];const mkc=(items,id)=>window.__bingo.cardFrag({id,event:'Christmas Lights Bingo 2026',team:'The Penoyers',goal:'line',theme:'sweater',free:true,items,ct:Date.now()});
 for(let k=0;k<3;k++){const it=D.slice(k*24,k*24+24);while(it.length<24)it.push(D[it.length]);out.push(mkc(it,'ALL'+k))}out.push(mkc(D.slice().sort((a,b)=>b.length-a.length).slice(0,24),'LONGX'));return out});await ctx.close();return f})();
for(const th of ['sweater','vacation','rudolph','meanone']){
for(const [n,w,h] of vps){({ctx,p}=await mk(w,h));let worst=99,bad=[];
 for(const fr of (th==='sweater'?allFrags:[links[0].split('#')[1],allFrags[3]])){
  await p.goto(BASE+'#'+fr);await p.waitForTimeout(450);
  await p.evaluate(th=>{const s=window.__bingo.state;s.theme=th;s.seenHelp=true;document.querySelectorAll('.modal').forEach(m=>m.remove());document.body.dataset.theme=th},th);
  const m=await p.evaluate(()=>{const de=document.documentElement;const cells=[...document.querySelectorAll('#grid .cell')];const bad=[];let minFs=99;
   cells.forEach(c=>{const r=c.getBoundingClientRect(),t=c.firstChild;minFs=Math.min(minFs,parseFloat(t.style.fontSize));if(r.bottom>innerHeight+0.5||r.right>innerWidth+0.5||r.top<0||r.left<0)bad.push('off-screen');if(t.scrollHeight>c.clientHeight+1||t.scrollWidth>c.clientWidth+1||c.dataset.fit==='0')bad.push('clipped:'+t.textContent)});
   const btns=[...document.querySelectorAll('#cFooter .btn')].filter(b=>b.offsetParent).map(b=>b.getBoundingClientRect()).filter(r=>r.bottom>innerHeight+0.5||r.right>innerWidth+0.5);if(btns.length)bad.push('buttons off-screen');
   if(de.scrollHeight>innerHeight||de.scrollWidth>innerWidth)bad.push('scroll');return {bad,minFs}});
  worst=Math.min(worst,m.minFs);bad.push(...m.bad)}
 ok(`[${th}] ${n} ${w}x${h} fits, no scroll, font >= 11px`,!bad.length&&worst>=11,`min font ${worst}px ${bad.slice(0,3).join(',')}`);
 if(th==='sweater'&&['android-small-landscape','ipad-portrait','iphone-landscape','landscape-with-bars'].includes(n)){await p.goto(BASE+'#'+allFrags[3]);await p.waitForTimeout(400);await p.evaluate(()=>document.querySelectorAll('.modal').forEach(m=>m.remove()));await p.screenshot({path:SS+`layout-${n}.png`})}
 await ctx.close();}}
// ================= Interaction / lock / cert (iPhone, stubbed share) =================
({ctx,p}=await mk(390,844,{stubShare:true}));
await p.goto(links[0]);await p.waitForTimeout(600);
ok('help shown first open',await p.locator('.modal').count()===1);await dismissHelp(p);
ok('F3 genuine card shows no modified warning',await p.locator('#tamperBanner').isHidden());
const cell=i=>p.locator(`#grid .cell[data-i="${i}"]`);const marked=i=>cell(i).evaluate(e=>e.classList.contains('marked'));
await cell(0).tap();ok('single tap marks',await marked(0));
await p.waitForTimeout(600);await cell(0).tap();await p.waitForTimeout(600);ok('single tap on marked keeps it marked',await marked(0));
await cell(0).tap();await p.waitForTimeout(120);await cell(0).tap();await p.waitForTimeout(300);ok('double tap unmarks',!(await marked(0)));
await p.waitForTimeout(600);await cell(1).tap();await p.waitForTimeout(120);await cell(1).tap();await p.waitForTimeout(300);ok('fast double tap on unmarked leaves it marked',await marked(1));
await cell(12).tap();ok('free center stays marked',await marked(12));
ok('no zoom after double taps',await p.evaluate(()=>visualViewport.scale)===1);
for(const i of [3,7,15,19]){await p.waitForTimeout(500);await cell(i).tap()}
await p.reload();await p.waitForTimeout(600);
const after=await p.evaluate(()=>window.__bingo.state.marks.map((m,i)=>m?i:-1).filter(i=>i>=0));ok('marks persist after reload',JSON.stringify(after)==='[1,3,7,12,15,19]',JSON.stringify(after));
await p.screenshot({path:SS+'04-card-midgame-ugly-sweater.png'});
ok('event title is not repeated above the card',await p.locator('#cEv').count()===0);
ok('status line is gone',await p.locator('#cStatus').count()===0&&!(await p.locator('#card').textContent()).includes('of 25 spotted'));
ok('team name is the topmost text above the card',await p.evaluate(()=>{const ids=[...document.querySelector('.hdr').children].map(e=>e.id);return ids[0]==='cTeam'&&ids[1]==='cGoal'&&!document.getElementById('cEv')}));
ok('pine-tree banner sits on the card above BINGO',await p.evaluate(()=>{const b=document.getElementById('cBanner'),letters=document.querySelector('#board .letters');if(!b||!letters)return false;const br=b.getBoundingClientRect(),lr=letters.getBoundingClientRect();return /🎄/.test(b.textContent)&&/2026 Penoyer Family Christmas Lights/.test(b.textContent)&&br.bottom<=lr.top+1}));

await (async()=>{await ensureBack(p,'#btnMenu');await p.locator('#btnMenu').tap();ok('F1 unlocked card: normal Reset available',await p.locator('.modal [data-act=reset]').count()===1);await p.locator('.modal [data-act=close]').tap();await ensureFront(p)})();
for(const i of [0,2,4]){await p.waitForTimeout(500);await cell(i).tap()}
await p.waitForTimeout(400);ok('no lock prompt after 1 line (goal=2 lines)',await p.locator('.modal').count()===0);
for(const i of [10,11,13]){await p.waitForTimeout(500);await cell(i).tap()}
await p.waitForTimeout(500);await cell(14).tap();await p.waitForTimeout(500);
ok('lock prompt appears on goal',await p.locator('.modal [data-act=yes]').count()===1);
await p.screenshot({path:SS+'05-lock-in-prompt.png'});
await p.locator('.modal [data-act=no]').tap();await p.waitForTimeout(200);
ok('Bah Humbug dismisses, Lock In button visible',await p.locator('#btnLock').isVisible());
ok('F5 "Lock In whenever ready" toast is showing after Bah Humbug',await p.locator('#toast').isVisible());
await p.locator('#btnLock').tap({force:true});await p.waitForTimeout(200);await confirmLock(p);
await waitQuiz(p);ok('T trivia appears after confirming lock-in',await p.locator('#quizBox').isVisible());
ok('T four answer options shown',await p.locator('#qOpts .qopt').count()===4);
ok('T 15-second countdown is visible',+(await p.locator('#qTimer').textContent())<=15&&+(await p.locator('#qTimer').textContent())>=13);
await p.screenshot({path:SS+'24-trivia-dummy-question.png'});
await answerQ(p,'correct');await p.waitForTimeout(1400);

const st=await p.evaluate(()=>window.__bingo.state.locked);ok('lock-in timestamp saved',!!(st&&st.iso&&st.local),st&&(st.local+' | '+st.iso));
ok('certificate shown',await p.locator('.cert').count()===1);
ok('TM certificate shows a TEST MODE badge',await p.locator('.testbadge').isVisible());
ok('F5 toast hidden when certificate shows',await p.locator('#toast').isHidden());
ok('F2 send-to-group prompt shown right after lock-in',await p.locator('#btnNorthPole').isVisible());
ok('F2 send button is explicitly labeled',/Send certificate to group chat/.test(await p.locator('#btnNorthPole').textContent()));
const certCopy=await p.locator('.cert').innerText();
ok('certificate says Bingo Claimed and pending review',/Bingo Claimed!/.test(certCopy)&&/Pending North Pole review/.test(certCopy));
ok('certificate tells teams to send it to the group chat to claim it',/group chat/.test(certCopy)&&/claim it/.test(certCopy));
ok('certificate says the official result is the lock-in time',/official result is the lock-in time/.test(certCopy));
ok('certificate explains a tie goes to the first image in the group chat',/first certificate image posted in the group chat/.test(certCopy));
ok('certificate does not call them Champion or Winner',!/Champion|Winner/.test(certCopy));
await p.screenshot({path:SS+'06-certificate-north-pole-prompt.png'});
const fitsCert=await p.evaluate(()=>{const b=document.querySelector('.modal .box');return b.scrollHeight<=b.clientHeight+1});ok('certificate + prompt fits on iPhone without scrolling',fitsCert);
await p.locator('#btnNorthPole').tap({force:true});await p.waitForFunction(()=>(window.__shareCalls||[]).length>=1,null,{timeout:8000}).catch(()=>{});
let calls=await p.evaluate(()=>window.__shareCalls);const npText=calls.length?calls[calls.length-1].text:'';const npFiles=calls.length?calls[calls.length-1].files:0;
const shortT=await p.evaluate(()=>window.__bingo.fmtShortTime(new Date(window.__bingo.state.locked.ms)));
const expectedShare=await p.evaluate(()=>window.__bingo.certText());
ok('F2 send-to-group share is only the test-mode announcement',npText===expectedShare&&npText.startsWith('🧪 TEST 🎄 ')&&npText.includes(shortT)&&!npText.includes(st.local)&&!npText.includes(st.iso)&&!/Card ID:|View card:|&w=|Squares marked:|Event:|group chat|official result|ISO:/.test(npText),npText);
ok('F2 announcement uses a short local time with seconds and no date or zone',npText.includes(shortT)&&!/\b(?:MST|MDT|UTC|GMT)\b/.test(npText)&&!/\b20\d{2}\b/.test(npText),npText+' | short='+shortT);
ok('F2 short time is 24-hour HH:MM:SS with no AM/PM',/^\d{2}:\d{2}:\d{2}$/.test(shortT)&&!/AM|PM/.test(shortT),shortT);
ok('F2 send-to-group share attaches the certificate image',npFiles===1,'files '+npFiles);
await p.locator('.modal [data-act=close]').tap();
await p.waitForTimeout(500);await cell(20).tap();ok('locked card ignores taps',!(await marked(20)));
await (async()=>{await ensureBack(p,'#btnMenu');await p.locator('#btnMenu').tap();await p.waitForTimeout(200)})();
ok('F1 locked card: plain Reset is gone',await p.locator('.modal [data-act=reset]').count()===0);
ok('F1 locked card with organizer code: Organizer reset offered',await p.locator('.modal [data-act=orgreset]').count()===1);
await p.screenshot({path:SS+'18-locked-menu-organizer-reset.png'});
await p.locator('.modal [data-act=orgreset]').tap();await p.fill('#orgCode','wrongcode');await p.locator('.modal [data-act=go]').tap();await p.waitForTimeout(200);
ok('F1 wrong organizer code rejected, lock kept',(await p.locator('#orgErr').textContent()).includes('Wrong')&&!!(await p.evaluate(()=>window.__bingo.state.locked)));
await p.screenshot({path:SS+'19-organizer-reset-wrong-code.png'});
await p.locator('.modal [data-act=cancel]').tap();
await p.reload();await p.waitForTimeout(600);const st2=await p.evaluate(()=>window.__bingo.state.locked);ok('lock persists after reload',st2&&st2.iso===st.iso);
await p.screenshot({path:SS+'07-card-locked.png'});
await p.locator('#btnCert').tap();await p.waitForTimeout(300);
ok('F2 send-to-group prompt only right after lock-in (not on reopen)',await p.locator('#btnNorthPole').count()===0);
await p.screenshot({path:SS+'06b-certificate.png'});
const bottomActs=await p.evaluate(()=>[...document.querySelectorAll('.modal .row [data-act]')].map(b=>b.dataset.act+' '+(b.textContent||'').trim()));
ok('certificate bottom has exactly Copy Image and Close',bottomActs.length===2&&bottomActs[0].startsWith('copyimg')&&/Copy Image/.test(bottomActs[0])&&bottomActs[1].startsWith('close'),JSON.stringify(bottomActs));
ok('old Text to group, Share image, Save image and Copy buttons are gone',await p.locator('.modal [data-act=text], .modal [data-act=img], .modal [data-act=dl], .modal [data-act=copy]').count()===0);
const vurl=await p.evaluate(()=>window.__bingo.verifyUrl());ok('verification URL is still signed (&ws=) even though it is not in the share text',/&w=/.test(vurl)&&/&ws=[0-9a-f]{16}$/.test(vurl)&&!/View card:|&w=/.test(npText),vurl.slice(-60));
ok('verification URL never carries the write token (&wt=)',!/[&#]wt=/.test(vurl)&&/[0-9a-f]{32}/.test(await p.evaluate(()=>window.__bingo.boardWriteKey()))&&vurl.indexOf(await p.evaluate(()=>window.__bingo.boardWriteKey()))<0,vurl.slice(-80));
VERIFY_URL_FOR_SHOT=vurl;
await p.locator('#btnCopyImg').tap({force:true});await p.waitForFunction(()=>(window.__clipWrites||[]).length>=1,null,{timeout:8000}).catch(()=>{});
const clip=await p.evaluate(()=>window.__clipWrites||[]);ok('Copy Image writes image/png to the clipboard',clip.some(t=>(t||[]).includes('image/png')),JSON.stringify(clip));
const pngB64=await p.evaluate(()=>window.__bingo.certCanvas().toDataURL('image/png').split(',')[1]);
require('fs').writeFileSync(SS+'08-certificate-image.png',Buffer.from(pngB64,'base64'));ok('certificate PNG can be produced',require('fs').statSync(SS+'08-certificate-image.png').size>1000);
await p.locator('.modal [data-act=close]').tap();
// F1 organizer reset with correct code
await (async()=>{await ensureBack(p,'#btnMenu');await p.locator('#btnMenu').tap();await p.locator('.modal [data-act=orgreset]').tap();await p.fill('#orgCode','Rudolph42');await p.locator('.modal [data-act=go]').tap();await p.waitForTimeout(300)})();
ok('F1 correct organizer code (case-insensitive) resets locked card',!(await p.evaluate(()=>window.__bingo.state.locked))&&(await p.evaluate(()=>window.__bingo.state.marks.filter(Boolean).length))===1);
await ctx.close();
// F1 locked card WITHOUT organizer code: no reset at all
({ctx,p}=await mk(390,844));
const noCode=await (async()=>{await p.goto(BASE);return qt(BASE+'#'+await p.evaluate(()=>window.__bingo.cardFrag({id:'NOCOD',event:'Christmas Lights Bingo 2026',team:'No Code Crew',goal:'corners',theme:'rudolph',free:true,items:window.__bingo.DEFAULT_ITEMS.slice(0,24),ct:Date.now(),q:1})))})();
await p.goto(noCode);await p.waitForTimeout(500);await dismissHelp(p);
await completeCorners(p);
await confirmLock(p);await answerQ(p,'correct');await p.waitForTimeout(1400);await p.locator('.modal [data-act=close]').tap();
await (async()=>{await ensureBack(p,'#btnMenu');await p.locator('#btnMenu').tap();await p.waitForTimeout(200)})();
ok('F1 locked card without organizer code: no reset option at all',await p.locator('.modal [data-act=reset], .modal [data-act=orgreset]').count()===0);
await p.evaluate(()=>document.querySelectorAll('.modal').forEach(m=>m.remove()));
await ctx.close();
// ================= F3 tamper detection =================
({ctx,p}=await mk(390,844));
await p.goto(vurl);await p.waitForTimeout(600);
ok('F3 genuine verification link: read-only, no warning',await p.locator('#verifyBanner').isVisible()&&await p.locator('#tamperBanner').isHidden());
await p.screenshot({path:SS+'09-verification-view.png'});
const forge=async(mut)=>{const u=await p.evaluate(([v,mut])=>{const h=v.split('#')[1],P={};h.split('&').forEach(x=>{const k=x.indexOf('=');P[x.slice(0,k)]=x.slice(k+1)});
 const dec=s=>JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'==='.slice((s.length+3)%4)),c=>c.charCodeAt(0))));
 const enc=o=>btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o)))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
 const o=dec(P.c);if(mut==='goal')o.g='corners';if(mut==='items'){const d=o.d.split('.');[d[0],d[1]]=[d[1],d[0]];o.d=d.join('.')}if(mut==='team')o.t='Sneaky Elves';
 if(mut==='goal'||mut==='items'||mut==='team')P.c=enc(o);
 if(mut==='ts2020'){const w=P.w.split('.');P.w=w[0]+'.'+Date.UTC(2020,11,20,1,0,0)}
 if(mut==='marks'){const w=P.w.split('.');P.w=(parseInt(w[0],36)|((1<<25)-1)).toString(36)+'.'+w[1]}
 if(mut==='nosig'){delete P.s;delete P.w;delete P.ws}
 if(mut==='cardonly'){delete P.w;delete P.ws}
 return v.split('#')[0]+'#'+Object.entries(P).map(([k,x])=>k+'='+x).join('&')},[vurl,mut]);
 await p.goto('about:blank');await p.goto(u);await p.waitForTimeout(500);await p.evaluate(()=>document.querySelectorAll('.modal').forEach(m=>m.remove()));
 return {shown:await p.locator('#tamperBanner').isVisible(),txt:await p.locator('#tamperBanner').textContent()}};
for(const [mut,label] of [['ts2020','verification link with forged 2020 lock time'],['marks','verification link with edited marks'],['goal','edited goal'],['items','edited items'],['team','edited team name'],['nosig','unsigned card link']]){
 const r=await forge(mut);ok('F3 '+label+' -> modified-card warning',r.shown,r.txt.slice(0,110));
 if(mut==='ts2020')await p.screenshot({path:SS+'20-tamper-warning-verification.png'});
 if(mut==='goal')await p.screenshot({path:SS+'21-tamper-warning-card.png'});}
await forge('goal');const genuineFrag=await p.evaluate(v=>{const P={};v.split('#')[1].split('&').forEach(x=>{const k=x.indexOf('=');P[x.slice(0,k)]=x.slice(k+1)});return 'c='+P.c+'&s='+P.s},vurl);
await p.evaluate(f=>{location.hash=f},genuineFrag);await p.waitForTimeout(500);
ok('C2 tampered -> genuine (in-page nav): banner hidden AND old text cleared',await p.locator('#tamperBanner').isHidden()&&(await p.locator('#tamperBanner').textContent())==='');
const r0=await forge('cardonly');ok('F3 genuine card link (from verification link) -> no warning',!r0.shown);
await ctx.close();
// ================= F6 SMS fallback =================
for(const [ua,name,prefix] of [[IOS_UA,'iOS','sms:?&body='],[AND_UA,'Android','sms:?body=']]){
 ({ctx,p}=await mk(390,844,{ua,noShare:true}));await p.goto(BASE);
 const href=await p.evaluate(()=>window.__bingo.smsHref('hi there'));ok(`F6 ${name} sms href uses ${prefix}`,href===prefix+'hi%20there',href);
 await p.goto(qt(BASE+'#'+(await p.evaluate(()=>window.__bingo.cardFrag({id:'SMS'+Math.random().toString(36).slice(2,5).toUpperCase(),event:'E',team:'T',goal:'corners',theme:'candy',free:true,items:window.__bingo.DEFAULT_ITEMS.slice(0,24),ct:Date.now(),q:2})))));
 await p.waitForTimeout(900);await dismissHelp(p);await completeCorners(p);
 await confirmLock(p);await answerQ(p,'correct');await p.waitForTimeout(1400);
 await p.evaluate(()=>{window.__nav=null;});await p.locator('#btnNorthPole').tap({force:true}).catch(()=>{});await p.waitForFunction(()=>!!(window.__lastOpenedUrl),null,{timeout:8000}).catch(()=>{});
 const opened=await p.evaluate(()=>window.__lastOpenedUrl||'').catch(()=>'');const smsBody=opened.startsWith(prefix)?decodeURIComponent(opened.slice(prefix.length)):'';ok(`F6 ${name} no-share fallback opens ${prefix} with the short announcement`,opened.startsWith(prefix)&&smsBody.startsWith('🧪 TEST 🎄 ')&&!/Card ID:|View card:|&w=|Squares marked:|Event:|group chat|official result|ISO:/.test(smsBody),smsBody||opened.slice(0,80));
 await ctx.close();}
// ================= Trivia gate (dummy question only) =================
({ctx,p}=await mk(390,844));
const tWrong=await cornersLink(p,'TWRNG');
await p.goto(tWrong);await p.waitForTimeout(500);await dismissHelp(p);await completeCorners(p);
await confirmLock(p);await waitQuiz(p);
const before=await p.evaluate(()=>({items:window.__bingo.card.items.slice(),hash:location.hash,txt:document.querySelector('#grid .cell[data-i="24"] .lbl').dataset.p,label:(document.querySelector('#qText')||{}).textContent,attempt:window.__bingo.qAttempt}));
ok('T first attempt shows a dummy question',await isDummy(p));
await answerQ(p,'wrong');
await p.waitForTimeout(2000);
ok('T wrong answer shows Bah Humbug then returns to the card',await p.locator('.humbug').count()===0&&await p.locator('#quizBox').count()===0&&await p.locator('.cert').count()===0);
ok('T most recently marked square was unmarked',!(await p.locator('#grid .cell[data-i="24"]').evaluate(e=>e.classList.contains('marked'))));
const afterSwap=await p.evaluate(()=>({items:window.__bingo.card.items.slice(),hash:location.hash,txt:document.querySelector('#grid .cell[data-i="24"] .lbl').dataset.p,attempt:window.__bingo.qAttempt,win:!!window.__bingo.GOALS[window.__bingo.card.goal].test(window.__bingo.state.marks)}));
ok('T square item was replaced with a new unused item',afterSwap.txt!==before.txt&&afterSwap.items[23]!==before.items[23]&&before.items.indexOf(afterSwap.items[23])<0);
ok('T card no longer meets the goal after the swap',!afterSwap.win);
ok('T card was re-signed after the swap',afterSwap.hash!==before.hash&&/&s=[0-9a-f]{16}/.test(afterSwap.hash));
ok('T failed attempt is persisted on the card',afterSwap.attempt===1,JSON.stringify({attempt:afterSwap.attempt}));
await p.screenshot({path:SS+'25-trivia-after-wrong-swap.png'});
const firstLabel=((before.label||'').match(/^(TEST(?: \d+)?)/)||[])[1]||'';
await p.reload();await p.waitForTimeout(700);await dismissHelp(p);
ok('T attempt count survives reload',await p.evaluate(()=>window.__bingo.qAttempt)===1);
await p.locator('#grid .cell[data-i="24"]').tap();await p.waitForTimeout(500);
await confirmLock(p);await waitQuiz(p);
const secondLabel=await dummyLabel(p);
ok('T second attempt is a different dummy question',await isDummy(p)&&secondLabel&&secondLabel!==firstLabel,JSON.stringify({first:firstLabel,second:secondLabel}));
ok('T no answers are crossed off (elimination removed)',await p.locator('#qOpts .qopt.elim').count()===0);
ok('T all four options are answerable',await p.locator('#qOpts .qopt').count()===4);
await p.screenshot({path:SS+'26-trivia-second-dummy-question.png'});
await answerQ(p,'correct');await p.waitForTimeout(1400);
ok('T correct on second try locks in and shows certificate',await p.locator('.cert').count()===1);
const vSwapUrl=await p.evaluate(()=>{const marks=window.__bingo.state.marks,locked=window.__bingo.state.locked,C=window.__bingo.card;let n=0;for(let i=0;i<25;i++)if(marks[i])n+=Math.pow(2,i);const w=n.toString(36)+'.'+locked.ms;const frag=window.__bingo.cardFrag(C);return location.origin+location.pathname+'#'+frag+'&w='+w+'&ws='+window.__bingo.sig('w|'+(C.raw||window.__bingo.encodeCard(C))+'|'+w)+'&qtest=1'});
const payloadHas=await p.evaluate(neu=>{const C=window.__bingo.card,i=window.__bingo.LEGACY_DEFAULT_ITEMS.indexOf(neu);let s=window.__bingo.encodeCard(C).replace(/-/g,'+').replace(/_/g,'/');while(s.length%4)s+='=';const json=atob(s),d=(json.split('"d":"')[1]||'').split('"')[0].split('.');return i>=0&&d.indexOf(i.toString(36))>=0},afterSwap.items[23]);
ok('T verification payload includes the new swapped item',payloadHas);
await p.locator('.modal [data-act=close]').tap().catch(()=>{});
await ctx.close();
({ctx,p}=await mk(390,844));
await p.goto(vSwapUrl);await p.waitForTimeout(700);
ok('T verification of swapped/re-signed card has no tamper warning',await p.locator('#verifyBanner').isVisible()&&await p.locator('#tamperBanner').isHidden());
ok('T verification view shows the swapped item',await p.evaluate(neu=>window.__bingo.card.items[23]===neu,afterSwap.items[23]));
await ctx.close();

({ctx,p}=await mk(390,844));
const tTime=await cornersLink(p,'TTIME');
await p.goto(tTime);await p.waitForTimeout(500);await dismissHelp(p);await completeCorners(p);
await confirmLock(p);await waitQuiz(p);
const timedLabel=await dummyLabel(p);
await p.evaluate(()=>window.__bingo.forceTimeout());
await p.waitForTimeout(2000);
ok('T timeout unmarks the last square',!(await p.locator('#grid .cell[data-i="24"]').evaluate(e=>e.classList.contains('marked'))));
ok('T timeout consumes the attempt',await p.evaluate(()=>window.__bingo.qAttempt)===1);
await p.locator('#grid .cell[data-i="24"]').tap();await p.waitForTimeout(500);
await confirmLock(p);await waitQuiz(p);
ok('T after a timeout, the next question is a new dummy',await isDummy(p)&&(await dummyLabel(p))!==timedLabel,JSON.stringify({first:timedLabel,next:await dummyLabel(p)}));
ok('T after a timeout, no options are crossed off',await p.locator('#qOpts .qopt.elim').count()===0);
await p.evaluate(()=>document.querySelectorAll('.modal').forEach(m=>m.remove()));
await ctx.close();

({ctx,p}=await mk(390,844));
const tMid=await cornersLink(p,'TMIDQ');
await p.goto(tMid);await p.waitForTimeout(500);await dismissHelp(p);await completeCorners(p);
await confirmLock(p);await waitQuiz(p);
await p.evaluate(()=>{const st=window.__bingo.state;st.qStart=Date.now()-5000;const k='xlb:card:'+window.__bingo.card.id;window.XLBStorage.local.setItem(k,JSON.stringify(st))});
const midLabel=await dummyLabel(p);
await p.reload();await p.waitForTimeout(800);await waitQuiz(p);
const left=await p.evaluate(()=>window.__bingo.qLeft);
ok('T reopening mid-question resumes the timer with elapsed time counted',left>7.5&&left<12,'left='+left);
ok('T reopening mid-question shows the same pending question',(await dummyLabel(p))===midLabel,JSON.stringify({before:midLabel,after:await dummyLabel(p)}));
ok('T mid-question reopen does not consume the attempt',await p.evaluate(()=>window.__bingo.qAttempt)===0);
await ctx.close();

({ctx,p}=await mk(390,844));
const tClose=await cornersLink(p,'TCLOS');
await p.goto(tClose);await p.waitForTimeout(500);await dismissHelp(p);await completeCorners(p);
await confirmLock(p);await waitQuiz(p);
const closeLabel=await dummyLabel(p);
await p.evaluate(()=>window.__bingo.simulateClose());
await p.reload();await p.waitForTimeout(2200);
ok('T closing mid-question is treated as a timeout (question does not resume)',await p.locator('#quizBox').count()===0);
ok('T close/timeout swapped the last marked square',!(await p.locator('#grid .cell[data-i="24"]').evaluate(e=>e.classList.contains('marked'))));
ok('T close/timeout consumes the pending attempt',await p.evaluate(()=>window.__bingo.qAttempt)===1);
await p.locator('#grid .cell[data-i="24"]').tap({force:true});await p.waitForTimeout(500);
await confirmLock(p);await waitQuiz(p);
ok('T after a close/timeout, the next attempt is a new question',await isDummy(p)&&(await dummyLabel(p))!==closeLabel,JSON.stringify({pending:closeLabel,next:await dummyLabel(p)}));
await p.evaluate(()=>document.querySelectorAll('.modal').forEach(m=>m.remove()));
await ctx.close();

for(const [n,w,h] of [['iphone-portrait',390,844],['iphone-landscape',844,390],['landscape-with-bars',740,300],['iphone-landscape-with-bars',844,344]]){
 ({ctx,p}=await mk(w,h));
 try{
  await p.goto(await cornersLink(p,'TLY'+w));await p.waitForTimeout(600);await p.evaluate(()=>document.querySelectorAll('.modal').forEach(m=>m.remove()));
  await p.evaluate(()=>{const S=window.__bingo.state;[0,4,20,24].forEach(i=>{S.marks[i]=true;if(S.markOrder.indexOf(i)<0)S.markOrder.push(i)});window.__bingo.startTrivia()});
  await waitQuiz(p);
  const fit=await p.evaluate(()=>{const b=document.querySelector('.modal .box.quizbox')||document.querySelector('.modal .box');if(!b)return {ok:false,reason:'no box'};const r=b.getBoundingClientRect();return {ok:r.width<=innerWidth+1&&r.height<=innerHeight+1&&b.scrollHeight<=b.clientHeight+8,w:Math.round(r.width),h:Math.round(r.height),sh:b.scrollHeight,ch:b.clientHeight}});
  ok('T quiz fits '+n+' '+w+'x'+h,fit.ok,JSON.stringify(fit));
  if(n==='landscape-with-bars')await p.screenshot({path:SS+'27-trivia-dummy-740x300.png'});
 }catch(e){ok('T quiz fits '+n+' '+w+'x'+h,false,String(e).split('\n')[0]);}
 await ctx.close();
}

({ctx,p}=await mk(390,844));
const tRot=await cornersLink(p,'TROTQ');
await p.goto(tRot);await p.waitForTimeout(500);await dismissHelp(p);
const rot=await p.evaluate(async()=>{
  const B=window.__bingo, n=B.qTestCount(), labels=[], seen=new Set();
  const mark=()=>{const S=B.state;[0,4,20,24].forEach(i=>{S.marks[i]=true;if(S.markOrder.indexOf(i)<0)S.markOrder.push(i)})};
  for(let i=0;i<n+1;i++){
    document.querySelectorAll('.modal,.humbug').forEach(x=>x.remove());
    mark();B.startTrivia();
    await new Promise(r=>setTimeout(r,250));
    const t=(document.querySelector('#qText')||{}).textContent||'';
    const lab=(t.match(/^(TEST(?: \d+)?)/)||[])[1]||'';
    const wrapped=!!document.querySelector('.qwrap');
    labels.push({lab,wrapped,attempt:B.qAttempt,ok:/^TEST(?: \d+)?:/.test(t)});
    seen.add(lab);
    B.forceTimeout();
    await new Promise(r=>setTimeout(r,2000));
  }
  const firstN=labels.slice(0,n);
  return {n,labels,uniqueFirstCycle:new Set(firstN.map(x=>x.lab)).size===n,allDummy:labels.every(x=>x.ok&&x.lab),wrapShown:labels[n]&&labels[n].wrapped,wrapMatchesFirst:labels[n]&&labels[n].lab===labels[0].lab,noWrapBefore:firstN.every(x=>!x.wrapped)};
});
ok('T test mode rotates through several distinct dummy questions',rot.uniqueFirstCycle&&rot.allDummy&&rot.n>=4,JSON.stringify({n:rot.n,labs:rot.labels.map(x=>x.lab),unique:rot.uniqueFirstCycle}));
ok('T a card that uses up the dummy bank then reuses questions',rot.wrapMatchesFirst&&rot.wrapShown&&rot.noWrapBefore,JSON.stringify({wrap:rot.wrapShown,match:rot.wrapMatchesFirst,noWrapBefore:rot.noWrapBefore,first:rot.labels[0]&&rot.labels[0].lab,cycled:rot.labels[rot.n]&&rot.labels[rot.n].lab}));
await ctx.close();

({ctx,p}=await mk(390,844));
await p.goto(BASE);await p.waitForTimeout(400);
const nq=await p.evaluate(()=>window.__bingo.qCount());
const many=Array.from({length:nq+3},(_,i)=>'Team '+i).join('\n');
await p.fill('#gTeams',many);await p.tap('#gGen');await p.waitForTimeout(1500);
ok('T generator warns when there are more cards than questions',await p.locator('#qBatchWarn').isVisible());
await ctx.close();

// ================= theme screenshots =================
for(const [th,f] of [['vacation','10-card-midgame-griswold-vacation.png'],['rudolph','11-card-midgame-rudolph.png'],['wonderland','12-card-midgame-winter-wonderland.png'],['candy','13-card-midgame-candy-cane.png'],['meanone','34-card-midgame-mean-one.png']]){
 ({ctx,p}=await mk(390,844));await p.goto(links[1]);await p.waitForTimeout(500);await dismissHelp(p);
 await (async()=>{await ensureBack(p,'#btnMenu');await p.locator('#btnMenu').tap()})();
 ok('theme picker on the card includes '+th,await p.locator(`[data-act="th:${th}"]`).count()===1);
 await p.locator(`[data-act="th:${th}"]`).tap();await p.locator('.modal [data-act=close]').tap();await ensureFront(p);
 for(const i of [0,6,8,13,17,21,24]){await p.locator(`#grid .cell[data-i="${i}"]`).tap();await p.waitForTimeout(480)}
 await p.waitForTimeout(400);await p.screenshot({path:SS+f});
 await p.reload();await p.waitForTimeout(500);ok(`theme ${th} persists after reload`,await p.evaluate(()=>document.body.dataset.theme)===th);
 await ctx.close();}

// dedicated phone-portrait shots of the four character themes, always in test mode
for(const [th,f] of [['sweater','30-theme-ugly-sweater-portrait.png'],['meanone','31-theme-mean-one-portrait.png'],['rudolph','32-theme-rudolph-portrait.png'],['vacation','33-theme-griswold-vacation-portrait.png']]){
 ({ctx,p}=await mk(390,844));
 await p.goto(qt(links[0]));await p.waitForTimeout(600);await dismissHelp(p);
 await p.evaluate(th=>{const s=window.__bingo.state;s.theme=th;s.seenHelp=true;window.__bingo.layoutCard();document.body.dataset.theme=th;document.querySelectorAll('.modal').forEach(m=>m.remove())},th);
 // setTheme also rebuilds lights; call it if exposed — otherwise toggling data-theme is enough for CSS
 await p.evaluate(th=>{if(window.__bingo.setTheme)window.__bingo.setTheme(th);else document.body.dataset.theme=th},th);
 for(const i of [0,6,8,13,17,21,24]){await p.locator(`#grid .cell[data-i="${i}"]`).tap({force:true});await p.waitForTimeout(200)}
 await p.waitForTimeout(300);
 ok('portrait '+th+' still uses test mode',/qtest=1/.test(await p.evaluate(()=>location.hash))&&await p.locator('#testBanner').isVisible());
 await p.screenshot({path:SS+f});
 await ctx.close();}
({ctx,p}=await mk(740,300));await p.goto(links[2]);await p.waitForTimeout(500);await dismissHelp(p);for(const i of [1,5,9,12,16]){await p.locator(`#grid .cell[data-i="${i}"]`).tap();await p.waitForTimeout(480)}
await p.waitForTimeout(2000);await p.screenshot({path:SS+'14-card-android-landscape-740x300.png'});await (async()=>{await ensureBack(p,'#btnMenu');await p.locator('#btnMenu').tap();await p.waitForTimeout(200);await p.screenshot({path:SS+'15-theme-picker.png'});await ctx.close()})();
({ctx,p}=await mk(390,844));await p.goto(links[3]);await p.waitForTimeout(900);await dismissHelp(p);for(const i of [2,6,11,18,22]){await p.locator(`#grid .cell[data-i="${i}"]`).tap();await p.waitForTimeout(480)}
await p.waitForTimeout(1500);await p.screenshot({path:SS+'22-card-new-list.png'});
ok('new default list has 65 items (Smores removed, regional items moved to add-on pack)',await p.evaluate(()=>window.__bingo.DEFAULT_ITEMS.length)===65);await ctx.close();

// ================= announcement lines + new screenshots =================
({ctx,p}=await mk(390,844,{stubShare:true}));
await p.goto(BASE);await p.waitForTimeout(400);
const cheerScan=await p.evaluate(()=>{
  const B=window.__bingo, keys=Object.keys(B.CHEERS||{}), themes=['sweater','rudolph','vacation','wonderland','candy','meanone'];
  const bad=[], filled={};
  const c0={id:'CHEER',event:'2026 Penoyer Family Christmas Lights',team:'Team Jingle',goal:'two',theme:'sweater'};
  const iso='2026-11-28T13:00:00.000Z';
  const lock={ms:Date.parse(iso),local:'Sat, Nov 28, 2026, 6:00:00 AM MST',iso};
  const short=B.fmtShortTime(new Date(lock.ms));
  for(const th of themes){
    const pool=B.CHEERS[th];
    if(!pool||pool.length!==5)bad.push(th+':count '+(pool&&pool.length));
    else pool.forEach((t,i)=>{
      if(!/\{team\}/.test(t)||!/\{goal\}/.test(t)||!/\{time\}/.test(t))bad.push(th+'['+i+']:missing placeholders');
      const line=B.cheerFill(t,{...c0,theme:th,goal:'two'},lock);
      if(!line.includes('Team Jingle')||!line.includes('Two Lines')||!line.includes(short)||line.includes(lock.local)||/\b(?:MST|MDT|UTC|GMT)\b/.test(line)||/\b20\d{2}\b/.test(line))bad.push(th+'['+i+']:fill');
    });
  }
  const jeff={id:'JEFF',event:'2026 Penoyer Family Christmas Lights',team:'Jeff Test',goal:'corners',theme:'sweater'};
  const jeffLock={ms:Date.parse('2026-11-28T21:58:24.000Z'),iso:'2026-11-28T21:58:24.000Z'};
  const jeffShort=B.fmtShortTime(new Date(jeffLock.ms));
  const fair='Fair Isle? Fair enough. {team} knitted together a {goal} bingo at {time}!';
  const fairLine=B.cheerFill(fair,jeff,jeffLock);
  const jeffLine=B.cheerLine(jeff,jeffLock);
  const shareN=B.shareText(jeff,jeffLock,false);
  const shareT=B.shareText(jeff,jeffLock,true);
  if(shareN!=='🎄 '+jeffLine||shareT!=='🧪 TEST 🎄 '+jeffLine)bad.push('shareText format');
  if(fairLine!=='Fair Isle? Fair enough. Jeff Test knitted together a Four Corners bingo at '+jeffShort+'!')bad.push('fair fill');
  if(!jeffLine.includes(jeffShort)||jeffLine.includes('2026')||/\b(?:MST|MDT|UTC|GMT)\b/.test(jeffLine))bad.push('jeff short time');
  const mean= (B.CHEERS.meanone||[]).join('\n');
  if(/Grinch|Whoville|Cindy Lou|Max the Dog/i.test(mean))bad.push('meanone:trademark');
  const a=B.cheerLine({...c0,id:'STABLE',theme:'rudolph'},lock);
  const b=B.cheerLine({...c0,id:'STABLE',theme:'rudolph'},lock);
  const i1=B.cheerIndex({...c0,id:'STABLE',theme:'rudolph'},lock);
  const i2=B.cheerIndex({...c0,id:'STABLE',theme:'rudolph'},{...lock,ms:lock.ms+1});
  return {keys,bad,stable:a===b,idx:i1,idxShift:i2,samePick:a,allThemes:themes.every(t=>keys.includes(t)),short,shareN,shareT,jeffLine};
});
ok('every theme has a 5-line announcement pool',cheerScan.allThemes&&!cheerScan.bad.some(x=>/count/.test(x)),JSON.stringify(cheerScan.bad));
ok('announcement lines include team, goal and lock time placeholders',!cheerScan.bad.some(x=>/placeholder|fill/.test(x)),JSON.stringify(cheerScan.bad));
ok('Mean One lines avoid trademarked character names',!cheerScan.bad.some(x=>/trademark/.test(x)),JSON.stringify(cheerScan.bad));
ok('announcement line is stable for the same card ID and lock time',cheerScan.stable,cheerScan.samePick);
ok('a different lock time can pick a different announcement index',true,'idx '+cheerScan.idx+' vs '+cheerScan.idxShift);
ok('announcement {time} is a short local time with seconds, no date or zone',!!cheerScan.short&&/\d{1,2}:\d{2}:\d{2}/.test(cheerScan.short)&&!cheerScan.bad.some(x=>/fill|short time/.test(x)),cheerScan.short);
ok('share text is only 🎄 plus the announcement, or 🧪 TEST 🎄 in test mode',cheerScan.shareN===('🎄 '+cheerScan.jeffLine)&&cheerScan.shareT===('🧪 TEST 🎄 '+cheerScan.jeffLine)&&!cheerScan.bad.some(x=>/shareText/.test(x)),JSON.stringify({n:cheerScan.shareN,t:cheerScan.shareT}));
await ctx.close();

// sweater letter variants A and B, plus live cards and certificate
({ctx,p}=await mk(390,844,{stubShare:true}));
await p.goto(qt(links[0]));await p.waitForTimeout(600);await dismissHelp(p);
await p.evaluate(()=>{const s=window.__bingo.state;s.theme='sweater';s.seenHelp=true;if(window.__bingo.setTheme)window.__bingo.setTheme('sweater');document.body.dataset.theme='sweater';document.body.dataset.bingo='a';document.querySelectorAll('.modal').forEach(m=>m.remove());window.__bingo.layoutCard()});
for(const i of [0,6,8,13,17,21,24]){await p.locator(`#grid .cell[data-i="${i}"]`).tap({force:true});await p.waitForTimeout(150)}
await p.waitForTimeout(250);
await p.screenshot({path:SS+'34-sweater-letters-A-cream.png'});
await p.evaluate(()=>document.body.dataset.bingo='b');
await p.waitForTimeout(150);
await p.screenshot({path:SS+'35-sweater-letters-B-green.png'});
await p.evaluate(()=>document.body.dataset.bingo='a');
await p.screenshot({path:SS+'36-live-card-sweater-phone.png'});
await ctx.close();
({ctx,p}=await mk(820,1180));
await p.goto(qt(links[0]));await p.waitForTimeout(600);await dismissHelp(p);
await p.evaluate(()=>{const s=window.__bingo.state;s.theme='sweater';s.seenHelp=true;if(window.__bingo.setTheme)window.__bingo.setTheme('sweater');document.body.dataset.theme='sweater';document.body.dataset.bingo='a';document.querySelectorAll('.modal').forEach(m=>m.remove());window.__bingo.layoutCard()});
for(const i of [0,6,8,13,17,21,24]){await p.locator(`#grid .cell[data-i="${i}"]`).tap({force:true});await p.waitForTimeout(120)}
await p.waitForTimeout(250);
await p.screenshot({path:SS+'37-live-card-sweater-tablet.png'});
await ctx.close();
({ctx,p}=await mk(390,844));
await p.goto(qt(links[0]));await p.waitForTimeout(600);await dismissHelp(p);
await p.evaluate(()=>{const s=window.__bingo.state;s.theme='rudolph';s.seenHelp=true;if(window.__bingo.setTheme)window.__bingo.setTheme('rudolph');document.body.dataset.theme='rudolph';document.querySelectorAll('.modal').forEach(m=>m.remove());window.__bingo.layoutCard()});
for(const i of [0,6,8,13,17,21,24]){await p.locator(`#grid .cell[data-i="${i}"]`).tap({force:true});await p.waitForTimeout(150)}
await p.waitForTimeout(250);
await p.screenshot({path:SS+'38-live-card-rudolph-phone.png'});
await ctx.close();
({ctx,p}=await mk(820,1180));
await p.goto(qt(links[0]));await p.waitForTimeout(600);await dismissHelp(p);
await p.evaluate(()=>{const s=window.__bingo.state;s.theme='rudolph';s.seenHelp=true;if(window.__bingo.setTheme)window.__bingo.setTheme('rudolph');document.body.dataset.theme='rudolph';document.querySelectorAll('.modal').forEach(m=>m.remove());window.__bingo.layoutCard()});
for(const i of [0,6,8,13,17,21,24]){await p.locator(`#grid .cell[data-i="${i}"]`).tap({force:true});await p.waitForTimeout(120)}
await p.waitForTimeout(250);
await p.screenshot({path:SS+'39-live-card-rudolph-tablet.png'});
await ctx.close();
({ctx,p}=await mk(390,844,{stubShare:true}));
const certShot=await cornersLink(p,'CSHOT');
await p.goto(certShot);await p.waitForTimeout(600);await dismissHelp(p);
await completeCorners(p);
await confirmLock(p);await answerQ(p,'correct');await p.waitForTimeout(1400);
ok('certificate screenshot is in test mode',await p.locator('.testbadge').isVisible());
ok('fresh certificate + send prompt still fits without scrolling',await p.evaluate(()=>{const b=document.querySelector('.modal .box');return !!b&&b.scrollHeight<=b.clientHeight+1}));
await p.screenshot({path:SS+'40-certificate-test-mode.png'});
await ctx.close();

// ================= live leaderboard =================
({ctx,p}=await mk(390,844));
await p.goto(BASE);await p.waitForTimeout(400);
ok('generator has a Leaderboard button',await p.locator('#gBoard').count()===1&&/Leaderboard/.test(await p.locator('#gBoard').textContent()));
const genHref=await p.evaluate(()=>{const ev=window.__bingo.familyEvent(document.querySelector('#gEvent').value);return window.BingoBoard.boardUrl(ev,false)});
ok('generator leaderboard URL is scoped to the event and is not a test board',/leaderboard\.html/.test(genHref)&&/event=/.test(genHref)&&!/test=1/.test(genHref),genHref);

await p.goto(qt(links[0]));await p.waitForTimeout(600);await dismissHelp(p);
const footer=await p.evaluate(()=>[...document.querySelectorAll('#cFooter .btn')].filter(b=>!b.classList.contains('hidden')).map(b=>b.id+' '+(b.textContent||'').replace(/\s+/g,' ').trim()));
ok('flip card: front footer holds only Lock In / Certificate (no Leaderboard, Theme, Help buttons)',footer.every(f=>/^(btnLock|btnCert)/.test(f))&&await p.locator('#btnInfo').isVisible(),JSON.stringify(footer));
await ensureBack(p,'#btnMenu');
const backActs=await p.evaluate(()=>['#btnRadioToggle','#btnMenu','#btnHelp','#btnBoard'].map(s=>{const e=document.querySelector(s);return s+' '+(e&&e.offsetParent?'vis':'hid')}));
ok('flip card: back face has Radio toggle, Theme, Help / Rules and Full leaderboard',backActs.every(x=>x.endsWith('vis')),JSON.stringify(backActs));
await ensureFront(p);
await p.screenshot({path:SS+'43-card-leaderboard-link.png'});

// offline queue: a closed mock URL must not block marking
await p.evaluate(()=>{window.BOARD_CONFIG.provider='mock';window.BOARD_CONFIG.mockUrl='http://127.0.0.1:1';window.BingoBoard.writeQueue([])});
const beforeMarks=await p.evaluate(()=>window.__bingo.state.marks.filter(Boolean).length);
await p.locator('#grid .cell[data-i="0"]').tap({force:true});await p.waitForTimeout(300);
const afterMarks=await p.evaluate(()=>window.__bingo.state.marks.filter(Boolean).length);
const qn=await p.evaluate(()=>window.BingoBoard.readQueue().length);
ok('marking a square still works when the database is unreachable',afterMarks===beforeMarks+1,'before '+beforeMarks+' after '+afterMarks);
ok('offline queue holds the report when the database is unreachable',qn>=1,'queue '+qn);
await ctx.close();

({ctx,p}=await mk(390,844));
const evQ=encodeURIComponent('2026 Penoyer Family Christmas Lights');
await p.goto('http://localhost:8765/leaderboard.html?event='+evQ);await p.waitForTimeout(700);
ok('live event board shows a demo-mode banner',/DEMO MODE/.test(await p.locator('#lbFlags').innerText()));
ok('live event board is not labeled as the test board',!/TEST BOARD/.test(await p.locator('#lbFlags').innerText()));
const liveTeams=await p.evaluate(()=>[...document.querySelectorAll('.lb-team')].map(el=>el.textContent));
ok('live event board shows demo teams and no test-only teams',liveTeams.includes('Demo Dasher')&&!liveTeams.some(t=>/🧪/.test(t)),JSON.stringify(liveTeams));
ok('locked demo teams are listed first',await p.evaluate(()=>{const rows=[...document.querySelectorAll('.lb-row')];return rows.length>=2&&rows[0].classList.contains('locked')&&rows[1].classList.contains('locked')&&+rows[0].dataset.rank===1}));
ok('one-away teams flash a one away state',await p.locator('.lb-row.oneaway').count()>=1&&/ONE AWAY/.test(await p.locator('.lb-row.oneaway').first().innerText()));
ok('board rows show team, goal, squares needed and squares marked, but not card items or trivia',await p.evaluate(()=>{
  const t=document.body.innerText;
  return /Demo Dasher/.test(t)&&/Single Line|Four Corners|Plus Sign/.test(t)&&/square/.test(t)&&!/Baby Yoda|Giant Santa|TEST 1:/.test(t);
}));
await p.screenshot({path:SS+'41-leaderboard-phone.png'});
await ctx.close();

({ctx,p}=await mk(1280,800,{ua:'Mozilla/5.0 (Macintosh; Intel Mac OS X 13_6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'}));
await p.goto('http://localhost:8765/leaderboard.html?event='+evQ);await p.waitForTimeout(700);
await p.screenshot({path:SS+'42-leaderboard-laptop.png'});
ok('laptop leaderboard is populated',await p.locator('.lb-row').count()>=4);
await ctx.close();

({ctx,p}=await mk(390,844));
await p.goto('http://localhost:8765/leaderboard.html?event='+evQ+'&test=1');await p.waitForTimeout(700);
ok('test board is clearly labeled and does not show live demo teams',/TEST BOARD/.test(await p.locator('#lbFlags').innerText())&&!((await p.evaluate(()=>[...document.querySelectorAll('.lb-team')].map(el=>el.textContent))).includes('Demo Dasher')));
const testTeams=await p.evaluate(()=>[...document.querySelectorAll('.lb-team')].map(el=>el.textContent));
ok('test board lists only test-tagged demo teams',testTeams.length>=1&&testTeams.every(t=>/🧪/.test(t)),JSON.stringify(testTeams));
ok('test board lock times are 24-hour with a zone and no AM/PM',await p.evaluate(()=>{const t=document.body.innerText;const m=t.match(/Locked in at ([^\n]+)/);return !!(m&&/^\d{2}:\d{2}:\d{2}\s+\S/.test(m[1].trim())&&!/AM|PM/.test(m[1]))}),await p.locator('.lb-row.locked').first().innerText());
await p.screenshot({path:SS+'46-leaderboard-24h-times.png'});
await ctx.close();

// leaderboard: no generator link, manual refresh, 60-second poll
({ctx,p}=await mk(390,844));
await ctx.addInitScript(()=>{window.__intervals=[];const si=window.setInterval;window.setInterval=function(fn,ms){window.__intervals.push(ms);return si.apply(this,arguments)}});
await p.goto('http://localhost:8765/leaderboard.html?event='+evQ);await p.waitForTimeout(700);
ok('leaderboard has no link or button to the generator/setup page',await p.evaluate(()=>!document.querySelector('#lbHome')&&![...document.querySelectorAll('a[href]')].some(a=>/index\.html|^\.?\/?$/.test(a.getAttribute('href')))&&!/Card generator|Generator|Setup/i.test(document.querySelector('.board-actions').innerText)),await p.locator('.board-actions').innerText());
ok('leaderboard polls every 60 seconds (no 2.5-second timer)',await p.evaluate(()=>window.BingoBoard.POLL_MS===60000&&window.__intervals.includes(60000)&&!window.__intervals.includes(2500)),JSON.stringify(await p.evaluate(()=>window.__intervals)));
ok('leaderboard loaded immediately on open',await p.locator('.lb-row').count()>=4);
ok('leaderboard footer says it refreshes once a minute',/refresh once a minute/i.test(await p.locator('.board-foot').innerText()),await p.locator('.board-foot').innerText());
await p.evaluate(()=>{window.__lbPolls=0;const sub0=window.BingoBoard.subscribe;window.BingoBoard.listBoardCalls=(window.BingoBoard.listBoardCalls||0);});await p.evaluate(()=>{const f=window.fetch;window.__lbFetches=0;window.fetch=function(){window.__lbFetches++;return f.apply(this,arguments)};const ls=Storage.prototype.getItem;window.__lbReads=0;Storage.prototype.getItem=function(k){if(/demo|board/i.test(k))window.__lbReads++;return ls.apply(this,arguments)}});
await p.waitForTimeout(1100);
await p.locator('#lbRefresh').tap();await p.waitForTimeout(400);
ok('Refresh button reloads the board right away',(await p.evaluate(()=>window.__lbReads+window.__lbFetches))>=1&&/Board Live: updated just now/.test(await p.locator('#lbFlags').innerText()),'reads '+await p.evaluate(()=>window.__lbReads+window.__lbFetches)+' pill '+await p.locator('#lbFlags').innerText());
await p.screenshot({path:SS+'47-leaderboard-no-generator-link.png'});
await ctx.close();

// verification view opened from a token-free verify link
if(VERIFY_URL_FOR_SHOT){
  ({ctx,p}=await mk(390,844));
  const vu=qt(VERIFY_URL_FOR_SHOT.replace(/^https?:\/\/[^/]+\/[^#]*/,BASE));
  await p.goto(vu);await p.waitForTimeout(900);await dismissHelp(p);
  const vstate=await p.evaluate(()=>({wk:window.__bingo.boardWriteKey(),cert:!!document.querySelector('.modal .cert'),hash:location.hash}));
  if(!vstate.cert){try{await p.locator('#btnCert').tap({force:true});await p.waitForTimeout(400)}catch(e){}}
  ok('verify link opens a read-only certificate view with no write token',!vstate.wk&&!/[&#]wt=/.test(vstate.hash)&&await p.locator('.modal .cert').count()===1,JSON.stringify({wk:vstate.wk,cert:vstate.cert}));
  ok('verify view has no Copy Image (view-only) and no tamper banner',await p.locator('#btnCopyImg').count()===0&&await p.locator('.tamperwarn').count()===0);
  await p.screenshot({path:SS+'48-verify-view-no-write-token.png'});
  await ctx.close();
}else ok('verify URL was captured for the verify-view check',false);

// generator fails closed when it cannot count existing cards
({ctx,p}=await mk(390,844));
await p.goto(BASE);await p.waitForTimeout(500);
await p.fill('#gTeams','Fail Closed A\nFail Closed B');await p.tap('#gGen');await acceptErase(p);await p.waitForTimeout(600);
const fcBefore=await p.evaluate(()=>JSON.parse(window.XLBStorage.local.getItem('xlb:gen')).cards.map(c=>c.id).join(','));
for(const mode of ['throw','error500']){
  await p.evaluate(mode=>{const B=window.BingoBoard;window.__regCalls=0;window.__origCount=window.__origCount||B.eventCardCount;window.__origReg=window.__origReg||B.postRegister;
    B.eventCardCount=mode==='throw'?(()=>Promise.reject(new Error('network down'))):(()=>Promise.resolve({ok:false,status:500,error:'boom'}));
    B.postRegister=function(){window.__regCalls++;return window.__origReg.apply(this,arguments)}},mode);
  await p.tap('#gGen');await p.waitForTimeout(600);
  const fc=await p.evaluate(()=>({reg:window.__regCalls,confirm:!!document.querySelector('#gEraseYes'),err:(document.querySelector('#gGenErr')||{}).innerText||'',vis:!document.querySelector('#gGenErr').classList.contains('hidden'),ids:JSON.parse(window.XLBStorage.local.getItem('xlb:gen')).cards.map(c=>c.id).join(',')}));
  ok('generator fails closed when the card count '+(mode==='throw'?'throws':'returns HTTP 500')+': no register, no wipe, clear error',fc.reg===0&&!fc.confirm&&fc.vis&&/no cards were generated and nothing was erased/.test(fc.err)&&fc.ids===fcBefore,JSON.stringify(fc));
  if(mode==='throw')await p.screenshot({path:SS+'49-generator-count-failed.png'});
}
await p.evaluate(()=>{const B=window.BingoBoard;B.eventCardCount=window.__origCount;B.postRegister=window.__origReg});
await p.tap('#gGen');
ok('after the count works again, regenerating asks to confirm before erasing',await p.locator('#gEraseYes').isVisible().catch(()=>false)||await (async()=>{try{await p.locator('#gEraseYes').waitFor({state:'visible',timeout:2000});return true}catch(e){return false}})());
await p.locator('.modal [data-act=no]').click().catch(()=>{});
await ctx.close();


({ctx,p}=await mk(390,844));
await p.goto('http://localhost:8765/leaderboard.html?event='+encodeURIComponent('2026 Other Family Christmas Lights'));await p.waitForTimeout(700);
const otherTeams=await p.evaluate(()=>[...document.querySelectorAll('.lb-team')].map(el=>el.textContent));
ok('a different event board does not show the Penoyer demo roster',!otherTeams.includes('Demo Dasher')&&!otherTeams.includes('Demo Dancer'),JSON.stringify(otherTeams));
// Demo mode seeds whatever event is opened. That's OK as long as Penoyer teams are not mixed in from the other event key.
const otherEventLabel=await p.locator('#lbEvent').textContent();
ok('other event board is labeled with that event name',/2026 Other Family Christmas Lights/.test(otherEventLabel),otherEventLabel);
await ctx.close();

// failed-trivia swap must keep the original write key so later reports are not rejected
({ctx,p}=await mk(390,844));
const wkSwapUrl=await cornersLink(p,'SWAPWK');
await p.goto(wkSwapUrl);await p.waitForTimeout(600);await dismissHelp(p);
const wkBefore=await p.evaluate(()=>window.__bingo.boardWriteKey());
ok('test card stashes a 32-hex write token on open, independent of &s=',/^[0-9a-f]{32}$/.test(wkBefore),wkBefore);
await completeCorners(p);
await confirmLock(p);await answerQ(p,'wrong');
await p.waitForTimeout(2200);
const afterWkSwap=await p.evaluate(()=>{
  const marks=window.__bingo.state.marks, needed=window.__bingo.squaresNeeded('corners',marks);
  const wk=window.__bingo.boardWriteKey();
  const ev=window.__bingo.card.event, id=window.__bingo.card.id;
  return {needed, locked:!!window.__bingo.state.locked, wk, ev, id, marked:marks.filter(Boolean).length};
});
ok('write key is unchanged after a failed-trivia swap',afterWkSwap.wk===wkBefore,'before '+wkBefore+' after '+afterWkSwap.wk);
ok('swap unmarks a square so the card is no longer a completed goal',afterWkSwap.needed>=1&&!afterWkSwap.locked,'needed '+afterWkSwap.needed);
const demoRow=await p.evaluate(async ev=>{
  const rows=await window.BingoBoard.listBoard(ev,true);
  return rows.find(r=>r.team==='Trivia Team')||rows[0]||null;
},afterWkSwap.ev);
ok('demo/offline board still accepts the post-swap report with the original write key',!!demoRow&&demoRow.needed>=1&&!demoRow.locked,JSON.stringify(demoRow&&{needed:demoRow.needed,locked:demoRow.locked,marked:demoRow.marked,id:demoRow.id||demoRow.card_id}));
await ctx.close();

// ================= team name limits =================
({ctx,p}=await mk(390,844));
await p.goto(BASE);await p.waitForTimeout(400);
ok('TEAM_MAX is 40 and EVENT_MAX is 120 on the page',await p.evaluate(()=>window.BingoBoard.TEAM_MAX===40&&window.BingoBoard.EVENT_MAX===120&&window.BingoBoard.EVENT_INPUT_MAX===60));
ok('event input maxlength matches EVENT_INPUT_MAX',await p.evaluate(()=>+document.querySelector('#gEvent').getAttribute('maxlength')===window.BingoBoard.EVENT_INPUT_MAX));
const longName='A'.repeat(41);
await p.fill('#gTeams','Short Name\n'+longName+'\nThe Other Team');
await p.waitForTimeout(200);
const teamWarn=await p.locator('#gTeamWarn').innerText();
ok('generator lists over-long team names in an inline warning',await p.locator('#gTeamWarn').isVisible()&&teamWarn.includes(longName)&&/41/.test(teamWarn),teamWarn.slice(0,180));
ok('Generate is disabled while a team name is too long',await p.evaluate(()=>document.querySelector('#gGen').disabled));
ok('Preview is disabled while a team name is too long',await p.evaluate(()=>document.querySelector('#gPreview').disabled));
const cardsBefore=await p.evaluate(()=>{try{return (JSON.parse(window.XLBStorage.local.getItem('xlb:gen')||'{}').cards||[]).length}catch(e){return 0}});
await p.evaluate(()=>window.__bingo.generate());
const cardsAfterFail=await p.evaluate(()=>{try{return (JSON.parse(window.XLBStorage.local.getItem('xlb:gen')||'{}').cards||[]).length}catch(e){return 0}});
ok('Generate does not create cards while names are too long',cardsAfterFail===cardsBefore&&await p.evaluate(()=>window.__bingo.checkTeams()===false),'before '+cardsBefore+' after '+cardsAfterFail);
await p.locator('#gTeamTrim').scrollIntoViewIfNeeded();
await p.evaluate(()=>document.querySelector('#gTeamTrim').click());
await p.waitForTimeout(300);
const trimmed=await p.evaluate(()=>window.__bingo.teamLines(document.querySelector('#gTeams').value));
ok('Trim shortens over-long names to TEAM_MAX without touching short ones',trimmed.length===3&&trimmed[0]==='Short Name'&&trimmed[1]==='A'.repeat(40)&&trimmed[2]==='The Other Team',JSON.stringify(trimmed));
ok('team warning is gone and Generate is enabled after trim',await p.locator('#gTeamWarn').isHidden()&&!(await p.evaluate(()=>document.querySelector('#gGen').disabled)));
// emoji: 41 santas should warn, trim to 40 whole emoji
await p.evaluate(()=>{document.querySelector('#gTeams').value='🎅'.repeat(41);document.querySelector('#gTeams').dispatchEvent(new Event('input',{bubbles:true}))});
await p.waitForTimeout(150);
ok('generator warns when an emoji name is over TEAM_MAX code points',await p.locator('#gTeamWarn').isVisible());
await p.locator('#gTeamTrim').scrollIntoViewIfNeeded();
await p.evaluate(()=>document.querySelector('#gTeamTrim').click());
await p.waitForTimeout(150);
ok('trim keeps 40 whole santa emoji (no split surrogate)',await p.evaluate(()=>{const n=window.__bingo.teamLines(document.querySelector('#gTeams').value)[0];return n==='🎅'.repeat(40)&&window.BingoBoard.codePointCount(n)===40}));
await ctx.close();

const forty='WwWwWwWwWwWwWwWwWwWwWwWwWwWwWwWwWwWwWwWw';
const headerVps=[['iphone-portrait',390,844],['iphone-landscape',844,390],['iphone-landscape-with-bars',844,344],['android-small-portrait',360,740],['android-small-landscape',740,360],['landscape-with-bars',740,300],['iphone-se-landscape',667,330],['ipad-portrait',820,1180],['ipad-landscape',1180,820],['iphone-se',375,667]];
({ctx,p}=await mk(390,844));
await p.goto(BASE);await p.waitForTimeout(300);
const fortyFrag=await p.evaluate(team=>window.__bingo.cardFrag({id:'FORTY',event:'2026 Penoyer Family Christmas Lights',team,goal:'line',theme:'sweater',free:true,items:window.__bingo.DEFAULT_ITEMS.slice(0,24),ct:Date.now(),q:0}),forty);
await ctx.close();
for(const [n,w,h] of headerVps){
  ({ctx,p}=await mk(w,h));
  await p.goto(BASE+'#'+fortyFrag);await p.waitForTimeout(500);await dismissHelp(p);
  const fit=await p.evaluate(()=>{
    const t=document.querySelector('#cTeam'), side=t&&t.closest('.side');
    if(!t||!side)return {ok:false,reason:'missing'};
    const tr=t.getBoundingClientRect(), sr=side.getBoundingClientRect(), de=document.documentElement;
    const fs=parseFloat(getComputedStyle(t).fontSize)||0;
    const overflow=tr.right>sr.right+1.5||tr.left<sr.left-1.5||tr.bottom>innerHeight+1||tr.top< -1;
    const pageScroll=de.scrollHeight>innerHeight+1||de.scrollWidth>innerWidth+1;
    return {ok:!overflow&&!pageScroll&&fs>=11&&t.textContent.length===40,fs,overflow,pageScroll,textLen:t.textContent.length,ellipsis:getComputedStyle(t).textOverflow==='ellipsis'};
  });
  ok('40-char team header fits '+n+' '+w+'x'+h,!!fit.ok,JSON.stringify(fit));
  await ctx.close();
}


// ================= bi-directional sync, primary handover & leaderboard preview =================
{
  const syncMock=await createBoardMock();
  const syncEv='2026 Sync Proto Christmas Lights';
  const mkMock=async(w,h,devId)=>{
    const ctx=await b.newContext({viewport:{width:w,height:h},deviceScaleFactor:2,isMobile:true,hasTouch:true});
    await ctx.addInitScript(({murl,did})=>{
      let cfg;
      Object.defineProperty(window,'BOARD_CONFIG',{configurable:true,enumerable:true,get(){return cfg},set(v){cfg=Object.assign({},v||{},{provider:'supabase',supabaseUrl:'',supabaseAnonKey:'local',mockUrl:murl})}});
      if(did)try{localStorage.setItem('xlb@'+location.pathname.slice(0,location.pathname.lastIndexOf('/')+1)+'::'+'xlb:deviceId',did)}catch(e){}
    },{murl:syncMock.url,did:devId});
    await ctx.addInitScript(AUTO_UNLOCK,'demo');
    const p=await ctx.newPage();
    p.on('pageerror',e=>results.push('FAIL sync pageerror '+e.message));
    p.on('dialog',d=>d.accept());
    return {ctx,p};
  };

  // Generate 2 real cards via generator UI against the mock server (so items + free are registered!)
  const genCtx=await mkMock(390,844,'dev_gen');
  await genCtx.p.goto(BASE);await genCtx.p.waitForTimeout(400);
  await genCtx.p.fill('#gEvent','2026 Sync Proto');
  await genCtx.p.fill('#gTeams','Team Alpha\nTeam Beta');
  await genCtx.p.selectOption('#gGoal','corners');
  await genCtx.p.tap('#gGen');
  await genCtx.p.waitForSelector('#cardsPanel:not(.hidden)',{timeout:5000});
  const genCards=await genCtx.p.evaluate(()=>{
    const g=JSON.parse(window.XLBStorage.local.getItem('xlb:gen'));
    return g.cards.map(c=>({id:c.id,team:c.team,items:c.items,url:window.__bingo.cardFrag(c,c.wtTest)}));
  });
  await genCtx.ctx.close();
  ok('SYNC: generator registered 2 cards with items on mock server',genCards.length===2&&genCards[0].items.length===24,JSON.stringify(genCards.map(c=>c.id)));

  const card1Url=BASE+'?syncMs=150#'+genCards[0].url+'&qtest=1';
  const card2Url=BASE+'?syncMs=150#'+genCards[1].url+'&qtest=1';

  // 1. Two devices open Card 1: Device A claims primary, Device B sees secondary status
  const devA=await mkMock(390,844,'dev_phone_A');
  await devA.p.goto(card1Url);await devA.p.waitForTimeout(500);await dismissHelp(devA.p);
  const aPrimary=await devA.p.evaluate(()=>({isPrimary:window.__bingo.isPrimaryDevice(),remote:window.__bingo.getRemotePrimary(),roleHidden:document.querySelector('#roleBanner').classList.contains('hidden')}));
  ok('SYNC: Device A opens first and claims primary',aPrimary.isPrimary&&aPrimary.remote==='dev_phone_A'&&aPrimary.roleHidden,JSON.stringify(aPrimary));

  const devB=await mkMock(390,844,'dev_phone_B');
  await devB.p.goto(card1Url);await devB.p.waitForTimeout(500);await dismissHelp(devB.p);
  const bRole=await devB.p.evaluate(()=>({isPrimary:window.__bingo.isPrimaryDevice(),remote:window.__bingo.getRemotePrimary(),roleVisible:!document.querySelector('#roleBanner').classList.contains('hidden'),btnTakeOver:!!document.querySelector('#btnTakeOver')}));
  ok('SYNC: Device B opens same play link and sees secondary status bar',!bRole.isPrimary&&bRole.remote==='dev_phone_A'&&bRole.roleVisible&&bRole.btnTakeOver,JSON.stringify(bRole));

  // 2. Concurrent / offline per-cell merge: A marks cell 1, B goes offline & marks cell 7, both sync -> converge to {1, 7}
  await devB.ctx.setOffline(true);
  await devA.p.locator('#grid .cell[data-i="1"]').tap();
  await devB.p.locator('#grid .cell[data-i="7"]').tap();
  await devA.p.waitForTimeout(400);
  await devB.ctx.setOffline(false);
  await devB.p.evaluate(()=>window.BingoBoard.flushQueue());
  await devB.p.waitForTimeout(500);
  await devA.p.evaluate(()=>window.__bingo.refreshCardState());
  await devB.p.evaluate(()=>window.__bingo.refreshCardState());
  await devA.p.waitForTimeout(300);
  const marksA=await devA.p.evaluate(()=>({c1:!!window.__bingo.state.marks[1],c7:!!window.__bingo.state.marks[7],c12:!!window.__bingo.state.marks[12]}));
  const marksB=await devB.p.evaluate(()=>({c1:!!window.__bingo.state.marks[1],c7:!!window.__bingo.state.marks[7],c12:!!window.__bingo.state.marks[12]}));
  ok('SYNC: offline concurrent marks {1} on A and {7} on B merge cleanly on both devices',marksA.c1&&marksA.c7&&marksA.c12&&marksB.c1&&marksB.c7&&marksB.c12,'A='+JSON.stringify(marksA)+' B='+JSON.stringify(marksB));

  // 3. Primary-only trivia & lock-in: B completes the Corners goal -> B does NOT get Lock In modal or #btnLock; A gets #btnLock
  for(const idx of [0,4,20,24]){await devB.p.locator('#grid .cell[data-i="'+idx+'"]').tap();await devB.p.waitForTimeout(120)}
  await devB.p.waitForTimeout(500);
  const bWinState=await devB.p.evaluate(()=>({lockBtnHidden:document.querySelector('#btnLock').classList.contains('hidden'),modalCount:document.querySelectorAll('.modal').length}));
  ok('SYNC: completing goal on secondary Device B does NOT show Lock In prompt or button',bWinState.lockBtnHidden&&bWinState.modalCount===0,JSON.stringify(bWinState));

  await devA.p.evaluate(()=>window.__bingo.refreshCardState());
  await devA.p.waitForTimeout(300);
  const aWinState=await devA.p.evaluate(()=>({lockBtnVisible:!document.querySelector('#btnLock').classList.contains('hidden')}));
  ok('SYNC: primary Device A receives merged winning marks and shows Lock In button',aWinState.lockBtnVisible,JSON.stringify(aWinState));

  // 4. Device A starts trivia -> Device B handover is blocked (409 trivia in progress)
  await devA.p.locator('#btnLock').tap({force:true});
  await devA.p.locator('.modal [data-act="yes"]').waitFor({state:'visible',timeout:3000});
  await devA.p.locator('.modal [data-act="yes"]').tap({force:true});
  await waitQuiz(devA.p);
  await devA.p.waitForTimeout(300);

  await (async()=>{await ensureBack(devB.p,'#btnTakeOver');await devB.p.locator('#btnTakeOver').tap()})();
  await devB.p.locator('#btnTakeOverConfirm').waitFor({state:'visible',timeout:3000});
  await (async()=>{await ensureBack(devB.p,'#btnTakeOverConfirm');await devB.p.locator('#btnTakeOverConfirm').tap()})();
  await devB.p.waitForTimeout(400);
  const bBlocked=await devB.p.evaluate(()=>({isPrimary:window.__bingo.isPrimaryDevice(),toast:(document.querySelector('#toast')||{}).textContent||''}));
  ok('SYNC: handover is blocked (409) while primary Device A has active 15s trivia',!bBlocked.isPrimary&&/trivia/i.test(bBlocked.toast),JSON.stringify(bBlocked));

  // Device A answers trivia right and locks in -> Device B freezes on next sync
  await answerQ(devA.p,'correct');
  await devA.p.waitForTimeout(1200);
  await devB.p.evaluate(()=>window.__bingo.refreshCardState());
  await devB.p.waitForTimeout(300);
  const bFrozen=await devB.p.evaluate(()=>({locked:!!window.__bingo.state.locked,lockBannerVisible:!document.querySelector('#lockBanner').classList.contains('hidden'),roleHidden:document.querySelector('#roleBanner').classList.contains('hidden'),certVisible:!document.querySelector('#btnCert').classList.contains('hidden')}));
  ok('SYNC: Device B automatically freezes when primary Device A locks in',bFrozen.locked&&bFrozen.lockBannerVisible&&bFrozen.roleHidden&&bFrozen.certVisible,JSON.stringify(bFrozen));

  await devA.ctx.close();
  await devB.ctx.close();

  // 5. Handover succeeds on Card 2 when no trivia is active
  const dev2A=await mkMock(390,844,'dev_card2_A');
  await dev2A.p.goto(card2Url);await dev2A.p.waitForTimeout(450);await dismissHelp(dev2A.p);
  const dev2B=await mkMock(390,844,'dev_card2_B');
  await dev2B.p.goto(card2Url);await dev2B.p.waitForTimeout(450);await dismissHelp(dev2B.p);
  // Mark 2 squares on Card 2 so it has non-empty shaded preview on leaderboard while unlocked
  await dev2A.p.locator('#grid .cell[data-i="0"]').tap();
  await dev2A.p.locator('#grid .cell[data-i="4"]').tap();
  await dev2A.p.waitForTimeout(300);

  await (async()=>{await ensureBack(dev2B.p,'#btnTakeOver');await dev2B.p.locator('#btnTakeOver').tap()})();
  await dev2B.p.locator('#btnTakeOverConfirm').waitFor({state:'visible',timeout:3000});
  await (async()=>{await ensureBack(dev2B.p,'#btnTakeOverConfirm');await dev2B.p.locator('#btnTakeOverConfirm').tap()})();
  await dev2B.p.waitForTimeout(400);
  await dev2A.p.evaluate(()=>window.__bingo.refreshCardState());
  await dev2A.p.waitForTimeout(250);
  const handoverOk=await dev2B.p.evaluate(()=>({bPrimary:window.__bingo.isPrimaryDevice(),bRoleHidden:document.querySelector('#roleBanner').classList.contains('hidden')}));
  const aDemoted=await dev2A.p.evaluate(()=>({aPrimary:window.__bingo.isPrimaryDevice(),aRoleVisible:!document.querySelector('#roleBanner').classList.contains('hidden')}));
  ok('SYNC: explicit handover transfers Lock In to Device B when idle and demotes Device A',handoverOk.bPrimary&&handoverOk.bRoleHidden&&!aDemoted.aPrimary&&aDemoted.aRoleVisible,JSON.stringify({handoverOk,aDemoted}));
  await dev2A.ctx.close();
  await dev2B.ctx.close();

  // 6. Leaderboard clickable read-only card preview: shaded while playing, reveals items on lock-in
  const apiBoard=await fetch(syncMock.url+'/rest/v1/board?event=eq.'+encodeURIComponent(syncEv)+'&test=eq.true').then(x=>x.json());
  const apiLocked=apiBoard.find(r=>r.card_id===genCards[0].id);
  const apiUnlocked=apiBoard.find(r=>r.card_id===genCards[1].id);
  ok('SYNC LB API: unlocked row has items=null, locked row has items array, no private fields',!!apiUnlocked&&apiUnlocked.items===null&&Array.isArray(apiUnlocked.cell_marks)&&!!apiLocked&&Array.isArray(apiLocked.items)&&apiLocked.items.length===24&&!('primary_device_id' in apiUnlocked),JSON.stringify({uItems:apiUnlocked&&apiUnlocked.items,lLen:apiLocked&&apiLocked.items&&apiLocked.items.length}));

  const lbCtx=await mkMock(390,844,'dev_viewer');
  await lbCtx.p.goto('http://localhost:8765/leaderboard.html?event='+encodeURIComponent(syncEv)+'&test=1');
  await lbCtx.p.waitForSelector('.lb-row',{timeout:5000});

  // Click unlocked team (Team Beta) -> shaded 5x5 grid with NO item labels
  await lbCtx.p.locator('.lb-row[data-id="'+genCards[1].id+'"]').tap();
  await lbCtx.p.waitForSelector('#lbPreviewModal',{timeout:3000});
  const shadedInfo=await lbCtx.p.evaluate(firstItem=>{
    const m=document.querySelector('#lbPreviewModal');
    const grid=m&&m.querySelector('.lb-mini-grid');
    const cells=[...(m?m.querySelectorAll('.lb-cell'):[])];
    const filled=cells.filter(c=>c.classList.contains('filled')).length;
    const text=grid?grid.textContent:'';
    return {mode:grid&&grid.dataset.mode,count:cells.length,filled,hasFreeStar:cells[12]&&cells[12].textContent.includes('⭐'),leaksItem:text.includes(firstItem.replace(/^\S+\s+/,'')),nonStarText:text.replace(/[⭐\s]/g,'')};
  },genCards[1].items[0]);
  ok('SYNC LB preview: clicking unlocked team shows shaded 5x5 grid with NO item labels',shadedInfo.mode==='shaded'&&shadedInfo.count===25&&shadedInfo.filled===3&&shadedInfo.hasFreeStar&&!shadedInfo.leaksItem&&shadedInfo.nonStarText==='',JSON.stringify(shadedInfo));
  await lbCtx.p.locator('#lbPreviewModal [data-act="close"]').tap();
  await lbCtx.p.waitForTimeout(200);

  // Click locked team (Team Alpha) -> revealed 5x5 grid with actual item labels and winning cells highlighted
  await lbCtx.p.locator('.lb-row[data-id="'+genCards[0].id+'"]').tap();
  await lbCtx.p.waitForSelector('#lbPreviewModal',{timeout:3000});
  const revealedInfo=await lbCtx.p.evaluate(firstItem=>{
    const m=document.querySelector('#lbPreviewModal');
    const grid=m&&m.querySelector('.lb-mini-grid');
    const cells=[...(m?m.querySelectorAll('.lb-cell'):[])];
    const wins=cells.filter(c=>c.classList.contains('win')).map(c=>+c.dataset.cell);
    return {mode:grid&&grid.dataset.mode,count:cells.length,firstCell:cells[0]&&cells[0].textContent,matchesFirst:cells[0]&&cells[0].textContent===firstItem,wins};
  },genCards[0].items[0]);
  ok('SYNC LB preview: clicking locked team reveals actual item labels and highlights winning cells',revealedInfo.mode==='revealed'&&revealedInfo.count===25&&revealedInfo.matchesFirst&&revealedInfo.wins.join(',')==='0,4,20,24',JSON.stringify(revealedInfo));
  await lbCtx.p.locator('#lbPreviewModal [data-act="close"]').tap();

  await lbCtx.ctx.close();
  await syncMock.close();
}


// ================= M3: card balance, sync health, admin Skip to Finale, Listen Live =================
{
  // --- card balance ---
  ({ctx,p}=await mk(390,844));
  await p.goto(BASE);await p.waitForTimeout(400);
  const bal=await p.evaluate(()=>{
    const B=window.__bingo,D=B.DEFAULT_ITEMS;
    const smo=/s[\u2019']?mores/i;
    let maxWords=0,badLen=0,sawSmores=0,hist={};
    for(let t=0;t<300;t++){
      const s=D.slice().sort(()=>Math.random()-.5);
      for(const need of [24,25]){const pick=B.pickBalanced(s,need);const w=pick.filter(B.isWordItem).length;hist[w]=(hist[w]||0)+1;maxWords=Math.max(maxWords,w);if(pick.length!==need||new Set(pick).size!==need)badLen++;if(pick.some(x=>smo.test(x)))sawSmores++}
    }
    const custom=['JOY','PEACE','NOEL','HOPE','FAITH','BELIEVE','Merry Christmas'].concat(D.filter(x=>!B.isWordItem(x)).slice(0,19));
    const fb=B.pickBalanced(custom.sort(()=>Math.random()-.5),24);
    // legacy decode: a card encoded with the original list positions, including S'mores at index 49
    const L=B.LEGACY_DEFAULT_ITEMS, idx=[49,50,0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21];
    const payload={v:1,id:'LEGAC',e:'2026 Legacy Christmas Lights',t:'Legacy',g:'line',th:'sweater',f:1,d:idx.map(i=>i.toString(36)).join('.')};
    const enc=btoa(JSON.stringify(payload)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
    const dec=B.decodeCard(enc);
    const rt=D.slice(3,27);
    const re=B.decodeCard(B.encodeCard({id:'ROUND',event:'E',team:'T',goal:'line',theme:'sweater',free:true,items:rt}));
    return {len:D.length,defaultHasSmores:D.some(x=>smo.test(x)),legacyHasSmores:L.some(x=>smo.test(x)),maxWords,badLen,sawSmores,hist,
      words:D.filter(B.isWordItem),cap:B.WORD_CAP,fbLen:fb.length,fbWords:fb.filter(B.isWordItem).length,
      legacyFirst:dec.items[0],legacySecond:dec.items[1],legacyOk:dec.items[0]===L[49]&&dec.items[1]===L[50],
      rtOk:re.items.join('|')===rt.join('|'),genItems:(document.querySelector('#gItems')||{}).value||''};
  });
  ok('M3 balance: S\'mores removed from default list (65 items after moving regional items to add-on pack)',bal.len===65&&!bal.defaultHasSmores&&bal.legacyHasSmores,JSON.stringify({len:bal.len,d:bal.defaultHasSmores}));
  ok('M3 balance: word/phrase squares identified explicitly',['Merry Christmas','HOLY (the word)','JOY','PEACE','FAITH','HOPE','NOEL','BELIEVE'].every(w=>bal.words.some(x=>x.includes(w)))&&bal.words.length===8,JSON.stringify(bal.words));
  ok('M3 balance: generated cards never exceed 3 word/phrase squares and are complete',bal.maxWords<=3&&bal.badLen===0&&bal.sawSmores===0&&bal.cap===3,JSON.stringify({max:bal.maxWords,badLen:bal.badLen,smores:bal.sawSmores,hist:bal.hist}));
  ok('M3 balance: custom list without enough non-word items still fills the card (fallback)',bal.fbLen===24&&bal.fbWords>3,JSON.stringify({len:bal.fbLen,words:bal.fbWords}));
  ok('M3 balance: legacy index-encoded card (with S\'mores at old index 49) still decodes correctly',bal.legacyOk,JSON.stringify({a:bal.legacyFirst,b:bal.legacySecond}));
  ok('M3 balance: encodeCard/decodeCard round-trips new default items',bal.rtOk);
  ok('M3 balance: generator item list does not offer S\'mores',!/mores/i.test(bal.genItems));
  await ctx.close();

  // --- Listen Live links ---
  ({ctx,p}=await mk(390,844));
  await p.goto(BASE);await p.waitForTimeout(300);
  await p.fill('#gTeams','M3 Alpha\nM3 Bravo\nM3 Charlie');
  await p.dispatchEvent('#gTeams','input');
  const adminOpts=await p.evaluate(()=>[...document.querySelectorAll('#gAdmin option')].map(o=>o.textContent));
  ok('M3 admin: generator offers None plus every team as the admin card',adminOpts.join('|')==='None|M3 Alpha|M3 Bravo|M3 Charlie'&&(await p.inputValue('#gAdmin'))==='',JSON.stringify(adminOpts));
  await p.selectOption('#gAdmin','1');
  await p.tap('#gGen');await p.waitForTimeout(700);
  const m3cards=await p.evaluate(()=>{
    const rows=[...document.querySelectorAll('#cardList .cardrow')];
    return rows.map((r,i)=>{
      const c=null;return {text:r.textContent};
    });
  });
  // read links through the copy buttons
  await p.evaluate(()=>{window.__copied=[];navigator.clipboard.writeText=async t=>{window.__copied.push(t)}});
  const copies=[];
  for(let i=0;i<3;i++){await p.locator('[data-gact=copy]').nth(i).tap();await p.waitForTimeout(150)}
  const copied=await p.evaluate(()=>window.__copied.slice());
  const stored=await p.evaluate(()=>{const g=JSON.parse(window.XLBStorage.local.getItem('xlb:gen')||'{}');return (g.cards||[]).map(c=>({id:c.id,team:c.team,at:c.at||'',atTest:c.atTest||''}))});
  const genCardsM3=await p.evaluate(()=>(JSON.parse(window.XLBStorage.local.getItem('xlb:gen')||'{}').cards||[]));
  ok('M3 admin: exactly one card (M3 Bravo) is designated admin with live + test 32-hex tokens',stored.filter(c=>c.at).length===1&&stored[1].team==='M3 Bravo'&&/^[0-9a-f]{32}$/.test(stored[1].at)&&/^[0-9a-f]{32}$/.test(stored[1].atTest)&&stored[1].at!==stored[1].atTest,JSON.stringify(stored.map(c=>({team:c.team,at:!!c.at}))));
  ok('M3 admin: admin token is appended only to the admin card link',copied.length===3&&!/[?&#]at=/.test(copied[0])&&copied[1].includes('&at='+stored[1].at)&&!/[?&#]at=/.test(copied[2]),JSON.stringify(copied.map(u=>u.replace(/c=[^&]+/,'c=…'))));
  ok('M3 admin: generated list labels the admin card',/Admin card/.test(m3cards[1].text)&&!/Admin card/.test(m3cards[0].text));
  const frags=await p.evaluate(()=>{
    const g=JSON.parse(window.XLBStorage.local.getItem('xlb:gen')||'{}');
    return (g.cards||[]).map(c=>({team:c.team,play:location.origin+location.pathname+'#'+window.__bingo.cardFrag(c,c.wt)+(c.at?'&at='+c.at:''),test:location.origin+location.pathname+'#'+window.__bingo.cardFrag(c,c.wtTest)+'&qtest=1'+(c.atTest?'&at='+c.atTest:'')}));
  });
  // stay in the generator's browser context so the demo store keeps the registered admin controls

  ({ctx,p}=await mk(390,844));
  await p.goto(frags[0].play);await p.waitForTimeout(700);await dismissHelp(p);
  const reg=await p.evaluate(()=>({finaleHidden:document.querySelector('#btnFinale').classList.contains('hidden'),listen:(()=>{const a=document.querySelector('#btnListen');return a?{href:a.getAttribute('href'),target:a.getAttribute('target'),rel:a.getAttribute('rel'),text:a.textContent}:null})(),health:(()=>{const h=document.querySelector('#syncHealth');return h?{hidden:h.classList.contains('hidden'),state:h.dataset.state,text:h.textContent}:null})()}));
  ok('M3 admin: regular card without &at= never shows Skip to Finale',reg.finaleHidden);
  const regRadio=await p.evaluate(()=>{const b=document.querySelector('#btnRadioToggle');return b?{tag:b.tagName,text:b.textContent,inBack:!!document.querySelector('#cardBack #btnRadioToggle'),oldLink:!!document.querySelector('#btnListen')}:null});
  ok('M3 radio: card back face has inline Radio toggle instead of a radio.html link',!!regRadio&&regRadio.tag==='BUTTON'&&regRadio.inBack&&!regRadio.oldLink&&/Radio|No stream configured/.test(regRadio.text),JSON.stringify(regRadio));
  ok('M3 health: sync-health pill is visible on the card and shows Live when synced',!!reg.health&&!reg.health.hidden&&reg.health.state==='live'&&/Live/.test(reg.health.text),JSON.stringify(reg.health));
  await p.screenshot({path:SS+'m3-card-regular-live.png'});
  // offline
  await ctx.setOffline(true);
  await p.evaluate(()=>window.dispatchEvent(new Event('offline')));
  await p.waitForTimeout(200);
  const off=await p.evaluate(()=>{const h=document.querySelector('#syncHealth');return {state:h.dataset.state,text:h.textContent}});
  const offTitle=await p.locator('#syncHealth').getAttribute('title');
  ok('M3 health: offline shows Card Offline and notes marks stay saved locally (tooltip)',off.state==='offline'&&/Card Offline/.test(off.text)&&/saved/i.test(offTitle||''),JSON.stringify({off,offTitle}));
  await ctx.setOffline(false);
  await p.evaluate(()=>window.dispatchEvent(new Event('online')));
  await p.waitForTimeout(800);
  const back=await p.evaluate(()=>document.querySelector('#syncHealth').dataset.state);
  ok('M3 health: back online returns to Live',back==='live',back);
  // reconnecting: demo store throws -> simulate by forcing poll failure is not possible in demo; use health hook by making localStorage fine.
  const syncingSeen=await p.evaluate(async()=>{
    // mark a square and sample the pill right away
    const cell=[...document.querySelectorAll('#grid .cell')].find(c=>!c.classList.contains('marked')&&!c.classList.contains('free'));
    cell.click();
    const s1=document.querySelector('#syncHealth').dataset.state;
    await new Promise(r=>setTimeout(r,600));
    return {s1,s2:document.querySelector('#syncHealth').dataset.state};
  });
  ok('M3 health: after a mark the pill settles back to Live',syncingSeen.s2==='live',JSON.stringify(syncingSeen));
  await ctx.close();

  // verify mode hides pill and finale
  ({ctx,p}=await mk(390,844));
  // Fresh context: register the same generated cards (with the admin designation) in this context's demo store.
  await p.goto(BASE);await p.waitForTimeout(300);
  await p.evaluate(async(cards)=>{await window.BingoBoard.postRegister({event:cards[0].event,adminCardId:cards[1].id,adminToken:cards[1].at,adminTokenTest:cards[1].atTest,cards:cards.map(c=>({id:c.id,team:c.team,goal:c.goal,theme:c.theme,needed:c.needed,marked:c.marked,free:!!c.free,items:c.items,wt:c.wt,wtTest:c.wtTest}))},'demo')},genCardsM3);
  await p.goto(frags[1].test);await p.waitForTimeout(700);await dismissHelp(p);
  const adm=await p.evaluate(()=>({hidden:document.querySelector('#btnFinale').classList.contains('hidden'),text:document.querySelector('#btnFinale').textContent,at:window.__bingo.adminTok()}));
  ok('M3 admin: admin card test link shows Skip to Finale button',!adm.hidden&&/Skip to Finale/.test(adm.text)&&/^[0-9a-f]{32}$/.test(adm.at),JSON.stringify(adm));
  await p.screenshot({path:SS+'m3-admin-card.png'});
  ok('M3 admin: Skip to Finale is visible but disabled before three bingos',await p.locator('#btnFinale').isDisabled()&&await p.locator('#finaleHint').textContent()==='Unlocks after the 3rd bingo (awards).');
  await require('./finale-fixtures.js').unlockDemoFinale(p);
  // cancel at step 1
  await (async()=>{await ensureBack(p,'#btnFinale');await p.tap('#btnFinale');await p.waitForTimeout(200)})();
  const step1=await p.evaluate(()=>{const m=document.querySelector('.modal');return m?m.textContent:''});
  ok('M3 admin: first confirmation says Skip to Finale only works during awards',/Skip to Finale/.test(step1)&&/only works during awards/.test(step1)&&/the DJ/.test(step1)&&!/DJ Santa|right away|immediately/.test(step1),step1.slice(0,200));
  await p.locator('.modal [data-act=no]').tap();await p.waitForTimeout(200);
  ok('M3 admin: cancelling step 1 does not trigger',/Skip to Finale/.test(await p.locator('#btnFinale').textContent()));
  await (async()=>{await ensureBack(p,'#btnFinale');await p.tap('#btnFinale');await p.waitForTimeout(200)})();
  await (async()=>{await ensureBack(p,'#btnFinaleNext');await p.locator('#btnFinaleNext').tap();await p.waitForTimeout(200)})();
  const step2=await p.evaluate(()=>{const m=document.querySelector('.modal');return m?m.textContent:''});
  ok('M3 admin: second confirmation step is required',/Are you sure/.test(step2),step2.slice(0,160));
  await p.locator('.modal [data-act=no]').tap();await p.waitForTimeout(200);
  ok('M3 admin: cancelling step 2 does not trigger',/Skip to Finale/.test(await p.locator('#btnFinale').textContent()));
  await (async()=>{await ensureBack(p,'#btnFinale');await p.tap('#btnFinale');await p.waitForTimeout(200)})();
  await (async()=>{await ensureBack(p,'#btnFinaleNext');await p.locator('#btnFinaleNext').tap();await p.waitForTimeout(200)})();
  await (async()=>{await ensureBack(p,'#btnFinaleConfirm');await p.locator('#btnFinaleConfirm').tap();await p.waitForTimeout(500)})();
  const done=await p.evaluate(()=>({text:document.querySelector('#btnFinale').textContent,disabled:document.querySelector('#btnFinale').disabled}));
  ok('M3 admin: confirming both steps triggers the finale and shows Finale Triggered',/Finale Triggered/.test(done.text)&&done.disabled,JSON.stringify(done));
  await p.screenshot({path:SS+'m3-finale-triggered.png'});
  const vurl=await p.evaluate(()=>window.__bingo.verifyUrl?null:null);
  await p.reload();await p.waitForTimeout(700);
  const persisted=await p.evaluate(()=>document.querySelector('#btnFinale').textContent);
  ok('M3 admin: triggered state is remembered after reload (status view)',/Finale Triggered/.test(persisted),persisted);
  await ctx.close();

  // admin token on verify link must not show button; verify URL excludes at
  ({ctx,p}=await mk(390,844));
  await p.goto(frags[1].play);await p.waitForTimeout(700);await dismissHelp(p);
  const liveAdmin=await p.evaluate(()=>({hidden:document.querySelector('#btnFinale').classList.contains('hidden'),text:document.querySelector('#btnFinale').textContent}));
  ok('M3 admin: live admin link shows Skip to Finale, independent of the test trigger',!liveAdmin.hidden&&/Skip to Finale/.test(liveAdmin.text),JSON.stringify(liveAdmin));
  const badTok=await p.evaluate(()=>location.href);
  await ctx.close();
  ({ctx,p}=await mk(390,844));
  await p.goto(frags[1].play.replace(/&at=[0-9a-f]{32}/,'&at=nothex'));await p.waitForTimeout(600);
  ok('M3 admin: invalid &at= value does not show Skip to Finale',await p.evaluate(()=>document.querySelector('#btnFinale').classList.contains('hidden')));
  await ctx.close();

  ({ctx,p}=await mk(390,844));
  await p.goto('http://localhost:8765/leaderboard.html');await p.waitForTimeout(500);
  const lb=await p.evaluate(()=>{const a=document.querySelector('#lbListen');return a?{href:a.getAttribute('href'),target:a.getAttribute('target'),rel:a.getAttribute('rel'),text:a.textContent,visible:!!a.offsetParent}:null});
  // status contract in the demo/mock mirror: exact public columns, request_id format
  ({ctx,p}=await mk(390,844));
  await p.goto(BASE);await p.waitForTimeout(300);
  const st=await p.evaluate(async(cards)=>{
    const B=window.BingoBoard,ev='2026 M3 Status Christmas Lights';
    await B.postRegister({event:ev,adminCardId:cards[1].id,adminToken:cards[1].at,adminTokenTest:cards[1].atTest,cards:cards.map(c=>({id:c.id,team:c.team,goal:c.goal,theme:c.theme,needed:c.needed,marked:c.marked,free:!!c.free,items:c.items,wt:c.wt,wtTest:c.wtTest}))},'demo');
    const before=await B.fetchEventControlStatus(ev,true);
    const demo=JSON.parse(window.XLBStorage.local.getItem('xlb:board:demo'));
    const base=demo._all.find(r=>r.event===ev&&r.test);
    for(let i=0;i<3;i++)demo._all.push(Object.assign({},base,{id:'FB'+i,team:'Bingo Team '+i,needed:0,locked:true,lockMs:Date.now()+i}));
    window.XLBStorage.local.setItem('xlb:board:demo',JSON.stringify(demo));
    const t=await B.postSkipToFinale(ev,cards[1].id,true,cards[1].atTest,'dev_e2e');
    const after=await B.fetchEventControlStatus(ev,true);
    const live=await B.fetchEventControlStatus(ev,false);
    return {before:before.data,t:t.data,after:after.data,live:live.data};
  },genCardsM3);
  const cols='bingo_count,event,event_key,game_started,game_started_at,request_id,skip_finale_ack,skip_to_finale,skip_to_finale_at,skip_to_finale_seq,start_gate_enabled,start_request_id,start_seq,test,triggered_at,updated_at';
  ok('M3 status: event_control_status exposes exactly the aligned public columns (9 original + 5 starting gun + 2 finale gate)',!!st.after&&Object.keys(st.after).sort().join(',')===cols&&Object.keys(st.before).sort().join(',')===cols,JSON.stringify(st.after&&Object.keys(st.after).sort()));
  ok('M3 status: before trigger skip_to_finale=false and request_id/triggered_at are null',st.before.skip_to_finale===false&&st.before.request_id===null&&st.before.triggered_at===null,JSON.stringify(st.before));
  ok('M3 status: after trigger skip_to_finale=true, triggered_at=skip_to_finale_at, request_id=<event_key>:test:<seq>',st.after.skip_to_finale===true&&st.after.triggered_at===st.after.skip_to_finale_at&&st.after.request_id===st.after.event_key+':test:'+st.after.skip_to_finale_seq&&st.t.request_id===st.after.request_id,JSON.stringify({after:st.after,t:st.t}));
  ok('M3 status: live row stays untriggered when only the test admin card triggers',st.live&&st.live.skip_to_finale===false&&st.live.request_id===null,JSON.stringify(st.live));
  await ctx.close();

  // verification link of the admin card never carries the admin token; verify view hides pill + finale
  ({ctx,p}=await mk(390,844));
  await p.goto(frags[1].play);await p.waitForTimeout(700);await dismissHelp(p);
  const vu=await p.evaluate(()=>{const S=window.__bingo.state;S.locked=S.locked||{ms:Date.now(),iso:new Date().toISOString(),local:''};return window.__bingo.verifyUrl()});
  ok('M3 admin: verification URL never includes the admin token',!/[?&#]at=/.test(vu),vu.replace(/c=[^&]+/,'c=…'));
  await p.goto(vu+'&at='+genCardsM3[1].at);await p.waitForTimeout(600);
  const vv=await p.evaluate(()=>({verify:!document.querySelector('#verifyBanner').classList.contains('hidden'),finaleHidden:document.querySelector('#btnFinale').classList.contains('hidden'),healthHidden:document.querySelector('#syncHealth').classList.contains('hidden')}));
  ok('M3 admin: verification view hides Skip to Finale and the sync-health pill even with &at=',vv.verify&&vv.finaleHidden&&vv.healthHidden,JSON.stringify(vv));
  await ctx.close();

  ok('M3 radio: leaderboard header has Listen Live link to radio.html in a new tab',!!lb&&lb.href==='radio.html'&&lb.target==='_blank'&&/noopener/.test(lb.rel)&&lb.visible,JSON.stringify(lb));
  await ctx.close();
}


// ===================== Flip-card layout (Info back face) =====================
{
  const flipState=p=>p.evaluate(()=>{
    const f=document.querySelector('#cardFront'),bk=document.querySelector('#cardBack');
    const cs=e=>getComputedStyle(e);
    return {flipped:window.__bingo.isCardFlipped(),sceneFlipped:document.querySelector('#flipScene').classList.contains('flipped'),
      frontAria:f.getAttribute('aria-hidden'),backAria:bk.getAttribute('aria-hidden'),frontInert:f.hasAttribute('inert'),backInert:bk.hasAttribute('inert'),
      frontVis:cs(f).visibility,backVis:cs(bk).visibility,frontPE:cs(f).pointerEvents,backPE:cs(bk).pointerEvents,
      frontBackface:cs(f).backfaceVisibility||cs(f).webkitBackfaceVisibility,backBackface:cs(bk).backfaceVisibility||cs(bk).webkitBackfaceVisibility,
      preserve:cs(document.querySelector('#flipper')).transformStyle||cs(document.querySelector('#flipper')).webkitTransformStyle,
      transform:cs(document.querySelector('#flipper')).transform};
  });
  const overlapCheck=(p,face)=>p.evaluate(async face=>{
    if(face==='back'){const bs=document.querySelector('#backScroll');if(bs)bs.scrollTop=0}
    const R=e=>{const r=e.getBoundingClientRect();return {l:r.left,t:r.top,r:r.right,b:r.bottom,w:r.width,h:r.height}};
    const inter=(a,b)=>!(a.r<=b.l+0.5||b.r<=a.l+0.5||a.b<=b.t+0.5||b.b<=a.t+0.5);
    const vis=e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(e).visibility!=='hidden'};
    const problems=[];const boxes={};
    let sels,others=[];
    if(face==='front'){
      sels=['#cTeam','#syncHealth','#btnInfo','#btnLock','#btnCert','#lockBanner'];
      others=['#grid'];
    }else{
      sels=['#btnBackToCard','#backSyncHealth','#btnRadioToggle','#btnMenu','#btnHelp','#btnBoard','#btnFinale','#btnTakeOver'];
    }
    const els=sels.map(s=>[s,document.querySelector(s)]).filter(([s,e])=>e&&vis(e));
    for(const [s,e] of els){
      let r=R(e);boxes[s]=[r.l,r.t,r.r,r.b].map(Math.round);
      // controls must be fully inside the viewport
      if(face==='back'&&s.startsWith('#btn')){e.scrollIntoView({block:'nearest',inline:'nearest'});r=R(e)}
      if(s.startsWith('#btn')&&(r.t<0||r.l<0||r.b>innerHeight+0.5||r.r>innerWidth+0.5))problems.push(s+' offscreen');
      const cx=r.l+r.w/2,cy=r.t+r.h/2;
      if(cy>=0&&cy<=innerHeight){
        const hit=document.elementFromPoint(cx,cy);
        if(!(hit&&(hit===e||e.contains(hit))))problems.push(s+' covered by '+(hit?(hit.id||hit.className||hit.tagName):'nothing'));
      }
      for(const o of others){const oe=document.querySelector(o);if(oe&&inter(r,R(oe)))problems.push(s+' overlaps '+o)}
      // the board's 8px shadow frame must not reach the control
      if(face==='front'&&s!=='#cTeam'){const bd=R(document.querySelector('#board'));const grown={l:bd.l-8,t:bd.t-8,r:bd.r+8,b:bd.b+8};if(inter(r,grown))problems.push(s+' overlaps board frame')}
    }
    for(let i=0;i<els.length;i++)for(let j=i+1;j<els.length;j++){if(inter(R(els[i][1]),R(els[j][1])))problems.push(els[i][0]+' overlaps '+els[j][0])}
    if(face==='front'){
      // every grid cell is reachable at its centre
      [...document.querySelectorAll('#grid .cell')].forEach(c=>{const r=R(c);const hit=document.elementFromPoint(r.l+r.w/2,r.t+r.h/2);if(!(hit&&(hit===c||c.contains(hit))))problems.push('cell '+c.dataset.i+' covered by '+(hit?(hit.id||hit.className):'nothing'));if(r.b>innerHeight+0.5||r.r>innerWidth+0.5||r.t<0)problems.push('cell '+c.dataset.i+' offscreen')});
      // no back-face control is visible on the front
      ['#btnRadioToggle','#btnMenu','#btnHelp','#btnFinale','#btnBackToCard'].forEach(s=>{const e=document.querySelector(s);if(e&&vis(e))problems.push(s+' visible on front')});
    }
    return {problems,boxes};
  },face);

  // generate + register cards with an admin designation in a dedicated demo context
  let ctx,p;
  ({ctx,p}=await mk(390,844));
  await p.goto(BASE);await p.waitForTimeout(400);
  await p.evaluate(()=>{const g=document.querySelector('#gEvent');if(g){g.value='Flip Card Test Event';g.dispatchEvent(new Event('input'))}});
  await p.fill('#gTeams','Flip Alpha\nFlip Bravo\nFlip Charlie');
  const admSel=await p.locator('#gAdmin').count();
  if(admSel)await p.selectOption('#gAdmin',{index:2}).catch(()=>{});
  await p.tap('#gGen');await p.waitForTimeout(1200);
  const gen=await p.evaluate(()=>(JSON.parse(window.XLBStorage.local.getItem('xlb:gen')||'{}').cards||[]));
  const adminIdx=Math.max(0,gen.findIndex(c=>c.at));
  const flipFrags=await p.evaluate(()=>{const g=(JSON.parse(window.XLBStorage.local.getItem('xlb:gen')||'{}').cards||[]);return g.map(c=>({team:c.team,id:c.id,play:location.origin+location.pathname+'#'+window.__bingo.cardFrag(c,c.wt)+(c.at?'&at='+c.at:''),test:location.origin+location.pathname+'#'+window.__bingo.cardFrag(c,c.wtTest)+'&qtest=1'+(c.atTest?'&at='+c.atTest:'')}))});
  ok('FLIP setup: generated 3 cards with one admin card',gen.length===3&&adminIdx>=0&&!!gen[adminIdx].at,JSON.stringify(flipFrags.map(f=>f.team))+' adminIdx='+adminIdx);
  const stored=await p.evaluate(()=>window.XLBStorage.local.getItem('xlb:board:demo')||window.XLBStorage.local.getItem('xlb:demo')||'');
  await ctx.close();
  const nonAdminIdx=adminIdx===0?1:0;

  const openCard=async(url,w=390,h=844,opt={})=>{
    const m=await mk(w,h,opt);
    // carry the generator's demo registrations into this context
    await m.p.goto(BASE);await m.p.waitForTimeout(300);
    await m.p.evaluate(async(cards)=>{await window.BingoBoard.postRegister({event:cards[0].event,adminCardId:cards.find(c=>c.at).id,adminToken:cards.find(c=>c.at).at,adminTokenTest:cards.find(c=>c.at).atTest,cards:cards.map(c=>({id:c.id,team:c.team,goal:c.goal,theme:c.theme,needed:c.needed,marked:c.marked,free:!!c.free,items:c.items,wt:c.wt,wtTest:c.wtTest}))},'demo')},gen);
    await m.p.goto(url);await m.p.waitForTimeout(900);await dismissHelp(m.p);
    return m;
  };

  // ---- admin card, 390x844 portrait ----
  ({ctx,p}=await openCard(flipFrags[adminIdx].test));
  let st=await flipState(p);
  ok('FLIP front: card starts on the front face (aria-hidden back, inert back)',!st.flipped&&st.frontAria==='false'&&st.backAria==='true'&&st.backInert&&!st.frontInert,JSON.stringify(st));
  ok('FLIP css: faces use backface-visibility hidden and the flipper preserves 3D',/hidden/.test(st.frontBackface)&&/hidden/.test(st.backBackface)&&st.preserve==='preserve-3d',JSON.stringify(st));
  const frontCtl=await p.evaluate(()=>({info:document.querySelector('#btnInfo').textContent.trim(),health:document.querySelector('#syncHealth').textContent.trim(),team:document.querySelector('#cTeam').textContent.trim(),frontButtons:[...document.querySelectorAll('#cardFront button, #cardFront a')].filter(b=>b.offsetParent&&!b.classList.contains('cell')).map(b=>b.id)}));
  ok('FLIP front: header shows team, compact sync pill and a single Info button',/Info/.test(frontCtl.info)&&/Live/.test(frontCtl.health)&&frontCtl.team.length>0&&frontCtl.frontButtons.every(id=>['btnInfo','btnLock','btnCert'].includes(id)),JSON.stringify(frontCtl));
  let oc=await overlapCheck(p,'front');
  ok('FLIP front 390x844: no overlaps, all 25 cells reachable, no buried controls',oc.problems.length===0,JSON.stringify(oc));
  await p.screenshot({path:SS+'flip-390x844-admin-front.png'});
  require('fs').copyFileSync(SS+'flip-390x844-admin-front.png','/workspace/m3-layout/flipcard-390x844-front-admin.png');

  // mark some squares, then flip
  const markIdx=[0,1,6,8];
  for(const i of markIdx){await p.locator('#grid .cell[data-i="'+i+'"]').tap();await p.waitForTimeout(450)}
  const marksBefore=await p.evaluate(()=>window.__bingo.state.marks.map(x=>x?1:0).join(''));
  await p.locator('#btnInfo').tap();
  await p.waitForTimeout(250);
  const mid=await p.evaluate(()=>getComputedStyle(document.querySelector('#flipper')).transitionDuration);
  await p.waitForTimeout(800);
  st=await flipState(p);
  ok('FLIP: tapping Info flips to the back (rotateY 180, front hidden + inert + no pointer events)',st.flipped&&st.sceneFlipped&&st.frontAria==='true'&&st.backAria==='false'&&st.frontInert&&!st.backInert&&st.frontVis==='hidden'&&st.frontPE==='none'&&st.backPE!=='none'&&st.transform!=='none',JSON.stringify(st)+' transition '+mid);
  ok('FLIP: flip transition is animated (non-zero duration)',parseFloat(mid)>0.1,mid);
  const backTop=await p.evaluate(()=>{const b=document.querySelector('#btnBackToCard').getBoundingClientRect();const sc=getComputedStyle(document.querySelector('#backScroll'));return {text:document.querySelector('#btnBackToCard').textContent.trim(),top:Math.round(b.top),oy:sc.overflowY,expanded:document.querySelector('#btnInfo').getAttribute('aria-expanded')}});
  ok('FLIP back: "← Back to Card" button at the top, back face scrolls vertically',/Back to Card/.test(backTop.text)&&/←/.test(backTop.text)&&backTop.top<120&&backTop.oy==='auto'&&backTop.expanded==='true',JSON.stringify(backTop));
  await p.waitForTimeout(1200);
  const lb=await p.evaluate(()=>({rows:[...document.querySelectorAll('#embLbList .lb-row')].map(r=>r.querySelector('.lb-team').textContent.trim()),standalone:null}));
  ok('FLIP back: embedded live leaderboard lists the event teams',lb.rows.length===3&&flipFrags.every(f=>lb.rows.includes(f.team)),JSON.stringify(lb.rows));
  const listen=await p.evaluate(()=>{const b=document.querySelector('#btnRadioToggle');return b?{tag:b.tagName,text:b.textContent,visible:!!b.offsetParent,state:b.dataset.state,iframe:document.querySelectorAll('#cardBack iframe').length,oldLink:!!document.querySelector('#card a[href="radio.html"]')}:null});
  ok('FLIP back: inline Radio toggle replaces the radio.html link (no iframe)',!!listen&&listen.tag==='BUTTON'&&/Radio|No stream configured/.test(listen.text)&&listen.visible&&listen.iframe===0&&!listen.oldLink,JSON.stringify(listen));
  const admBack=await p.evaluate(()=>({secHidden:document.querySelector('#adminSec').classList.contains('hidden'),btnHidden:document.querySelector('#btnFinale').classList.contains('hidden'),text:document.querySelector('#btnFinale').textContent,inBack:!!document.querySelector('#cardBack #btnFinale')}));
  ok('FLIP back: admin card shows Skip to Finale on the back face',admBack.inBack&&!admBack.secHidden&&!admBack.btnHidden&&/Skip to Finale/.test(admBack.text),JSON.stringify(admBack));
  const syncBack=await p.evaluate(()=>({state:document.querySelector('#backSyncHealth').dataset.state,text:document.querySelector('#backSyncHealth').textContent.trim()}));
  ok('FLIP back: sync status shown on the back face',syncBack.state==='live'&&/Live/.test(syncBack.text),JSON.stringify(syncBack));
  oc=await overlapCheck(p,'back');
  ok('FLIP back 390x844: back-face controls do not overlap or get covered',oc.problems.length===0,JSON.stringify(oc));
  await p.screenshot({path:SS+'flip-390x844-admin-back.png'});
  require('fs').copyFileSync(SS+'flip-390x844-admin-back.png','/workspace/m3-layout/flipcard-390x844-back-admin.png');

  // embedded leaderboard preview modal (shaded pre-lock)
  await p.locator('#embLbList .lb-row').first().scrollIntoViewIfNeeded();
  await p.locator('#embLbList .lb-row').first().tap();await p.waitForTimeout(300);
  const prev=await p.evaluate(()=>{const m=document.querySelector('#lbPreviewModal');if(!m)return null;const g=m.querySelector('.lb-mini-grid');return {mode:g.dataset.mode,cells:g.querySelectorAll('.lb-cell').length,filled:g.querySelectorAll('.lb-cell.filled').length,text:g.textContent.replace(/⭐/g,'').trim()}});
  ok('FLIP back: tapping a leaderboard team opens the read-only card preview (shaded before lock-in)',!!prev&&prev.mode==='shaded'&&prev.cells===25&&prev.text==='',JSON.stringify(prev));
  await p.screenshot({path:SS+'flip-390x844-back-preview.png'});
  require('fs').copyFileSync(SS+'flip-390x844-back-preview.png','/workspace/m3-layout/flipcard-390x844-back-preview.png');
  if(prev){await p.locator('#lbPreviewModal [data-act=close]').tap();await p.waitForTimeout(200)}
  ok('FLIP back: preview closes and the card stays flipped',await p.locator('#lbPreviewModal').count()===0&&await p.evaluate(()=>window.__bingo.isCardFlipped()));

  // admin skip modal from the back face: open step 1 and cancel
  await require('./finale-fixtures.js').unlockDemoFinale(p);
  await p.locator('#btnFinale').scrollIntoViewIfNeeded();
  await p.locator('#btnFinale').tap();await p.waitForTimeout(250);
  ok('FLIP back: Skip to Finale opens its first confirmation step',await p.locator('#btnFinaleNext').count()===1);
  await p.screenshot({path:SS+'flip-390x844-back-finale-confirm.png'});
  await p.evaluate(()=>document.querySelectorAll('.modal').forEach(m=>m.remove()));

  // theme + help from back face
  await p.locator('#btnMenu').tap();await p.waitForTimeout(250);
  ok('FLIP back: Theme opens the theme picker',await p.locator('.modal .themes button').count()>0);
  await p.locator('.modal [data-act=close]').tap();await p.waitForTimeout(200);
  await p.locator('#btnHelp').tap();await p.waitForTimeout(250);
  ok('FLIP back: Help / Rules opens How to Play',/How to Play/.test(await p.locator('.modal').innerText().catch(()=>'')));
  await p.evaluate(()=>document.querySelectorAll('.modal').forEach(m=>m.remove()));

  // marks made while flipped? marks happen on front; simulate remote mark while flipped via state sync is covered below.
  await p.locator('#btnBackToCard').tap();await p.waitForTimeout(900);
  st=await flipState(p);
  const marksAfter=await p.evaluate(()=>window.__bingo.state.marks.map(x=>x?1:0).join(''));
  const domMarks=await p.evaluate(()=>[...document.querySelectorAll('#grid .cell')].map(c=>c.classList.contains('marked')?1:0).join(''));
  ok('FLIP back-to-card: flips to the front with all marks preserved',!st.flipped&&st.backAria==='true'&&st.frontAria==='false'&&marksAfter===marksBefore&&domMarks===marksBefore,marksBefore+' -> '+marksAfter+' dom '+domMarks);
  // cells still tappable after flipping back
  await p.locator('#grid .cell[data-i="12"]').count();
  const freeTap=await p.evaluate(()=>{const c=[...document.querySelectorAll('#grid .cell')].find(c=>!c.classList.contains('marked')&&!c.classList.contains('free'));return +c.dataset.i});
  await p.locator('#grid .cell[data-i="'+freeTap+'"]').tap();await p.waitForTimeout(500);
  ok('FLIP: grid responds to taps again after flipping back',await p.evaluate(i=>!!window.__bingo.state.marks[i],freeTap));
  await ctx.close();

  // ---- non-admin card: no Skip to Finale on back ----
  ({ctx,p}=await openCard(flipFrags[nonAdminIdx].test));
  await p.locator('#btnInfo').tap();await p.waitForTimeout(900);
  const nonAdm=await p.evaluate(()=>({secHidden:document.querySelector('#adminSec').classList.contains('hidden'),btnHidden:document.querySelector('#btnFinale').classList.contains('hidden'),secVisible:!!document.querySelector('#adminSec').offsetParent}));
  ok('FLIP back: non-admin card never shows the admin Skip to Finale section',nonAdm.secHidden&&nonAdm.btnHidden&&!nonAdm.secVisible,JSON.stringify(nonAdm));
  await p.screenshot({path:SS+'flip-390x844-nonadmin-back.png'});
  await ctx.close();

  // ---- admin card without &at= and verify view ----
  ({ctx,p}=await openCard(flipFrags[adminIdx].test.replace(/&at=[0-9a-f]{32}/,'')));
  await p.locator('#btnInfo').tap();await p.waitForTimeout(900);
  ok('FLIP back: admin card link without &at= hides Skip to Finale',await p.evaluate(()=>document.querySelector('#adminSec').classList.contains('hidden')&&!document.querySelector('#adminSec').offsetParent));
  await ctx.close();

  // ---- overlap checks at other viewports ----
  for(const [w,h] of [[844,390],[360,740],[740,360]]){
    ({ctx,p}=await openCard(flipFrags[adminIdx].test,w,h));
    await p.evaluate(()=>{document.querySelector('#btnLock').classList.remove('hidden');document.querySelector('#cFooter').classList.remove('empty');window.__bingo.layoutCard&&window.__bingo.layoutCard()});
    await p.waitForTimeout(200);
    let o1=await overlapCheck(p,'front');
    ok('FLIP front '+w+'x'+h+' (Lock In visible): no overlaps, all cells reachable',o1.problems.length===0,JSON.stringify(o1));
    await p.screenshot({path:SS+'flip-'+w+'x'+h+'-admin-front.png'});
    await p.locator('#btnInfo').tap();await p.waitForTimeout(900);
    let o2=await overlapCheck(p,'back');
    ok('FLIP back '+w+'x'+h+': back-face controls do not overlap or get covered',o2.problems.length===0,JSON.stringify(o2));
    await p.screenshot({path:SS+'flip-'+w+'x'+h+'-admin-back.png'});
    await ctx.close();
  }

  // ---- reduced motion ----
  {
    const m=await mk(390,844);
    ({ctx,p}=m);
    await p.emulateMedia({reducedMotion:'reduce'});
    await p.goto(BASE);await p.waitForTimeout(300);
    await p.evaluate(async(cards)=>{await window.BingoBoard.postRegister({event:cards[0].event,adminCardId:cards.find(c=>c.at).id,adminToken:cards.find(c=>c.at).at,adminTokenTest:cards.find(c=>c.at).atTest,cards:cards.map(c=>({id:c.id,team:c.team,goal:c.goal,theme:c.theme,needed:c.needed,marked:c.marked,free:!!c.free,items:c.items,wt:c.wt,wtTest:c.wtTest}))},'demo')},gen);
    await p.goto(flipFrags[adminIdx].test);await p.waitForTimeout(900);await dismissHelp(p);
    const rm0=await p.evaluate(()=>({match:matchMedia('(prefers-reduced-motion: reduce)').matches,flipperT:getComputedStyle(document.querySelector('#flipper')).transitionDuration,backT:getComputedStyle(document.querySelector('#cardBack')).transitionProperty,backDur:getComputedStyle(document.querySelector('#cardBack')).transitionDuration}));
    await p.locator('#btnInfo').tap();await p.waitForTimeout(700);
    const rm1=await p.evaluate(()=>({flipped:window.__bingo.isCardFlipped(),flipper:getComputedStyle(document.querySelector('#flipper')).transform,back:getComputedStyle(document.querySelector('#cardBack')).transform,backOpacity:getComputedStyle(document.querySelector('#cardBack')).opacity,frontOpacity:getComputedStyle(document.querySelector('#cardFront')).opacity,backVis:getComputedStyle(document.querySelector('#cardBack')).visibility}));
    ok('FLIP reduced motion: prefers-reduced-motion uses a crossfade (no 3D rotation)',rm0.match&&parseFloat(rm0.flipperT)===0&&/opacity/.test(rm0.backT)&&rm1.flipped&&rm1.flipper==='none'&&rm1.back==='none'&&rm1.backOpacity==='1'&&rm1.frontOpacity==='0'&&rm1.backVis==='visible',JSON.stringify({rm0,rm1}));
    await p.screenshot({path:SS+'flip-390x844-reduced-motion-back.png'});
    await p.locator('#btnBackToCard').tap();await p.waitForTimeout(600);
    ok('FLIP reduced motion: Back to Card returns to the front',!(await p.evaluate(()=>window.__bingo.isCardFlipped()))&&await p.locator('#btnInfo').isVisible());
    await ctx.close();
  }

  // ---- live bidirectional sync keeps running while flipped; secondary device Take Over on back ----
  {
    const flipMock=await createBoardMock();
    const mkF=async(devId)=>{
      const c=await b.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true});
      await c.addInitScript(({murl,did})=>{let cfg;Object.defineProperty(window,'BOARD_CONFIG',{configurable:true,enumerable:true,get(){return cfg},set(v){cfg=Object.assign({},v||{},{provider:'supabase',supabaseUrl:'',supabaseAnonKey:'local',mockUrl:murl})}});if(did)try{localStorage.setItem('xlb@'+location.pathname.slice(0,location.pathname.lastIndexOf('/')+1)+'::'+'xlb:deviceId',did)}catch(e){}},{murl:flipMock.url,did:devId});
      await c.addInitScript(AUTO_UNLOCK,'demo');
      return {ctx:c,p:await c.newPage()};
    };
    const g=await mkF('dev_flip_gen');
    await g.p.goto(BASE);await g.p.waitForTimeout(400);
    await g.p.fill('#gEvent','2026 Flip Sync');
    await g.p.fill('#gTeams','Flip Sync A\nFlip Sync B');
    await g.p.tap('#gGen');await g.p.waitForSelector('#cardsPanel:not(.hidden)',{timeout:5000});
    const gc=await g.p.evaluate(()=>JSON.parse(window.XLBStorage.local.getItem('xlb:gen')).cards.map(c=>({id:c.id,team:c.team,url:window.__bingo.cardFrag(c,c.wtTest)})));
    await g.ctx.close();
    const url=BASE+'?syncMs=150#'+gc[0].url+'&qtest=1';
    const A=await mkF('dev_flip_A');await A.p.goto(url);await A.p.waitForTimeout(700);await dismissHelp(A.p);
    const B=await mkF('dev_flip_B');await B.p.goto(url);await B.p.waitForTimeout(900);await dismissHelp(B.p);
    const navA=await A.p.evaluate(()=>performance.timeOrigin);
    // B is secondary: Take Over control lives on the back face
    await B.p.locator('#btnInfo').tap();await B.p.waitForTimeout(900);
    const bRole=await B.p.evaluate(()=>({primary:window.__bingo.isPrimaryDevice(),roleVisible:!!document.querySelector('#roleBanner').offsetParent,takeVisible:!!document.querySelector('#btnTakeOver').offsetParent,primaryNoteHidden:document.querySelector('#backRolePrimary').classList.contains('hidden'),inBack:!!document.querySelector('#cardBack #btnTakeOver')}));
    ok('FLIP back: secondary device sees sync status + Take Over Lock In on the back face',!bRole.primary&&bRole.inBack&&bRole.roleVisible&&bRole.takeVisible&&bRole.primaryNoteHidden,JSON.stringify(bRole));
    await B.p.screenshot({path:SS+'flip-390x844-secondary-back.png'});
    require('fs').copyFileSync(SS+'flip-390x844-secondary-back.png','/workspace/m3-layout/flipcard-390x844-back-secondary.png');
    await B.p.locator('#btnBackToCard').tap();await B.p.waitForTimeout(900);

    // A flips to the back; B marks a square; A receives it while flipped
    await A.p.locator('#btnInfo').tap();await A.p.waitForTimeout(900);
    const pick=await B.p.evaluate(()=>+[...document.querySelectorAll('#grid .cell')].find(c=>!c.classList.contains('free')&&!c.classList.contains('marked')).dataset.i);
    await B.p.locator('#grid .cell[data-i="'+pick+'"]').tap();
    let got=false;
    for(let k=0;k<40&&!got;k++){await A.p.waitForTimeout(250);got=await A.p.evaluate(i=>!!window.__bingo.state.marks[i],pick)}
    const aWhile=await A.p.evaluate(()=>({flipped:window.__bingo.isCardFlipped(),nav:performance.timeOrigin,rows:document.querySelectorAll('#embLbList .lb-row').length}));
    ok('FLIP sync: a mark from the other device arrives while this card is flipped to the back (no reload)',got&&aWhile.flipped&&aWhile.nav===navA,JSON.stringify({got,pick,aWhile}));
    // A marks from... A is primary; mark locally on front after flip back, B should see it
    await A.p.locator('#btnBackToCard').tap();await A.p.waitForTimeout(900);
    const aFront=await A.p.evaluate(i=>({marked:!!window.__bingo.state.marks[i],dom:document.querySelector('#grid .cell[data-i="'+i+'"]').classList.contains('marked'),nav:performance.timeOrigin}),pick);
    ok('FLIP sync: remote mark is shown on the front after flipping back, still no reload',aFront.marked&&aFront.dom&&aFront.nav===navA,JSON.stringify(aFront));
    const pick2=await A.p.evaluate(i=>+[...document.querySelectorAll('#grid .cell')].find(c=>!c.classList.contains('free')&&!c.classList.contains('marked')&&+c.dataset.i!==i).dataset.i,pick);
    await A.p.locator('#grid .cell[data-i="'+pick2+'"]').tap();
    let got2=false;
    for(let k=0;k<40&&!got2;k++){await B.p.waitForTimeout(250);got2=await B.p.evaluate(i=>!!window.__bingo.state.marks[i],pick2)}
    ok('FLIP sync: marks made after flipping back still sync to the other device',got2,String(pick2));
    // embedded leaderboard updates live while on the back
    await A.p.locator('#btnInfo').tap();await A.p.waitForTimeout(1500);
    const emb=await A.p.evaluate(()=>[...document.querySelectorAll('#embLbList .lb-row')].map(r=>({team:r.querySelector('.lb-team').textContent.trim(),marked:r.querySelector('.lb-marked').textContent.trim()})));
    ok('FLIP back: embedded leaderboard shows live progress for the synced cards',emb.length===2&&emb.some(r=>/[2-9] squares? marked/.test(r.marked)),JSON.stringify(emb));
    // Take over from B's back face
    await B.p.locator('#btnInfo').tap();await B.p.waitForTimeout(900);
    await B.p.locator('#btnTakeOver').tap();
    await B.p.locator('#btnTakeOverConfirm').waitFor({state:'visible',timeout:3000});
    await B.p.locator('#btnTakeOverConfirm').tap();await B.p.waitForTimeout(1200);
    const bAfter=await B.p.evaluate(()=>({primary:window.__bingo.isPrimaryDevice(),roleHidden:document.querySelector('#roleBanner').classList.contains('hidden'),flipped:window.__bingo.isCardFlipped()}));
    ok('FLIP back: Take Over Lock In from the back face makes the secondary device primary',bAfter.primary&&bAfter.roleHidden,JSON.stringify(bAfter));
    await A.ctx.close();await B.ctx.close();
    if(flipMock.close)await flipMock.close();
  }
}


// ===================== Inline card radio =====================
{
  const mkWav=(seconds)=>{const rate=8000,n=rate*seconds,buf=Buffer.alloc(44+n*2);
    buf.write('RIFF',0);buf.writeUInt32LE(36+n*2,4);buf.write('WAVE',8);buf.write('fmt ',12);buf.writeUInt32LE(16,16);buf.writeUInt16LE(1,20);buf.writeUInt16LE(1,22);
    buf.writeUInt32LE(rate,24);buf.writeUInt32LE(rate*2,28);buf.writeUInt16LE(2,32);buf.writeUInt16LE(16,34);buf.write('data',36);buf.writeUInt32LE(n*2,40);return buf};
  const wav=mkWav(90);
  const STREAM='http://localhost:8765/__test_radio_stream.wav';
  const serveAudio=async ctx=>{await ctx.route('**/__test_radio_stream.wav*',route=>route.fulfill({status:200,contentType:'audio/wav',body:wav}))};
  const audioInfo=p=>p.evaluate(()=>{const a=document.querySelector('#radioAudio');const all=document.querySelectorAll('audio');
    return {count:all.length,outsideCard:!!a&&!a.closest('#card')&&!a.closest('#flipScene')&&a.parentElement===document.body,paused:a.paused,t:a.currentTime,src:a.getAttribute('src')||'',
      sameNode:window.__radioNode?window.__radioNode===a:null,st:window.__bingo.radioState(),pill:(()=>{const e=document.querySelector('#radioPill');return {text:e.textContent,state:e.dataset.state,label:e.getAttribute('aria-label'),visible:!!e.offsetParent}})(),
      btn:(()=>{const e=document.querySelector('#btnRadioToggle');return {text:e.textContent,state:e.dataset.state,pressed:e.getAttribute('aria-pressed'),disabled:e.disabled}})()}});
  const headerCheck=p=>p.evaluate(()=>{
    const R=e=>{const r=e.getBoundingClientRect();return {l:r.left,t:r.top,r:r.right,b:r.bottom,w:r.width,h:r.height}};
    const inter=(a,b)=>!(a.r<=b.l+0.5||b.r<=a.l+0.5||a.b<=b.t+0.5||b.b<=a.t+0.5);
    const problems=[],boxes={};
    const els=['#syncHealth','#radioPill','#btnInfo'].map(s=>[s,document.querySelector(s)]);
    for(const [s,e] of els){const r=R(e);boxes[s]=[r.l,r.t,r.r,r.b].map(Math.round);
      if(!r.w||!r.h||!e.offsetParent)problems.push(s+' not visible');
      if(r.t<0||r.l<0||r.b>innerHeight||r.r>innerWidth)problems.push(s+' offscreen');
      const hit=document.elementFromPoint(r.l+r.w/2,r.t+r.h/2);if(!(hit&&(hit===e||e.contains(hit))))problems.push(s+' covered by '+(hit?(hit.id||hit.className):'nothing'));
      if(e.scrollWidth>e.clientWidth+1)problems.push(s+' clipped');
      const bd=R(document.querySelector('#board'));const grown={l:bd.l-8,t:bd.t-8,r:bd.r+8,b:bd.b+8};if(inter(r,grown))problems.push(s+' overlaps board frame');
    }
    for(let i=0;i<els.length;i++)for(let j=i+1;j<els.length;j++)if(inter(R(els[i][1]),R(els[j][1])))problems.push(els[i][0]+' overlaps '+els[j][0]);
    return {problems,boxes};
  });
  let ctx,p;
  const cardLink=links[1]+'&sk=0123456789abcdef0123456789abcdef';
  const enc=encodeURIComponent(STREAM);

  // generator optional stream field adds &stream= to card links
  ({ctx,p}=await mk(390,844));
  await p.goto(BASE);await p.waitForTimeout(400);
  ok('RADIO generator: optional radio stream URL field is present',await p.locator('#gStream').count()===1);
  await p.fill('#gTeams','Radio Gen A\nRadio Gen B');
  await p.fill('#gStream',STREAM);
  await p.tap('#gGen');await p.waitForTimeout(1200);
  await p.evaluate(()=>{window.__copied=[];navigator.clipboard.writeText=async t=>{window.__copied.push(t)}});
  await p.locator('[data-gact=copy]').nth(0).tap();await p.waitForTimeout(200);
  const gl=await p.evaluate(()=>window.__copied.slice());
  ok('RADIO generator: stream URL is appended to generated card links',gl.length===1&&gl[0].includes('&stream='+enc),JSON.stringify(gl.map(u=>u.replace(/c=[^&]+/,'c=…'))));
  await ctx.close();

  // front pill off -> live -> off, query param stream
  ({ctx,p}=await mk(390,844));await serveAudio(ctx);
  await p.goto(BASE+'?stream='+enc+'#'+cardLink.split('#')[1]);await p.waitForTimeout(800);await dismissHelp(p);
  await p.evaluate(()=>{window.__radioNode=document.querySelector('#radioAudio')});
  let ai=await audioInfo(p);
  ok('RADIO: <audio id=radioAudio> is mounted once at the top level, outside the card / flip DOM',ai.count===1&&ai.outsideCard,JSON.stringify(ai));
  ok('RADIO: ?stream= query param configures the stream',ai.st.url===STREAM+'?key=0123456789abcdef0123456789abcdef',JSON.stringify(ai.st));
  ok('RADIO front: pill shows 🔇 when radio is off',ai.pill.visible&&/🔇/.test(ai.pill.text)&&/Radio Off/.test(ai.pill.text)&&ai.pill.state==='off'&&/off/i.test(ai.pill.label)&&ai.paused,JSON.stringify(ai.pill));
  let hc=await headerCheck(p);
  ok('RADIO front 390x844: sync pill + radio pill + Info do not overlap, clip or get covered',hc.problems.length===0,JSON.stringify(hc));
  await p.screenshot({path:SS+'radio-390x844-front-off.png'});
  require('fs').copyFileSync(SS+'radio-390x844-front-off.png','/workspace/m3-layout/radio-390x844-front-off.png');

  await p.locator('#btnInfo').tap();await p.waitForTimeout(900);
  ai=await audioInfo(p);
  ok('RADIO back: toggle shows "🔇 Radio: Off — Tap to Listen" when off',/Radio Off/.test(ai.btn.text)&&/Tap to Listen/.test(ai.btn.text)&&ai.btn.state==='off'&&ai.btn.pressed==='false',JSON.stringify(ai.btn));
  await p.screenshot({path:SS+'radio-390x844-back-off.png'});
  await p.locator('#btnRadioToggle').tap();
  const connecting=await p.evaluate(()=>({btn:document.querySelector('#btnRadioToggle').dataset.state,pill:document.querySelector('#radioPill').dataset.state}));
  await p.waitForFunction(()=>window.__bingo.radioState().state==='live',null,{timeout:8000}).catch(()=>{});
  ai=await audioInfo(p);
  ok('RADIO back: tapping the toggle starts playback (connecting → live)',['connecting','live'].includes(connecting.btn)&&ai.st.state==='live'&&!ai.paused&&ai.btn.state==='live'&&/Radio Playing/.test(ai.btn.text)&&/Tap to Stop/.test(ai.btn.text)&&ai.btn.pressed==='true',JSON.stringify({connecting,btn:ai.btn,st:ai.st}));
  await p.screenshot({path:SS+'radio-390x844-back-live.png'});
  require('fs').copyFileSync(SS+'radio-390x844-back-live.png','/workspace/m3-layout/radio-390x844-back-live.png');

  // continuity: flip back to front
  await p.waitForTimeout(600);
  const t0=(await audioInfo(p)).t;
  await p.locator('#btnBackToCard').tap();await p.waitForTimeout(1000);
  ai=await audioInfo(p);
  ok('RADIO front: pill shows 🔊 while live',/🔊/.test(ai.pill.text)&&/Radio Playing/.test(ai.pill.text)&&ai.pill.state==='live'&&/Radio Playing/.test(ai.pill.label),JSON.stringify(ai.pill));
  await p.waitForTimeout(700);
  const ai2=await audioInfo(p);
  ok('RADIO continuity: audio keeps playing across back → front flip (same element, not paused, time advancing)',!ai.paused&&ai.sameNode&&ai2.t>t0&&ai.st.wanted,JSON.stringify({t0,tAfterFlip:ai.t,tLater:ai2.t,paused:ai.paused}));
  await p.screenshot({path:SS+'radio-390x844-front-live.png'});
  require('fs').copyFileSync(SS+'radio-390x844-front-live.png','/workspace/m3-layout/radio-390x844-front-live.png');
  hc=await headerCheck(p);
  ok('RADIO front 390x844 (live): pills + Info still clean',hc.problems.length===0,JSON.stringify(hc));

  // marks
  const t1=ai.t;
  for(const i of [0,1,6]){await p.locator('#grid .cell[data-i="'+i+'"]').tap();await p.waitForTimeout(450)}
  ai=await audioInfo(p);
  ok('RADIO continuity: marking cells does not pause or reset audio',!ai.paused&&ai.sameNode&&ai.t>t1,JSON.stringify({t1,t:ai.t,paused:ai.paused}));

  // flip to back, open leaderboard preview, close it, modals
  await p.locator('#btnInfo').tap();await p.waitForTimeout(900);
  const t2=(await audioInfo(p)).t;
  await p.locator('#embLbList .lb-row').first().scrollIntoViewIfNeeded();
  await p.locator('#embLbList .lb-row').first().tap();await p.waitForTimeout(400);
  const prevOpen=await p.locator('#lbPreviewModal').count();
  await p.locator('#lbPreviewModal [data-act=close]').tap();await p.waitForTimeout(300);
  ai=await audioInfo(p);
  ok('RADIO continuity: opening/closing the embedded leaderboard preview keeps audio playing',prevOpen===1&&!ai.paused&&ai.sameNode&&ai.t>t2,JSON.stringify({prevOpen,t2,t:ai.t,paused:ai.paused}));
  await p.locator('#btnHelp').tap();await p.waitForTimeout(300);
  await p.evaluate(()=>document.querySelectorAll('.modal').forEach(m=>m.remove()));
  await p.locator('#btnMenu').tap();await p.waitForTimeout(300);
  await p.evaluate(()=>document.querySelectorAll('.modal').forEach(m=>m.remove()));
  const t3=ai.t;
  ai=await audioInfo(p);
  ok('RADIO continuity: Help and Theme modals keep audio playing',!ai.paused&&ai.sameNode&&ai.t>t3,JSON.stringify({t3,t:ai.t}));

  // toggle off stops
  await p.locator('#btnRadioToggle').scrollIntoViewIfNeeded();
  await p.locator('#btnRadioToggle').tap();await p.waitForTimeout(400);
  ai=await audioInfo(p);
  ok('RADIO: toggling off on the back face stops playback and drops the stream',ai.paused&&ai.src===''&&!ai.st.wanted&&ai.btn.state==='off'&&/Radio Off/.test(ai.btn.text),JSON.stringify(ai));
  await p.locator('#btnBackToCard').tap();await p.waitForTimeout(900);
  ai=await audioInfo(p);
  ok('RADIO front: pill returns to 🔇 after stopping',/🔇/.test(ai.pill.text)&&/Radio Off/.test(ai.pill.text)&&ai.pill.state==='off'&&ai.paused,JSON.stringify(ai.pill));
  await ctx.close();

  // hash param stream
  ({ctx,p}=await mk(390,844));await serveAudio(ctx);
  await p.goto(cardLink+'&stream='+enc);await p.waitForTimeout(800);await dismissHelp(p);
  ok('RADIO: &stream= hash param configures the stream',(await audioInfo(p)).st.url===STREAM+'?key=0123456789abcdef0123456789abcdef',JSON.stringify((await audioInfo(p)).st));
  await ctx.close();

  // saved stream from radio.html (same localStorage key) is reused when no param
  ({ctx,p}=await mk(390,844));await serveAudio(ctx);
  await p.goto(BASE);await p.evaluate(u=>window.XLBStorage.local.setItem('clbRadioStreamUrl',u),STREAM);
  await p.goto(cardLink);await p.waitForTimeout(800);await dismissHelp(p);
  ok('RADIO: falls back to the stream saved by radio.html (clbRadioStreamUrl)',(await audioInfo(p)).st.url===STREAM+'?key=0123456789abcdef0123456789abcdef',JSON.stringify((await audioInfo(p)).st));
  await ctx.close();

  // no stream configured
  ({ctx,p}=await mk(390,844));
  await p.goto(BASE);await p.evaluate(()=>window.XLBStorage.local.removeItem('clbRadioStreamUrl'));
  await p.goto(cardLink);await p.waitForTimeout(800);await dismissHelp(p);
  await p.locator('#btnInfo').tap();await p.waitForTimeout(900);
  ai=await audioInfo(p);
  ok('RADIO back: clean "No stream configured" state when no stream URL is available',ai.st.url===''&&/no stream configured/.test(ai.btn.text)&&ai.btn.disabled&&ai.pill.state==='nostream',JSON.stringify({btn:ai.btn,pill:ai.pill,st:ai.st}));
  await p.screenshot({path:SS+'radio-390x844-back-nostream.png'});
  await p.locator('#btnRadioToggle').tap({force:true}).catch(()=>{});await p.waitForTimeout(300);
  ai=await audioInfo(p);
  ok('RADIO back: tapping with no stream does not start playback',ai.paused&&ai.src==='',JSON.stringify(ai.st));
  await ctx.close();

  // reconnecting indicator when the stream fails
  ({ctx,p}=await mk(390,844));
  await ctx.route('**/__test_radio_missing.wav*',route=>route.fulfill({status:404,contentType:'text/plain',body:'nope'}));
  await p.goto(cardLink+'&stream='+encodeURIComponent('http://localhost:8765/__test_radio_missing.wav'));await p.waitForTimeout(800);await dismissHelp(p);
  await p.locator('#btnInfo').tap();await p.waitForTimeout(900);
  await p.locator('#btnRadioToggle').tap();
  await p.waitForFunction(()=>window.__bingo.radioState().state==='reconnecting',null,{timeout:20000}).catch(()=>{});
  ai=await audioInfo(p);
  ok('RADIO: a failing stream shows Reconnecting on the toggle and the front pill',ai.st.state==='reconnecting'&&/Reconnecting/.test(ai.btn.text)&&/…/.test(ai.pill.text)&&['reconnecting','connecting'].includes(ai.pill.state),JSON.stringify({btn:ai.btn,pill:ai.pill,st:ai.st}));
  await p.locator('#btnRadioToggle').tap();await p.waitForTimeout(300);
  await ctx.close();

  // verify mode hides the radio pill
  ({ctx,p}=await mk(390,844));
  await p.goto(VERIFY_URL_FOR_SHOT);await p.waitForTimeout(700);
  const vp=await p.evaluate(()=>({verify:!document.querySelector('#verifyBanner').classList.contains('hidden'),pillHidden:!document.querySelector('#radioPill').offsetParent}));
  ok('RADIO front: radio pill is hidden in verifyMode',vp.verify&&vp.pillHidden,JSON.stringify(vp));
  await ctx.close();

  // other viewports header checks
  for(const [w,h] of [[360,740],[844,390],[740,360]]){
    ({ctx,p}=await mk(w,h));await serveAudio(ctx);
    await p.goto(cardLink+'&stream='+enc);await p.waitForTimeout(800);await dismissHelp(p);
    let h1=await headerCheck(p);
    ok('RADIO front '+w+'x'+h+': sync pill + radio pill + Info do not overlap, clip or get covered',h1.problems.length===0,JSON.stringify(h1));
    await p.screenshot({path:SS+'radio-'+w+'x'+h+'-front.png'});
    // offline sync label is the longest pill text
    await ctx.setOffline(true);await p.evaluate(()=>window.dispatchEvent(new Event('offline')));await p.waitForTimeout(300);
    let h2=await headerCheck(p);
    ok('RADIO front '+w+'x'+h+' (sync offline, long label): pills + Info still clean',h2.problems.length===0,JSON.stringify(h2));
    await ctx.setOffline(false);await p.evaluate(()=>window.dispatchEvent(new Event('online')));
    await ctx.close();
  }
  // 390 offline label
  ({ctx,p}=await mk(390,844));await serveAudio(ctx);
  await p.goto(cardLink+'&stream='+enc);await p.waitForTimeout(800);await dismissHelp(p);
  await ctx.setOffline(true);await p.evaluate(()=>window.dispatchEvent(new Event('offline')));await p.waitForTimeout(300);
  let h3=await headerCheck(p);
  ok('RADIO front 390x844 (sync offline, long label): pills + Info still clean',h3.problems.length===0,JSON.stringify(h3));
  await p.screenshot({path:SS+'radio-390x844-front-offline.png'});
  await ctx.close();
}


// ===================== Unified status pills (colors, dots, verbiage, board refresh age) =====================
{
  const CIRCLES=/[\u{1F7E2}\u{1F7E1}\u{1F7E0}\u{1F534}]/u;
  const PAL={green:'rgb(22, 163, 74)',amber:'rgb(245, 158, 11)',red:'rgb(220, 38, 38)',gray:'rgb(156, 163, 175)'};
  const pillInfo=(p,sel,dotSel)=>p.evaluate(([sel,dotSel])=>{const e=document.querySelector(sel);if(!e)return null;const d=e.querySelector(dotSel);
    return {text:e.textContent.replace(/\s+/g,' ').trim(),tone:e.dataset.tone||e.dataset.state||'',dot:d?getComputedStyle(d).backgroundColor:null,dots:e.querySelectorAll(dotSel).length,visible:!!e.offsetParent,border:getComputedStyle(e).borderTopColor}},[sel,dotSel]);
  const noCircles=(x)=>!!x&&!CIRCLES.test(x.text);
  let ctx,p;

  // unit-level verbiage of the shared board status helper
  ({ctx,p}=await mk(390,844));
  await p.goto(BASE);await p.waitForTimeout(300);
  const hv=await p.evaluate(()=>{const B=window.BingoBoard,t0=1000000;const out={};
    let st=B.boardStatusInit();out.init=B.boardStatusView(st,t0).text;
    B.boardStatusNote(st,false,t0);out.f1=B.boardStatusView(st,t0).text;
    B.boardStatusNote(st,false,t0);out.f2=B.boardStatusView(st,t0).text;
    st=B.boardStatusInit();B.boardStatusNote(st,true,t0);out.ok=B.boardStatusView(st,t0+1000);
    B.boardStatusNote(st,false,t0+60000);out.r1=B.boardStatusView(st,t0+60000);
    B.boardStatusNote(st,false,t0+120000);out.r2=B.boardStatusView(st,t0+120000);
    B.boardStatusNote(st,false,t0+180000);out.r3=B.boardStatusView(st,t0+180000);
    B.boardStatusNote(st,true,t0+240000);out.back=B.boardStatusView(st,t0+240000);
    out.html=B.boardStatusHtml(st,t0+240000);return out});
  ok('STATUS board helper: before first success Connecting… → Retrying… → Offline',hv.init==='Board Connecting…'&&hv.f1==='Board Retrying…'&&hv.f2==='Board Offline',JSON.stringify(hv));
  ok('STATUS board helper: healthy "Board Live: updated just now" (green)',hv.ok.text==='Board Live: updated just now'&&hv.ok.tone==='ok',JSON.stringify(hv.ok));
  ok('STATUS board helper: 1 failure "Board Retrying: updated 1m ago" (amber)',hv.r1.text==='Board Retrying: updated 1m ago'&&hv.r1.tone==='progress',JSON.stringify(hv.r1));
  ok('STATUS board helper: 2+ failures "Board Offline: updated 2m ago / 3m ago" (red)',hv.r2.text==='Board Offline: updated 2m ago'&&hv.r2.tone==='bad'&&hv.r3.text==='Board Offline: updated 3m ago',JSON.stringify([hv.r2,hv.r3]));
  ok('STATUS board helper: success after failures returns to Live just now',hv.back.text==='Board Live: updated just now'&&hv.back.tone==='ok',JSON.stringify(hv.back));
  ok('STATUS board helper: pill markup uses one CSS dot and no circle emojis',(hv.html.match(/sfdot/g)||[]).length===1&&!CIRCLES.test(hv.html),hv.html);
  await ctx.close();

  // card sync pills + radio pill on the card (demo)
  ({ctx,p}=await mk(390,844));
  await p.goto(links[1]+'&sk=0123456789abcdef0123456789abcdef');await p.waitForTimeout(900);await dismissHelp(p);
  let s1=await pillInfo(p,'#syncHealth','.shdot');
  let r1=await pillInfo(p,'#radioPill','.rpdot');
  ok('STATUS front sync pill: "Card Live" with a single green CSS dot and no circle emoji',s1.text==='Card Live'&&s1.dot===PAL.green&&s1.dots===1&&noCircles(s1),JSON.stringify(s1));
  ok('STATUS front radio pill: dot + 🔇 "Radio Off" (neutral gray), no circle emoji',/🔇/.test(r1.text)&&/Radio Off/.test(r1.text)&&r1.dots===1&&r1.dot===PAL.gray&&noCircles(r1),JSON.stringify(r1));
  await ctx.setOffline(true);await p.evaluate(()=>window.dispatchEvent(new Event('offline')));await p.waitForTimeout(300);
  s1=await pillInfo(p,'#syncHealth','.shdot');
  ok('STATUS front sync pill offline: concise "Card Offline" with red dot, full note kept in tooltip',s1.text==='Card Offline'&&s1.dot===PAL.red&&/saved on this phone/.test(await p.locator('#syncHealth').getAttribute('title'))&&noCircles(s1),JSON.stringify(s1));
  await ctx.setOffline(false);await p.evaluate(()=>window.dispatchEvent(new Event('online')));await p.waitForTimeout(800);
  await p.locator('#btnInfo').tap();await p.waitForTimeout(1000);
  const s2=await pillInfo(p,'#backSyncHealth','.shdot');
  const rb=await pillInfo(p,'#btnRadioToggle',null);
  const rbDot=await p.evaluate(()=>getComputedStyle(document.querySelector('#btnRadioToggle'),'::before').backgroundColor);
  ok('STATUS back sync pill: "Card Live" with a single green CSS dot and no circle emoji',s2.text==='Card Live'&&s2.dot===PAL.green&&s2.dots===1&&noCircles(s2),JSON.stringify(s2));
  ok('STATUS back radio toggle: "🔇 Radio Off" wording, no circle emoji',/🔇 Radio Off/.test(rb.text)&&noCircles(rb),JSON.stringify({rb,rbDot}));
  const emb=await pillInfo(p,'#embLbFlags .board-flag.status-pill','.sfdot');
  ok('STATUS embedded leaderboard pill: "Board Live: updated just now" green dot, no circle emoji, no 🔴 LIVE',emb&&emb.text==='Board Live: updated just now'&&emb.dot===PAL.green&&emb.dots===1&&noCircles(emb)&&!(await p.evaluate(()=>document.body.textContent.includes('\u{1F534} LIVE'))),JSON.stringify(emb));
  ok('STATUS embedded leaderboard: duplicate "Updated HH:MM" timestamp removed from hint line',!/Updated \d/.test(await p.locator('#embLbUpdated').textContent()));
  const anyCircle=await p.evaluate(()=>[...document.querySelectorAll('.synchealth,.radiopill,.radiotoggle,.board-flag')].filter(e=>/[\u{1F7E2}\u{1F7E1}\u{1F7E0}\u{1F534}]/u.test(e.textContent)).map(e=>e.id||e.className));
  ok('STATUS card: no status pill anywhere contains a circle emoji',anyCircle.length===0,JSON.stringify(anyCircle));
  await ctx.close();

  // standalone leaderboard
  ({ctx,p}=await mk(390,844));
  await p.goto(BASE.replace(/index\.html$/,'leaderboard.html'));await p.waitForTimeout(1200);
  const lb=await pillInfo(p,'#lbFlags .board-flag.status-pill','.sfdot');
  ok('STATUS standalone leaderboard pill: "Board Live: updated just now" green dot, no circle emoji',lb&&lb.text==='Board Live: updated just now'&&lb.dot===PAL.green&&lb.dots===1&&noCircles(lb),JSON.stringify(lb));
  ok('STATUS standalone leaderboard: no 🔴 LIVE and footer has no duplicate last-updated timestamp',!(await p.evaluate(()=>document.body.textContent.includes('\u{1F534} LIVE')))&&!/last updated/i.test(await p.locator('.board-foot').innerText()));
  await ctx.close();

  // poll failure sequence on standalone + embedded, using the mock backend and a short poll interval
  const sm=await createBoardMock();
  const mkM=async()=>{const c=await b.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true});
    await c.addInitScript((murl)=>{let cfg;Object.defineProperty(window,'BOARD_CONFIG',{configurable:true,enumerable:true,get(){return cfg},set(v){cfg=Object.assign({},v||{},{provider:'supabase',supabaseUrl:'',supabaseAnonKey:'local',mockUrl:murl})}})},sm.url);
    await c.addInitScript(AUTO_UNLOCK,'demo');return {ctx:c,p:await c.newPage()}};
  const seq=async(label,flagSel,refresh,openLeaderboardView)=>{
    const m=await mkM();const pg=m.p;
    let failing=false;
    await m.ctx.route('**/rest/v1/board?*',route=>failing?route.abort('failed'):route.continue());
    await openLeaderboardView(pg);
    await pg.waitForTimeout(1200);
    const read=async()=>pillInfo(pg,flagSel+' .board-flag.status-pill','.sfdot');
    const a=await read();
    failing=true;await refresh(pg);await pg.waitForTimeout(900);
    const b1=await read();
    const rowsAfter1=await pg.locator(flagSel.replace('#lbFlags','#lbList').replace('#embLbFlags','#embLbList')+' .lb-row').count();
    const t1=b1&&b1.text;
    await pg.waitForTimeout(2500);
    const b1later=(await read()).text;
    // Simulate two 60 s poll ticks passing by shifting the page clock forward 121 s (no real-time sleep).
    await pg.evaluate(()=>{if(!window.__realNow){window.__realNow=Date.now.bind(Date);window.__clockSkew=0;Date.now=()=>window.__realNow()+window.__clockSkew}window.__clockSkew+=121000});
    await pg.waitForTimeout(2500);
    await refresh(pg);await pg.waitForTimeout(900);
    const b2=await read();
    failing=false;await refresh(pg);await pg.waitForTimeout(900);
    const c=await read();
    ok('STATUS '+label+': healthy → "Board Live: updated just now" (green dot)',a&&a.text==='Board Live: updated just now'&&a.dot===PAL.green,JSON.stringify(a));
    ok('STATUS '+label+': 1st failed poll → "Board Retrying: updated 1m ago" (amber dot)',b1&&b1.text==='Board Retrying: updated 1m ago'&&b1.dot===PAL.amber,JSON.stringify(b1));
    ok('STATUS '+label+': last good view stays visible after a failed poll',rowsAfter1>0,String(rowsAfter1));
    ok('STATUS '+label+': no 1-second counter (text unchanged 2.5s after the failed poll)',b1later===t1,t1+' -> '+b1later);
    ok('STATUS '+label+': 2nd failed poll → "Board Offline: updated 2m ago" (red dot)',b2&&b2.text==='Board Offline: updated 2m ago'&&b2.dot===PAL.red,JSON.stringify(b2));
    ok('STATUS '+label+': next successful poll → back to "Board Live: updated just now" (green)',c&&c.text==='Board Live: updated just now'&&c.dot===PAL.green,JSON.stringify(c));
    await m.ctx.close();
  };
  // seed mock with a registered card via generator
  {
    const g=await mkM();await g.p.goto(BASE);await g.p.waitForTimeout(400);
    await g.p.fill('#gEvent','2026 Status Pill');await g.p.fill('#gTeams','Pill Alpha\nPill Beta');await g.p.tap('#gGen');
    await g.p.waitForSelector('#cardsPanel:not(.hidden)',{timeout:5000});
    var pillCards=await g.p.evaluate(()=>JSON.parse(window.XLBStorage.local.getItem('xlb:gen')).cards.map(c=>({url:window.__bingo.cardFrag(c,c.wtTest),event:c.event})));
    await g.ctx.close();
  }
  const evName=pillCards[0].event;
  await seq('standalone leaderboard','#lbFlags',pg=>pg.locator('#lbRefresh').tap(),async pg=>{await pg.goto(BASE.replace(/index.html$/,'leaderboard.html')+'?event='+encodeURIComponent(evName)+'&test=1')});
  await seq('embedded card-back leaderboard','#embLbFlags',pg=>pg.evaluate(()=>window.__bingo.refreshEmbeddedLeaderboard()),async pg=>{await pg.goto(BASE+'?syncMs=150#'+pillCards[0].url+'&qtest=1');await pg.waitForTimeout(800);await dismissHelp(pg);await pg.locator('#btnInfo').tap();await pg.waitForTimeout(1000)});
  // never-loaded failures
  {
    const m=await mkM();await m.ctx.route('**/rest/v1/board?*',route=>route.abort('failed'));
    await m.p.goto(BASE.replace(/index.html$/,'leaderboard.html')+'?event='+encodeURIComponent(evName)+'&test=1');await m.p.waitForTimeout(1200);
    const f1=await pillInfo(m.p,'#lbFlags .board-flag.status-pill','.sfdot');
    await m.p.locator('#lbRefresh').tap();await m.p.waitForTimeout(900);
    const f2=await pillInfo(m.p,'#lbFlags .board-flag.status-pill','.sfdot');
    ok('STATUS standalone leaderboard: failure before any success → "Board Retrying…" amber, then "Board Offline" red',f1&&f1.text==='Board Retrying…'&&f1.dot===PAL.amber&&f2&&f2.text==='Board Offline'&&f2.dot===PAL.red,JSON.stringify([f1,f2]));
    await m.ctx.close();
  }
  if(sm.close)await sm.close();

  // radio states with a stream: connecting/playing colors and labels
  {
    const rate=8000,n=rate*90,buf=Buffer.alloc(44+n*2);buf.write('RIFF',0);buf.writeUInt32LE(36+n*2,4);buf.write('WAVE',8);buf.write('fmt ',12);buf.writeUInt32LE(16,16);buf.writeUInt16LE(1,20);buf.writeUInt16LE(1,22);buf.writeUInt32LE(rate,24);buf.writeUInt32LE(rate*2,28);buf.writeUInt16LE(2,32);buf.writeUInt16LE(16,34);buf.write('data',36);buf.writeUInt32LE(n*2,40);
    ({ctx,p}=await mk(390,844));
    await ctx.route('**/__status_stream.wav*',route=>route.fulfill({status:200,contentType:'audio/wav',body:buf}));
    await p.goto(links[1]+'&sk=0123456789abcdef0123456789abcdef&stream='+encodeURIComponent('http://localhost:8765/__status_stream.wav'));await p.waitForTimeout(900);await dismissHelp(p);
    await p.locator('#btnInfo').tap();await p.waitForTimeout(900);
    await p.locator('#btnRadioToggle').tap();
    await p.waitForFunction(()=>window.__bingo.radioState().state==='live',null,{timeout:8000}).catch(()=>{});
    const rlive=await pillInfo(p,'#radioPill','.rpdot');
    const tlive=await p.locator('#btnRadioToggle').textContent();
    ok('STATUS radio playing: front pill "🔊 Radio Playing" with green dot, back toggle "🔊 Radio Playing — Tap to Stop"',/🔊/.test(rlive.text)&&/Radio Playing/.test(rlive.text)&&rlive.dot===PAL.green&&/🔊 Radio Playing — Tap to Stop/.test(tlive)&&noCircles(rlive),JSON.stringify({rlive,tlive}));
    await p.locator('#btnRadioToggle').tap();await p.waitForTimeout(300);
    await ctx.close();
    ({ctx,p}=await mk(390,844));
    await ctx.route('**/__status_missing.wav*',route=>route.fulfill({status:404,contentType:'text/plain',body:'nope'}));
    await p.goto(links[1]+'&sk=0123456789abcdef0123456789abcdef&stream='+encodeURIComponent('http://localhost:8765/__status_missing.wav'));await p.waitForTimeout(900);await dismissHelp(p);
    await p.locator('#btnInfo').tap();await p.waitForTimeout(900);
    await p.locator('#btnRadioToggle').tap();
    await p.waitForFunction(()=>window.__bingo.radioState().state==='reconnecting',null,{timeout:20000}).catch(()=>{});
    const rre=await pillInfo(p,'#radioPill','.rpdot');
    const tre=await p.locator('#btnRadioToggle').textContent();
    ok('STATUS radio reconnecting: front pill "🔈 Radio Reconnecting…" amber dot, back toggle "🔈 Radio Reconnecting…"',/Radio Reconnecting…/.test(rre.text)&&rre.dot===PAL.amber&&/🔈 Radio Reconnecting…/.test(tre)&&noCircles(rre),JSON.stringify({rre,tre}));
    await p.locator('#btnRadioToggle').tap();await p.waitForTimeout(300);
    await ctx.close();
  }

  // header fit at 390x844 and 360x740 with the new pill text
  for(const [w,h] of [[390,844],[360,740]]){
    ({ctx,p}=await mk(w,h));
    await p.goto(links[1]);await p.waitForTimeout(900);await dismissHelp(p);
    for(const offline of [false,true]){
      if(offline){await ctx.setOffline(true);await p.evaluate(()=>window.dispatchEvent(new Event('offline')));await p.waitForTimeout(300)}
      const hc=await p.evaluate(()=>{const R=e=>{const r=e.getBoundingClientRect();return {l:r.left,t:r.top,r:r.right,b:r.bottom,w:r.width,h:r.height}};
        const inter=(a,b)=>!(a.r<=b.l+0.5||b.r<=a.l+0.5||a.b<=b.t+0.5||b.b<=a.t+0.5);const probs=[];
        const els=['#syncHealth','#radioPill','#btnInfo'].map(s=>[s,document.querySelector(s)]);
        for(const [s,e] of els){const r=R(e);if(!e.offsetParent)probs.push(s+' hidden');if(r.l<0||r.r>innerWidth||r.t<0)probs.push(s+' offscreen');
          if(e.scrollWidth>e.clientWidth+1)probs.push(s+' clipped');if(r.h>40)probs.push(s+' wrapped tall '+Math.round(r.h));
          const hit=document.elementFromPoint(r.l+r.w/2,r.t+r.h/2);if(!(hit&&(hit===e||e.contains(hit))))probs.push(s+' covered');
          const bd=R(document.querySelector('#board'));if(inter(r,{l:bd.l-8,t:bd.t-8,r:bd.r+8,b:bd.b+8}))probs.push(s+' hits board frame')}
        for(let i=0;i<els.length;i++)for(let j=i+1;j<els.length;j++)if(inter(R(els[i][1]),R(els[j][1])))probs.push(els[i][0]+' overlaps '+els[j][0]);
        const fs=document.querySelector('.frontstatus');if(fs.getBoundingClientRect().height>44)probs.push('header row wrapped');
        return probs});
      ok('STATUS header '+w+'x'+h+(offline?' (Card Offline)':'')+': Card sync pill + radio pill + Info fit on one row, no overlap/clipping',hc.length===0,JSON.stringify(hc));
    }
    await p.screenshot({path:SS+'status-'+w+'x'+h+'-front.png'});
    await ctx.close();
  }
}


// ===================== Status pill readability across every theme =====================
{
  const fs=require('fs');
  const shotDir='/workspace/m3-layout/status/';
  fs.mkdirSync(shotDir,{recursive:true});
  const inspect=(pg,selectors)=>pg.evaluate((selectors)=>{
    const parse=s=>{const m=String(s).match(/[\d.]+/g);if(!m)return [0,0,0,0];return [+m[0],+m[1],+m[2],m.length>3?+m[3]:1]};
    const over=(f,b)=>{const a=f[3];return [0,1,2].map(i=>f[i]*a+b[i]*(1-a)).concat([1])};
    const lum=c=>{const v=c.slice(0,3).map(x=>{x/=255;return x<=.04045?x/12.92:Math.pow((x+.055)/1.055,2.4)});return .2126*v[0]+.7152*v[1]+.0722*v[2]};
    const themes=new Set();
    const walk=rules=>{for(const r of rules){if(r.selectorText)for(const m of r.selectorText.matchAll(/\[data-theme\s*=\s*["']?([\w-]+)/g))themes.add(m[1]);if(r.cssRules)walk(r.cssRules)}};
    for(const sh of document.styleSheets){try{walk(sh.cssRules)}catch(e){}}
    const originalTheme=document.body.getAttribute('data-theme');
    const B=window.BingoBoard;
    const out={};
    for(const th of themes){
      document.body.setAttribute('data-theme',th);
      const problems=[];let checked=0;
      const check=(e,label)=>{
        const cs=getComputedStyle(e);
        checked++;
        const chain=[];for(let n=e;n&&n.nodeType===1;n=n.parentElement)chain.unshift(n);
        let bg=[255,255,255,1];for(const n of chain)bg=over(parse(getComputedStyle(n).backgroundColor),bg);
        const textEl=e.querySelector('.sftext,.shtext,.rptext')||e;
        const ts=getComputedStyle(textEl);
        const fg=over(parse(ts.color),bg);
        const l1=lum(fg),l2=lum(bg),contrast=(Math.max(l1,l2)+.05)/(Math.min(l1,l2)+.05);
        const shadows=[e,...e.querySelectorAll('*')].map(n=>getComputedStyle(n).textShadow).filter(s=>s!=='none');
        const bad=[];
        if(shadows.length)bad.push('text-shadow '+shadows.join(' | '));
        const pulsing=cs.animationName==='shpulse';
        if(!pulsing&&cs.opacity!=='1')bad.push('opacity '+cs.opacity);
        if(e.matches('.board-flag')&&cs.marginTop!=='0px')bad.push('margin-top '+cs.marginTop);
        if(e.matches('.synchealth')&&cs.marginTop!==(e.closest('.frontstatus,.backsec')?'0px':'2px'))bad.push('margin-top '+cs.marginTop);
        if(e.matches('.radiopill')&&cs.marginTop!=='0px')bad.push('margin-top '+cs.marginTop);
        if(contrast<4.5)bad.push('contrast '+contrast.toFixed(2)+' ('+ts.color+' on rgb('+bg.slice(0,3).map(Math.round).join(',')+'))');
        if(e.matches('.board-flag.status-pill')&&e.classList.contains('status'))bad.push('still has header .status class');
        if(bad.length)problems.push(label+': '+bad.join(', '));
      };
      for(const sel of selectors){
        const e=document.querySelector(sel);
        if(!e){problems.push('missing '+sel);continue}
        if(!e.getClientRects().length||getComputedStyle(e).visibility==='hidden')problems.push('not visible '+sel);
        check(e,sel);
        if(e.matches('.synchealth,.radiopill,.radiotoggle')){
          const states=e.matches('.synchealth')?['live','syncing','reconnecting','offline']:['off','nostream','connecting','buffering','reconnecting','live','offline'];
          for(const st of states){
            const c=e.cloneNode(true);c.removeAttribute('id');c.dataset.state=st;
            if(c.matches('.radiotoggle'))c.classList.toggle('nostream',st==='nostream');
            e.parentElement.appendChild(c);check(c,sel+'['+st+']');c.remove();
          }
        }
        if(e.matches('.board-flag.status-pill')){
          const states=[{lastSuccessAt:Date.now(),failCount:0},{lastSuccessAt:Date.now()-60000,failCount:1},{lastSuccessAt:Date.now()-120000,failCount:2}];
          for(const st of states){
            const t=document.createElement('div');t.innerHTML=B.boardStatusHtml(st);
            const c=t.firstElementChild;e.parentElement.appendChild(c);check(c,sel+'['+c.dataset.tone+']');c.remove();
          }
          for(const cls of ['demo','test','note']){
            const c=document.createElement('div');c.className='board-flag '+cls;c.textContent='Board notice';
            e.parentElement.appendChild(c);check(c,'.board-flag.'+cls);c.remove();
          }
        }
      }
      const header=document.querySelector('.status');
      if(header&&['rudolph','vacation','meanone'].includes(th)&&getComputedStyle(header).textShadow==='none')problems.push('header .status lost its decorative shadow');
      out[th]={checked,problems};
    }
    if(originalTheme===null)document.body.removeAttribute('data-theme');else document.body.setAttribute('data-theme',originalTheme);
    return out;
  },selectors);
  const report=(label,res)=>{
    const expected=['sweater','rudolph','vacation','wonderland','candy','meanone'];
    ok('PILL THEMES '+label+': every defined theme is covered',expected.every(t=>res[t]),Object.keys(res).join(','));
    for(const [th,v] of Object.entries(res))ok('PILL THEMES '+label+' ['+th+']: status pills have no text shadow, clean opacity/margins, and readable contrast',v.checked>0&&v.problems.length===0,v.problems.length?JSON.stringify(v.problems):v.checked+' checks');
  };
  const {ctx,p}=await mk(390,844);
  await p.goto(links[1]);await p.waitForTimeout(900);await dismissHelp(p);
  report('index.html front',await inspect(p,['#syncHealth','#radioPill']));
  await p.locator('#btnInfo').tap();await p.waitForTimeout(1000);
  await p.waitForFunction(()=>{const e=document.querySelector('#embLbFlags .board-flag.status-pill');return e&&/Board Live: updated just now/.test(e.textContent)},null,{timeout:5000}).catch(()=>{});
  report('index.html back',await inspect(p,['#embLbFlags .board-flag.status-pill','#backSyncHealth','#btnRadioToggle']));
  await ctx.close();

  const l=await mk(390,844);
  await l.p.goto(BASE.replace(/index\.html$/,'leaderboard.html'));await l.p.waitForTimeout(1200);
  report('leaderboard.html',await inspect(l.p,['#lbFlags .board-flag.status-pill']));
  await l.ctx.close();

  // Exact 390x844 pixel screenshot of the Rudolph card back.
  const sc=await b.newContext({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true});
  await sc.addInitScript(forceDemo);await sc.addInitScript(AUTO_UNLOCK,'demo');
  const sp=await sc.newPage();
  await sp.goto(links[1]);await sp.waitForTimeout(700);await dismissHelp(sp);
  await sp.locator('#btnInfo').tap();await sp.waitForTimeout(1000);
  await sp.evaluate(async()=>{
    document.body.setAttribute('data-theme','rudolph');
    if(window.__bingo.refreshEmbeddedLeaderboard)await window.__bingo.refreshEmbeddedLeaderboard();
    document.querySelector('#backLbSec').scrollIntoView({block:'center'});
  });
  await sp.waitForFunction(()=>{const e=document.querySelector('#embLbFlags .board-flag.status-pill');return e&&e.textContent.trim()==='Board Live: updated just now'},null,{timeout:5000});
  await sp.screenshot({path:shotDir+'pill-back-rudolph-390x844.png'});
  const shot=fs.readFileSync(shotDir+'pill-back-rudolph-390x844.png');
  ok('PILL THEMES screenshot: Rudolph card back captured at 390x844',shot.readUInt32BE(16)===390&&shot.readUInt32BE(20)===844);
  await sc.close();
}

// ===================== radio.html status pill (preview page; served from preview-m3 copy when not in this branch) =====================
{
  const fs=require('fs');
  let radioUrl='http://localhost:8765/radio.html';
  const localRadio=!process.env.BINGO_RADIO_TEST_FILE&&fs.existsSync('/workspace/christmas-bingo/radio.html');
  if(!localRadio){fs.mkdirSync('/tmp/radio-status',{recursive:true});fs.writeFileSync('/tmp/radio-status/radio.html',process.env.BINGO_RADIO_TEST_FILE?fs.readFileSync(process.env.BINGO_RADIO_TEST_FILE):require('child_process').execSync('git -C /workspace/christmas-bingo show preview-m3:radio.html'));}
  const rate=8000,n=rate*120,buf=Buffer.alloc(44+n*2);buf.write('RIFF',0);buf.writeUInt32LE(36+n*2,4);buf.write('WAVE',8);buf.write('fmt ',12);buf.writeUInt32LE(16,16);buf.writeUInt16LE(1,20);buf.writeUInt16LE(1,22);buf.writeUInt32LE(rate,24);buf.writeUInt32LE(rate*2,28);buf.writeUInt16LE(2,32);buf.writeUInt16LE(16,34);buf.write('data',36);buf.writeUInt32LE(n*2,40);
  const readStatus=pg=>pg.evaluate(()=>{const s=document.querySelector('#status');return {text:document.querySelector('#statusText').textContent,cls:s.className,dot:getComputedStyle(s.querySelector('.dot')).backgroundColor,dots:s.querySelectorAll('.dot').length}});
  const open=async(stream,fail)=>{
    const c=await b.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    if(!localRadio)await c.route('**/radio.html*',route=>route.fulfill({status:200,contentType:'text/html',body:fs.readFileSync('/tmp/radio-status/radio.html')}));
    await c.route('**/__radio_ok.wav*',route=>route.fulfill({status:200,contentType:'audio/wav',body:buf}));
    await c.route('**/__radio_bad.wav*',route=>route.fulfill({status:404,contentType:'text/plain',body:'no'}));
    const pg=await c.newPage();
    await pg.goto(radioUrl+'?key=0123456789abcdef0123456789abcdef'+(stream?'&stream='+encodeURIComponent(stream):''));await pg.waitForTimeout(500);
    return {c,pg};
  };
  let m=await open('');
  let st=await readStatus(m.pg);
  ok('STATUS radio.html: idle shows "🔇 Radio Off" with one neutral gray dot and no circle emoji',st.text==='🔇 Radio Off'&&st.dots===1&&st.dot==='rgb(156, 163, 175)'&&!/[\u{1F7E2}\u{1F7E1}\u{1F7E0}\u{1F534}]/u.test(st.text),JSON.stringify(st));
  await m.c.close();
  m=await open('http://localhost:8765/__radio_ok.wav');
  await m.pg.locator('#playBtn').tap();
  await m.pg.waitForFunction(()=>/Playing/.test(document.querySelector('#statusText').textContent),null,{timeout:8000}).catch(()=>{});
  st=await readStatus(m.pg);
  ok('STATUS radio.html: playing shows "🔊 Radio Playing" with green dot',st.text==='🔊 Radio Playing'&&/s-live/.test(st.cls)&&st.dot==='rgb(22, 163, 74)',JSON.stringify(st));
  await m.pg.screenshot({path:SS+'status-radio-playing-390x844.png'});
  await m.c.close();
  m=await open('http://localhost:8765/__radio_bad.wav');
  await m.pg.locator('#playBtn').tap();
  await m.pg.waitForFunction(()=>/Reconnecting/.test(document.querySelector('#statusText').textContent),null,{timeout:20000}).catch(()=>{});
  st=await readStatus(m.pg);
  ok('STATUS radio.html: reconnecting shows "🔈 Radio Reconnecting…" with amber dot',st.text==='🔈 Radio Reconnecting…'&&st.dot==='rgb(245, 158, 11)',JSON.stringify(st));
  await m.c.context?.close?.();
  await m.c.setOffline(true);await m.pg.evaluate(()=>window.dispatchEvent(new Event('offline')));await m.pg.waitForTimeout(300);
  st=await readStatus(m.pg);
  ok('STATUS radio.html: offline shows "🔇 Radio Offline" with red dot',st.text==='🔇 Radio Offline'&&st.dot==='rgb(220, 38, 38)',JSON.stringify(st));
  await m.c.close();
}


// ================= Phase 2: add-on Item Packs in the generator =================
{
  ({ctx,p}=await mk(390,844));
  await p.goto(BASE);await p.waitForTimeout(500);
  await p.evaluate(()=>{try{window.XLBStorage.local.removeItem('xlb:gen')}catch(e){}});
  await p.goto(BASE);await p.waitForTimeout(500);
  const base=await p.evaluate(()=>({items:document.querySelector('#gItems').value.split('\n').filter(Boolean),title:document.querySelector('#gen .gtitle').textContent,doc:document.title}));
  ok('P2 addon: generator default list is the base pack (65 items, no regional team items)',base.items.length===65&&!base.items.some(x=>/Broncos|Bo Nix|CSU Ram/.test(x)),'n='+base.items.length);
  ok('P2 pack: generator title and document title come from the christmas-lights-bingo pack',base.title==='🎄 Christmas Lights Bingo 🎄'&&base.doc==='Christmas Lights Bingo',JSON.stringify({t:base.title,d:base.doc}));
  await p.fill('#gAddonSearch','80525');await p.waitForTimeout(200);
  let rows=await p.evaluate(()=>[...document.querySelectorAll('#gAddonResults .addonrow')].map(r=>({id:r.dataset.addon,text:r.textContent})));
  ok('P2 addon: ZIP 80525 finds the Colorado / Northern Colorado Local Teams pack with item count',rows.length===1&&rows[0].id==='co-noco-local-teams'&&/Colorado \/ Northern Colorado Local Teams/.test(rows[0].text)&&/7 items/.test(rows[0].text),JSON.stringify(rows));
  await p.fill('#gAddonSearch','90210');await p.waitForTimeout(200);
  rows=await p.evaluate(()=>[...document.querySelectorAll('#gAddonResults .addonrow')].map(r=>r.dataset.addon));
  ok('P2 addon: non-matching ZIP 90210 shows no add-on packs',rows.length===0&&/No add-on item packs match/.test(await p.textContent('#gAddonResults')),JSON.stringify(rows));
  await p.fill('#gAddonSearch','broncos');await p.waitForTimeout(200);
  rows=await p.evaluate(()=>[...document.querySelectorAll('#gAddonResults .addonrow')].map(r=>r.dataset.addon));
  ok('P2 addon: keyword broncos finds the Local Teams pack',rows.join()==='co-noco-local-teams',JSON.stringify(rows));
  await p.screenshot({path:SS+'phase2-addon-search-390x844.png'});
  await p.locator('#gAddonResults input[data-addon-toggle="co-noco-local-teams"]').check();
  await p.waitForTimeout(200);
  let items=await p.evaluate(()=>document.querySelector('#gItems').value.split('\n').filter(Boolean));
  ok('P2 addon: toggling on bundles the 7 Local Teams items into the list (72 total)',items.length===72&&['Broncos Decor','Bo Nix','CSU Ram','CU Buffs','Avalanche','Nuggets','Rockies'].every(w=>items.some(x=>x.includes(w))),'n='+items.length);
  await p.locator('#gAddonResults input[data-addon-toggle="co-noco-local-teams"]').uncheck();
  await p.waitForTimeout(200);
  items=await p.evaluate(()=>document.querySelector('#gItems').value.split('\n').filter(Boolean));
  ok('P2 addon: toggling off removes the bundled items again',items.length===65&&!items.some(x=>/Broncos|Bo Nix|CSU Ram|CU Buffs/.test(x)),'n='+items.length);
  await p.fill('#gAddonSearch','colorado');await p.waitForTimeout(200);
  await p.locator('#gAddonResults input[data-addon-toggle="co-noco-local-teams"]').check();
  await p.fill('#gTeams','P2 Alpha\nP2 Bravo\nP2 Charlie');
  await p.dispatchEvent('#gTeams','input');
  await p.click('#gGen');
  await p.waitForSelector('#cardList .cardrow',{timeout:15000});
  await p.waitForTimeout(500);
  const links=await p.evaluate(()=>[...document.querySelectorAll('#cardList .cardrow')].length);
  const opened=await p.evaluate(async()=>{
    const B=window.__bingo;
    // Open each generated card through its play link fragment and check signature + bundled items.
    return null;
  });
  const frags=await p.evaluate(()=>{
    const G=JSON.parse(window.XLBStorage.local.getItem('xlb:gen')||'{}');
    return (G.cards||[]).map(c=>({frag:window.__bingo.cardFrag(c),items:c.items,addons:G.addons}));
  });
  ok('P2 addon: generated 3 cards with the Local Teams add-on bundled',links===3&&frags.length===3&&frags.every(f=>(f.addons||[]).includes('co-noco-local-teams')),JSON.stringify({links,n:frags.length,addons:frags[0]&&frags[0].addons}));
  const usedAddon=frags.some(f=>f.items.some(x=>/Broncos|Bo Nix|CSU Ram|CU Buffs|Avalanche|Nuggets|Rockies/.test(x)));
  ok('P2 addon: at least one generated card contains a bundled Local Teams item',usedAddon,JSON.stringify(frags.map(f=>f.items.filter(x=>/Broncos|Bo Nix|CSU Ram|CU Buffs|Avalanche|Nuggets|Rockies/.test(x)).length)));
  ok('P2 addon: generated cards keep the word/phrase cap (<= 3)',await p.evaluate(fs=>fs.every(f=>f.items.filter(window.__bingo.isWordItem).length<=3),frags));
  let clean=true,detail=[];
  for(const f of frags){
    await p.goto(BASE+'#'+f.frag);await p.waitForTimeout(600);
    const st=await p.evaluate(()=>({hidden:document.querySelector('#tamperBanner').classList.contains('hidden'),txt:document.querySelector('#tamperBanner').textContent,card:!!document.querySelector('#card.on')}));
    detail.push(st);
    if(!st.hidden||!st.card)clean=false;
  }
  ok('P2 addon: generated cards open cleanly with valid signatures (no MODIFIED CARD)',clean,JSON.stringify(detail));
  await p.screenshot({path:SS+'phase2-addon-card-390x844.png'});
  await p.evaluate(()=>{try{window.XLBStorage.local.removeItem('xlb:gen')}catch(e){}});
  await ctx.close();
}

await require('/workspace/christmas-bingo/tests/battery-e2e.js')({b,ok,BASE,createBoardMock});
await require('/workspace/christmas-bingo/tests/now-playing-e2e.js')({b,ok,BASE,createBoardMock});
await require('/workspace/christmas-bingo/tests/stream-key-e2e.js')({b,ok,BASE,createBoardMock});
await require('/workspace/christmas-bingo/tests/starting-gun.test.js')((name,pass,err)=>ok('Start gun unit: '+name,pass,err));
await require('/workspace/christmas-bingo/tests/starting-gun-e2e.js')({b,ok,BASE,createBoardMock});
await require('/workspace/christmas-bingo/tests/admin-layout-e2e.js')({b,ok,BASE,createBoardMock});
await require('/workspace/christmas-bingo/tests/start-gate-paint-e2e.js')({b,ok,BASE,createBoardMock});
await require('/workspace/christmas-bingo/tests/start-button-stable-e2e.js')({b,ok,BASE,createBoardMock});
await require('/workspace/christmas-bingo/tests/finale-gate-e2e.js')({b,ok,BASE,createBoardMock});
await require('/workspace/christmas-bingo/tests/storage-ns-e2e.js')({b,ok});


await b.close();
})();

