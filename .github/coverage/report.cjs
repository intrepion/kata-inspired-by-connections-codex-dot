const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {createServer}=require("node:http");
const {execFileSync}=require("node:child_process");
const {createCoverageMap}=require("istanbul-lib-coverage");
const {createInstrumenter}=require("istanbul-lib-instrument");
const ts=require("typescript");
const {chromium}=require(process.env.THREAD_PLAYWRIGHT);
const corpus=fs.readdirSync(".").filter(x=>/^(additional-puzzles|batch-\d+)\.js$/.test(x));
const files=["app.ts","game.ts","puzzles.ts",...corpus],resources=new Map(),zeros={};
for(const f of files){
 const i=createInstrumenter({esModules:true,parserPlugins:["typescript"],coverageGlobalScope:"globalThis",coverageGlobalScopeFunc:false});
 const instrumented=i.instrumentSync(fs.readFileSync(f,"utf8"),f);
 zeros[f]=i.lastFileCoverage();
 if(f.endsWith(".js")){resources.set("/"+f,["text/javascript",instrumented]);continue;}
 const {outputText,diagnostics}=ts.transpileModule(instrumented,{fileName:f,reportDiagnostics:true,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}});
 assert.ok(!diagnostics.some(x=>x.category===ts.DiagnosticCategory.Error));
 resources.set("/"+f.replace(/\.ts$/,".js"),["text/javascript",outputText]);
}
resources.set("/",["text/html",fs.readFileSync("index.html")]);
resources.set("/style.css",["text/css",fs.readFileSync("style.css")]);
const server=createServer((q,s)=>{const row=resources.get(q.url);if(!row){s.writeHead(404).end();return;}
 s.writeHead(200,{"Content-Type":row[0],"Cache-Control":"no-store"}).end(row[1]);});
const cov=createCoverageMap(zeros);
async function run(){
 const stage=fs.mkdtempSync(path.join(os.tmpdir(),"common-thread-coverage-"));
 try{
  fs.writeFileSync(path.join(stage,"package.json"),'{"type":"module"}');
  fs.mkdirSync(path.join(stage,"test"));
  for(const [name,[type,body]] of resources)if(type==="text/javascript")fs.writeFileSync(path.join(stage,name.slice(1)),body);
  fs.writeFileSync(path.join(stage,"test/game.test.js"),fs.readFileSync("test/game.test.js","utf8")+
   '\nimport {after as coverageAfter} from "node:test";import {writeFileSync as coverageWrite} from "node:fs";coverageAfter(()=>coverageWrite("coverage.json",JSON.stringify(globalThis.__coverage__)));\n');
  execFileSync(process.execPath,["--test","test/game.test.js"],{cwd:stage,stdio:"inherit",timeout:30000});
  cov.merge(JSON.parse(fs.readFileSync(path.join(stage,"coverage.json"),"utf8")));
 }finally{fs.rmSync(stage,{recursive:true,force:true});}
 await new Promise((res,rej)=>server.once("error",rej).listen(0,"127.0.0.1",res));
 const origin="http://127.0.0.1:"+server.address().port;
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined});
 try{
  const page=await browser.newPage();
  const errs=[];page.on("pageerror",e=>errs.push(e.message));
  await page.route("**/*",r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.goto(origin);
  await page.locator(".tile").first().waitFor();
  assert.equal(await page.locator(".tile").count(),16);
  await page.locator("#practice").click();
  await page.locator("#note-mode").click();
  await page.locator('[data-note="green"]').click();
  const noted=await page.locator(".tile").first().getAttribute("data-word");
  const notedTile=page.locator(".tile[data-word="+JSON.stringify(noted)+"]");
  await notedTile.click();
  await page.locator('[data-note="blue"]').click();
  await notedTile.click();
  assert.match(await notedTile.getAttribute("aria-label"),/green, blue notes/);
  await notedTile.click();
  await page.locator('[data-note="green"]').click();
  await notedTile.click();
  assert.match(await page.locator("#message").innerText(),/all notes cleared/);
  await notedTile.click();
  assert.equal(await page.locator("#clear-notes").isEnabled(),true);
  await page.locator("#clear-notes").click();
  assert.equal(await page.locator("#clear-notes").isEnabled(),false);
  await page.locator("#guess-mode").click();
  const board=await page.evaluate(async()=>{
   const {puzzles}=await import("/puzzles.js");
   const words=new Set([...document.querySelectorAll(".tile")].map(b=>b.dataset.word));
   const p=puzzles.find(x=>x.groups.every(g=>g.words.every(w=>words.has(w))));
   if(!p)throw Error("Cannot find displayed board");
   return p.groups;
  });
  const group=board[0].words;
  const wordTile=w=>page.locator(".tile[data-word="+JSON.stringify(w)+"]");
  await wordTile(group[0]).click();
  assert.equal(await wordTile(group[0]).getAttribute("aria-pressed"),"true");
  await wordTile(group[0]).click();
  assert.equal(await wordTile(group[0]).getAttribute("aria-pressed"),"false");
  for(const w of group)await wordTile(w).click();
  await wordTile(board[1].words[0]).click();
  assert.equal(await wordTile(board[1].words[0]).getAttribute("aria-pressed"),"false");
  await page.locator("#clear").click();
  const pick=async words=>{for(const w of words)await page.locator(".tile[data-word="+JSON.stringify(w)+"]").click();await page.locator("#submit").click();};
  await pick([...board[0].words.slice(0,3),board[1].words[0]]);
  assert.match(await page.locator("#message").textContent(),/one word away/i);
  await pick([...board[0].words.slice(0,3),board[1].words[0]]);
  assert.match(await page.locator("#message").textContent(),/already tried/i);
  await page.locator("#clear").click();
  assert.equal(await page.locator("#submit").isDisabled(),true);
  for(const g of board)await pick(g.words);
  assert.match(await page.locator("#count").textContent(),/4 \/ 4/);
  await page.locator("#stats").click();await page.locator("#statistics").waitFor();await page.locator("#close-stats").click();
  assert.deepEqual(errs,[]);
  const hit=await page.evaluate(()=>globalThis.__coverage__);
  assert.deepEqual(Object.keys(hit).sort(),[...files].sort());
  for(const f of corpus)assert.ok(Object.values(hit[f].s).every(n=>n>0),f+" was not fully initialized");
  cov.merge(hit);
  await page.locator("#help").click();await page.locator("#instructions").waitFor();await page.locator("#got-it").click();
  await page.locator("#new-practice").click();
  await page.locator("#shuffle").click();
  const groups=await page.evaluate(async()=>{
   const {puzzles}=await import("/puzzles.js");
   const w=new Set([...document.querySelectorAll(".tile")].map(x=>x.dataset.word));
   return puzzles.find(p=>p.groups.every(g=>g.words.every(x=>w.has(x)))).groups;
  });
  await pick(groups[0].words);
  for(let i=0;i<4;i++){
   await pick([groups[1].words[i],groups[2].words[0],groups[3].words[0],groups[3].words[1]]);
  }
  await page.locator("#end").waitFor();
  assert.equal(await page.locator(".tile:disabled").count(),12);
  assert.equal(await page.locator("#board .solved").count(),1);
  assert.equal(await page.locator("#end .solved").count(),3);
  assert.equal(await page.locator("#history-list li").count(),5);
  await page.locator("#restart").click();
  await page.locator(".tile").first().waitFor();
  assert.equal(await page.locator(".tile").count(),16);
  cov.merge(await page.evaluate(()=>globalThis.__coverage__));
  const noStore=await browser.newPage();
  try{
   await noStore.route("**/*",r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
   await noStore.addInitScript(()=>{
    Storage.prototype.getItem=()=>{throw Error("Storage blocked");};
    Storage.prototype.setItem=()=>{throw Error("Storage blocked");};
   });
   await noStore.goto(origin);
   await noStore.locator("#storage-warning").waitFor();
   await noStore.locator("#practice").click();
   await noStore.locator(".tile").first().waitFor();
   assert.equal(await noStore.locator(".tile").count(),16);
   cov.merge(await noStore.evaluate(()=>globalThis.__coverage__));
  }finally{await noStore.close();}
  const rollover=await browser.newPage();
  try{
   await rollover.route("**/*",r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
   await rollover.clock.install({time:new Date("2026-10-29T23:59:50Z")});
   await rollover.addInitScript(()=>{
    const day=Math.floor(Date.now()/86400000),prefix="common-thread-v2-";
    localStorage.setItem(prefix+"stats",JSON.stringify({daily:{historic:{won:true}},practice:{}}));
    const reloadState=localStorage.getItem(prefix+"daily-"+day);
    if(reloadState===null){
     window.addUnrecognizedGuess=()=>{
      const key=prefix+"daily-"+day;
      const state=JSON.parse(localStorage.getItem(key));
      state.history.push({outcome:"unrecognized-stored-result"});
      localStorage.setItem(key,JSON.stringify(state));
     };
    }
    let hidden=false;
    Object.defineProperty(document,"hidden",{configurable:true,get:()=>hidden});
    window.showTestTab=value=>{hidden=!value;document.dispatchEvent(new Event("visibilitychange"));};
    window.readDailyKeys=()=>Object.keys(localStorage).filter(key=>key.startsWith(prefix+"daily-")).sort();
   });
   await rollover.goto(origin);
   assert.match(await rollover.locator("#puzzle-number").innerText(),/20755/);
   await rollover.evaluate(()=>window.addUnrecognizedGuess());
   cov.merge(await rollover.evaluate(()=>globalThis.__coverage__));
   await rollover.reload();
   assert.match(await rollover.locator("#history-list li").first().innerText(),/Earlier guess.*Result unavailable/s);
   await rollover.evaluate(()=>window.showTestTab(true));
   assert.match(await rollover.locator("#puzzle-number").innerText(),/20755/);
   await rollover.locator("#note-mode").click();
   await rollover.locator(".tile").first().click();
   await rollover.locator("#stats").click();
   assert.match(await rollover.locator("#daily-stats").innerText(),/1 older wins with mistakes unknown/);
   await rollover.locator("#close-stats").click();
   await rollover.evaluate(()=>window.showTestTab(false));
   await rollover.clock.setFixedTime(new Date("2026-10-30T00:00:01Z"));
   assert.match(await rollover.locator("#puzzle-number").innerText(),/20755/);
   await rollover.evaluate(()=>window.showTestTab(true));
   assert.match(await rollover.locator("#puzzle-number").innerText(),/20756/);
   assert.deepEqual(await rollover.evaluate(()=>window.readDailyKeys()),["common-thread-v2-daily-20755","common-thread-v2-daily-v3-20756"]);
   await rollover.locator("#practice").click();
   const practice=await rollover.locator(".tile").allTextContents();
   await rollover.clock.setFixedTime(new Date("2026-10-31T00:00:01Z"));
   await rollover.evaluate(()=>window.showTestTab(true));
   assert.deepEqual(await rollover.locator(".tile").allTextContents(),practice);
   await rollover.clock.setFixedTime(new Date("2026-11-01T00:00:01Z"));
   await rollover.locator("#daily").click();
   assert.match(await rollover.locator("#puzzle-number").innerText(),/20758/);
   cov.merge(await rollover.evaluate(()=>globalThis.__coverage__));
  }finally{await rollover.close();}
  assert.deepEqual(errs,[]);
  console.log(`Corpus: ${corpus.length} authored modules initialized in Chromium.`);
  console.log("PASS: note colors, duplicate one-away guess, solve, and statistics");
 }finally{await browser.close();}
 for(const k of ["lines","branches"]){const x=cov.getCoverageSummary()[k];console.log(`First-party app ${k}: ${x.covered}/${x.total} (${(100*x.covered/x.total).toFixed(2)}%)`);}
}
run().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());
