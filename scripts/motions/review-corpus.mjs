// Builds dist/review: a human scoring page and measurements for the fixed motion corpus.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compileAnimation, renderHtml, sampleAnimation } from "../../dist/index.js";
import { exchangeLegs } from "../../dist/rig-kinematics.js";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const out = path.join(repo, "dist", "review");
const source = (await readFile(path.join(repo, "motions", "review-corpus.json"), "utf8")).replace(/\r\n/g, "\n");
const corpus = JSON.parse(source);
const corpusHash = createHash("sha256").update(source).digest("hex").slice(0, 8);
const build = execFileSync("git", ["describe", "--always", "--dirty"], { cwd: repo, encoding: "utf8" }).trim();

const SWAP = { left: "right", right: "left", "center-left": "center-right", "center-right": "center-left" };
const mirror = value => typeof value === "string" ? SWAP[value] ?? value : { ...value, x: corpus.canvas.width - value.x };

function compile(item, actions, direction, speed) {
  const flip = direction === "left" ? mirror : value => value;
  return compileAnimation({
    version: "stickman.animation/v2",
    canvas: corpus.canvas,
    actors: [{
      id: "a",
      x: flip(item.x),
      facing: direction,
      actions: actions.map(action => ({
        ...action,
        ...(action.to !== undefined ? { to: flip(action.to) } : {}),
        ...(speed !== 1 ? { speed } : {})
      }))
    }]
  });
}

function measure(program) {
  const { durationMs } = program.spec;
  const count = Math.round(durationMs / 1000 * 30);
  const times = Array.from({ length: count + 1 }, (_, i) => Math.min(durationMs, i * 1000 / 30));
  const at = time => sampleAnimation(program, time).actors[0];
  const frames = times.map(at);
  const shuffled = [...times.keys()].sort((a, b) => (a * 7919) % times.length - (b * 7919) % times.length);
  const deterministic = shuffled.every(i => JSON.stringify(at(times[i])) === JSON.stringify(frames[i]));

  const lengths = new Map();
  const anchors = {};
  let footSlidePx = 0, maxJointStepPx = 0, floorPenetrationPx = 0, flightFrames = 0;
  // Side-on legs look identical: relabel them when that explains almost all of a jump.
  const legDistance = (segments, previous) => segments.reduce((sum, segment) => {
    const before = /-(thigh|shin)$/.test(segment.id) && previous.get(segment.id);
    return before ? sum + Math.hypot(segment.x2 - before.x2, segment.y2 - before.y2) : sum;
  }, 0);
  let previous = null;
  for (const frame of frames) {
    const exchanged = previous && exchangeLegs(frame.segments);
    const segments = exchanged && legDistance(exchanged, previous) < 0.25 * legDistance(frame.segments, previous) ? exchanged : frame.segments;
    let planted = 0;
    for (const segment of segments) {
      const length = Math.hypot(segment.x2 - segment.x1, segment.y2 - segment.y1);
      const range = lengths.get(segment.id) ?? [length, length];
      lengths.set(segment.id, [Math.min(range[0], length), Math.max(range[1], length)]);
      floorPenetrationPx = Math.max(floorPenetrationPx, segment.y2 - frame.groundY);
      const before = previous?.get(segment.id);
      if (before) maxJointStepPx = Math.max(maxJointStepPx, Math.hypot(segment.x2 - before.x2, segment.y2 - before.y2));
      if (!segment.id.endsWith("-shin")) continue;
      // A support interval is every consecutive frame with this foot on the ground.
      if (frame.groundY - segment.y2 > 0.25) { delete anchors[segment.id]; continue; }
      planted++;
      anchors[segment.id] ??= segment.x2;
      footSlidePx = Math.max(footSlidePx, Math.abs(segment.x2 - anchors[segment.id]));
    }
    if (!planted) flightFrames++;
    previous = new Map(segments.map(s => [s.id, s]));
  }

  const round = value => Math.round(value * 100) / 100;
  return {
    durationMs: Math.round(durationMs),
    deterministic,
    footSlidePx: round(footSlidePx),
    boneLengthChangePct: round(Math.max(...[...lengths.values()].map(([min, max]) => (max - min) / max * 100))),
    maxJointStepPx: round(maxJointStepPx),
    floorPenetrationPx: round(floorPenetrationPx),
    flightFrames
  };
}

const items = [];
const metrics = [];
for (const item of corpus.items) {
  const views = {};
  const variants = [];
  for (const [route, actions] of [["normal", item.actions], ...(item.short ? [["short", item.short]] : [])]) {
    for (const direction of ["right", "left"]) {
      for (const speed of [1, 0.5, 2]) {
        const result = compile(item, actions, direction, speed);
        const label = { route, direction, speed };
        if (!result.valid) {
          if (route === "normal" && speed === 1) throw new Error(`${item.id}: ${result.diagnostics.map(d => d.message).join("; ")}`);
          variants.push({ ...label, rejected: result.diagnostics.map(d => d.code) });
          continue;
        }
        variants.push({ ...label, ...measure(result.program) });
        if (route === "normal" && speed === 1) views[direction] = { durationMs: result.program.spec.durationMs, html: renderHtml(result.program) };
      }
    }
  }
  items.push({ id: item.id, title: item.title, watch: item.watch, highlight: item.highlight ?? null, views });
  metrics.push({ id: item.id, variants });
}

const data = JSON.stringify({ corpus: corpusHash, build, width: corpus.canvas.width, items }).replaceAll("<", "\\u003c");
const page = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Stickman motion review</title>
<style>
:root{color-scheme:light dark;--cp-bg:#f7f4ef;--cp-surface:#ffffff;--cp-border:#dedede;--cp-text:#242424;--cp-text-muted:#5c5c5c;--cp-accent:#b11f4b;--cp-accent-fg:#ffffff}
@media(prefers-color-scheme:dark){:root{--cp-bg:#09090b;--cp-surface:#14141a;--cp-border:#262630;--cp-text:#f4f4f6;--cp-text-muted:#a1a1aa;--cp-accent:#c3ff00;--cp-accent-fg:#09090b}}
body{margin:0;background:var(--cp-bg);color:var(--cp-text);font:15px "Segoe UI",Aptos,Calibri,sans-serif}
main{max-width:1180px;margin:0 auto;padding:20px}
h1{font-size:22px;margin:0 0 4px}p{margin:4px 0 12px;color:var(--cp-text-muted)}
.stages{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end}
iframe{border:1px solid var(--cp-border);border-radius:12px;background:#fff;aspect-ratio:16/9}
#large{width:min(620px,100%)}#small{width:min(320px,100%)}
.row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:12px 0}
button,select,textarea{font:inherit;color:var(--cp-text);background:var(--cp-surface);border:1px solid var(--cp-border);border-radius:10px;padding:6px 12px}
button{cursor:pointer}button[aria-pressed="true"]{background:var(--cp-accent);color:var(--cp-accent-fg);border-color:var(--cp-accent)}
:focus-visible{outline:3px solid var(--cp-accent);outline-offset:2px}
input[type=range]{flex:1;min-width:160px;accent-color:var(--cp-accent)}
textarea{width:100%;box-sizing:border-box}
</style></head><body><main>
<h1 id="title"></h1><p id="watch"></p>
<div class="stages"><iframe id="large" title="Motion at normal size"></iframe><iframe id="small" title="Motion at small size"></iframe></div>
<div class="row">
<button id="play" type="button"></button>
<select id="speed" aria-label="Playback speed"><option value="1">1x</option><option value="0.5">0.5x</option><option value="0.25">0.25x</option></select>
<select id="direction" aria-label="Direction"><option value="right">Facing right</option><option value="left">Facing left</option></select>
<input id="scrub" type="range" min="0" step="1" aria-label="Position">
</div>
<p>How natural does it look? 8 or higher means good enough to show people.</p>
<div class="row" id="scores" role="group" aria-label="Score from 1 to 10"></div>
<textarea id="note" rows="2" placeholder="What looks wrong? (optional)" aria-label="Notes"></textarea>
<div class="row"><button id="back" type="button">Back</button><button id="next" type="button">Next</button></div>
<div class="row" id="list" aria-label="All motions"></div>
<textarea id="results" rows="14" readonly aria-label="Your scores"></textarea>
<div class="row"><button id="copy" type="button">Copy scores</button><span id="copied" role="status"></span></div>
</main>
<script id="data" type="application/json">${data}</script>
<script>
const data=JSON.parse(document.getElementById("data").textContent);
const $=id=>document.getElementById(id);
const key="stickman-review:"+data.corpus+":"+data.build;
let saved={};try{saved=JSON.parse(localStorage.getItem(key))||{}}catch{}
let index=0,time=0,last=0,playing=!matchMedia("(prefers-reduced-motion: reduce)").matches;
const frames=[$("large"),$("small")];
const current=()=>data.items[index];
const view=()=>current().views[$("direction").value];
function seek(frame){
  if(frame.dataset.ready!=="1")return;
  const input=frame.contentDocument.getElementById("seek");
  input.value=String(Math.round(Math.min(time,view().durationMs)));
  input.dispatchEvent(new frame.contentWindow.Event("input"));
}
function prepare(frame){
  const doc=frame.contentDocument,mode=doc.getElementById("mode"),toggle=doc.getElementById("toggle");
  mode.value="normal";mode.dispatchEvent(new frame.contentWindow.Event("change"));
  if(toggle.textContent==="Pause")toggle.click();
  const style=doc.createElement("style");
  style.textContent="nav{display:none!important}html,body,main,#stage{margin:0!important;padding:0!important;border:0!important;max-width:none!important;box-shadow:none!important;background:#fff!important}#stage svg{display:block;width:100%!important;height:auto!important;border:0!important;border-radius:0!important;box-shadow:none!important}";
  doc.documentElement.append(style);
  const mark=current().highlight;
  if(mark){
    const dot=doc.createElementNS("http://www.w3.org/2000/svg","circle");
    dot.setAttribute("cx",$("direction").value==="left"?data.width-mark.x:mark.x);
    dot.setAttribute("cy",mark.y);dot.setAttribute("r",7);dot.setAttribute("fill","#b11f4b");
    doc.querySelector("#stage svg").append(dot);
  }
  frame.dataset.ready="1";seek(frame);
}
function load(){
  time=0;
  for(const frame of frames){frame.dataset.ready="";frame.onload=()=>prepare(frame);frame.srcdoc=view().html}
  $("scrub").max=String(Math.round(view().durationMs));
  render();
}
function summary(){
  return ["Motion review (corpus "+data.corpus+", build "+data.build+")",...data.items.map(item=>{
    const entry=saved[item.id]||{};
    return item.id+": "+(entry.score?entry.score+"/10":"not scored")+(entry.note?" - "+entry.note:"");
  })].join("\\n");
}
function render(){
  const item=current(),entry=saved[item.id]||{};
  $("title").textContent=(index+1)+" of "+data.items.length+": "+item.title;
  $("watch").textContent=item.watch;
  $("note").value=entry.note||"";
  for(const button of $("scores").children)button.setAttribute("aria-pressed",String(Number(button.textContent)===entry.score));
  [...$("list").children].forEach((button,i)=>{
    const score=(saved[data.items[i].id]||{}).score;
    button.textContent=data.items[i].title+(score?" · "+score:"");
    button.setAttribute("aria-pressed",String(i===index));
  });
  $("play").textContent=playing?"Pause":"Play";
  $("results").value=summary();
}
function store(patch){
  saved[current().id]={...saved[current().id],...patch};
  try{localStorage.setItem(key,JSON.stringify(saved))}catch{}
  $("copied").textContent="";render();
}
function go(next){index=(next+data.items.length)%data.items.length;load()}
for(let score=1;score<=10;score++){
  const button=document.createElement("button");button.type="button";button.textContent=String(score);
  button.onclick=()=>store({score});$("scores").append(button);
}
data.items.forEach((item,i)=>{const button=document.createElement("button");button.type="button";button.onclick=()=>go(i);$("list").append(button)});
$("note").oninput=()=>store({note:$("note").value});
$("back").onclick=()=>go(index-1);
$("next").onclick=()=>go(index+1);
$("direction").onchange=load;
$("play").onclick=()=>{playing=!playing;render()};
$("scrub").oninput=()=>{playing=false;time=Number($("scrub").value);frames.forEach(frame=>seek(frame));render()};
$("copy").onclick=async()=>{
  try{await navigator.clipboard.writeText($("results").value);$("copied").textContent="Copied. Paste it into the chat."}
  catch{$("results").select();$("copied").textContent="Press Ctrl+C to copy the selected text."}
};
function tick(now){
  if(playing&&last)time=(time+(now-last)*Number($("speed").value))%(view().durationMs+600);
  last=now;
  frames.forEach(frame=>seek(frame));
  if(playing)$("scrub").value=String(Math.round(Math.min(time,view().durationMs)));
  requestAnimationFrame(tick);
}
load();requestAnimationFrame(tick);
</script>
</body></html>
`;

await mkdir(out, { recursive: true });
await writeFile(path.join(out, "index.html"), page);
await writeFile(path.join(out, "metrics.json"), `${JSON.stringify({ corpus: corpusHash, build, items: metrics }, null, 2)}\n`);

for (const { id, variants } of metrics) {
  const measured = variants.filter(variant => !variant.rejected);
  const worst = field => Math.max(...measured.map(variant => variant[field]));
  console.log(`${id.padEnd(20)} slide ${String(worst("footSlidePx")).padStart(6)}px  bone ${String(worst("boneLengthChangePct")).padStart(6)}%  step ${String(worst("maxJointStepPx")).padStart(6)}px  floor ${worst("floorPenetrationPx")}px  deterministic ${measured.every(v => v.deterministic)}  rejected ${variants.length - measured.length}/${variants.length}`);
}
console.log(`Review page: ${path.join(out, "index.html")}`);
