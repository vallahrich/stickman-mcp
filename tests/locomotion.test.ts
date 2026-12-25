import { describe, expect, it } from "vitest";
import { compileAnimation, sampleAnimation, validateAnimation } from "../src/compiler.js";
import { evaluateAnimationQuality } from "../src/critic.js";
import type { AnimationSpec, CompiledAnimation, SampledFrame, Segment } from "../src/contract.js";
const base: AnimationSpec={version:"stickman.animation/v1",canvas:{width:640,height:360,fps:30},durationMs:3200,actor:{x:320,groundY:290},actions:[]};
function compile(spec:AnimationSpec):CompiledAnimation{const r=compileAnimation(spec);expect(r.diagnostics).toEqual([]);return r.program!;} const seg=(f:SampledFrame,id:string):Segment=>f.segments.find(s=>s.id===id)!; const len=(s:Segment)=>Math.hypot(s.x2-s.x1,s.y2-s.y1);
function expectRig(f:SampledFrame){for(const l of f.segments)expect(Math.max(l.y1,l.y2)).toBeLessThanOrEqual(f.groundY+1e-6); const sc=len(seg(f,"torso"))/45; for(const id of ["left-thigh","left-shin","right-thigh","right-shin"])expect(len(seg(f,id))).toBeCloseTo(36*sc,2);}
function travel(action:"walk"|"run",dir:number,distance=200,duration=2600){return compile({...base,durationMs:duration+400,targets:{mark:{x:320+dir*distance,y:290}},actions:[{action,startMs:0,durationMs:duration,target:"mark"}]});}
function scene(actor:object,actions:object[],extra:object={}):CompiledAnimation{const r=compileAnimation({version:"stickman.animation/v2",canvas:{width:800,height:450,fps:30},actors:[{id:"a",...actor,actions}],...extra});expect(r.diagnostics).toEqual([]);return r.program!;}
// Furthest a foot drifts from where it touched down, over each unbroken spell on the floor.
function plantedSlide(p:CompiledAnimation):number{const anchors:Record<string,number>={};let max=0; for(let t=0;t<=p.spec.durationMs;t+=1000/60){const s=sampleAnimation(p,t);const f=s.actors?.[0]??s; for(const side of ["left","right"]){const l=f.segments.find(x=>x.id===`${side}-shin`)!; if(f.groundY-l.y2>0.02){delete anchors[side];continue;} anchors[side]??=l.x2; max=Math.max(max,Math.abs(l.x2-anchors[side]!));}} return max;}
describe("v2 locomotion contacts",()=>{
 it.each([["walk",1,"left","right"],["run",1,"left","right"],["walk",0.6,"right","left"],["run",0.6,"right","left"]] as const)("%s at scale %f keeps planted feet still",(action,scale,x,to)=>{const p=scene({x,scale},[{action,to}]); expect(plantedSlide(p)).toBeLessThan(0.25); const end=sampleAnimation(p,p.spec.durationMs); expect(end.x).toBeCloseTo(to==="right"?656:144,0);});
 it("carries the feet from walk into run, stop and the idle tail",()=>{const p=scene({x:"left"},[{action:"walk",to:"center-left"},{action:"run",to:"center-right"},{action:"stop"}],{durationMs:9000}); expect(plantedSlide(p)).toBeLessThan(0.25);});
 it("turns around between walks without sliding",()=>{const p=scene({x:"center-left"},[{action:"walk",to:"center-right"},{action:"walk",to:"left"}]); expect(plantedSlide(p)).toBeLessThan(0.25); expect(sampleAnimation(p,p.spec.durationMs).x).toBeCloseTo(144,0);});
 it.each([80,200,420])("never drops into a crouch on a %i px walk",(distance)=>{const p=scene({x:50},[{action:"walk",to:{x:50+distance}}]); for(let t=0;t<=p.spec.durationMs;t+=1000/60){const f=sampleAnimation(p,t).actors![0]!; expect(f.groundY-f.segments.find(s=>s.id==="torso")!.y1).toBeGreaterThan(58);}});
 it("still plays a custom motion that replaces walk",()=>{const pose={anchor:"both",lean:2,neck:-1,bob:0,rLeg:{hip:5,knee:13},lLeg:{hip:-8,knee:14},rArm:{shoulder:165,elbow:5},lArm:{shoulder:165,elbow:5}}; const walk={id:"walk",label:"Hands-up walk",status:"draft",kind:"loop",travel:"travel",view:"side",frames:30,fps:30,loop:true,poseKeys:[{frame:0,pose},{frame:29,pose}]}; const p=scene({x:"left"},[{action:"walk",to:"right"}],{customMotions:{walk}}); const s=sampleAnimation(p,p.spec.durationMs/2); const arm=s.segments.find(x=>x.id==="right-forearm")!; expect(arm.y2).toBeLessThan(s.head.y);});
});
describe("v2 gestures",()=>{
 const at=(p:CompiledAnimation,t:number)=>sampleAnimation(p,t).actors![0]!;
 const arm=(p:CompiledAnimation,t:number)=>{const f=at(p,t); const chest=seg(f as unknown as SampledFrame,"torso"); const hand=seg(f as unknown as SampledFrame,"right-forearm"); return {x:hand.x2-chest.x2,y:hand.y2-chest.y2,chest};};
 it.each(["wave","point","present"])("%s keeps full-length limbs and planted feet",(action)=>{const p=scene({x:"center",facing:"left"},[{action}]); expect(plantedSlide(p)).toBeLessThan(0.25); for(let t=0;t<=p.spec.durationMs;t+=1000/30){const f=at(p,t); for(const s of f.segments)expect(len(s)/f.scale!).toBeCloseTo(s.id==="torso"?45:s.id.includes("arm")?28:36,1);}});
 it("does not make the feet trade places after turning, and the critic agrees",()=>{const p=scene({x:"center"},[{action:"wave"},{action:"point",to:{x:150,y:190}},{action:"present"}]);
  // Side-on legs look the same, so follow planted feet by position, not by label.
  let feet:{x:number;from:number}[]=[];let drift=0; for(let t=0;t<=p.spec.durationMs;t+=1000/60){const f=at(p,t); feet=f.segments.filter(s=>s.id.endsWith("-shin")&&f.groundY-s.y2<=0.02).map(s=>{const from=feet.find(o=>Math.abs(o.x-s.x2)<4)?.from??s.x2; drift=Math.max(drift,Math.abs(s.x2-from)); return {x:s.x2,from};});}
  expect(drift).toBeLessThan(0.25); const codes=evaluateAnimationQuality(p).issues.map(i=>i.code); expect(codes).not.toContain("foot_slip_detected"); expect(codes).not.toContain("inter_clip_seam_jump");});
 it("raises the arm from rest, aims at the target and lowers it when the scene carries on",()=>{const target={x:600,y:190}; const p=scene({x:"center-left"},[{action:"point",to:target,durationMs:2000}],{durationMs:3000}); expect(arm(p,0).y).toBeGreaterThan(20); const held=arm(p,1000); const aim=Math.atan2(target.y-held.chest.y2,target.x-held.chest.x2); expect(Math.abs(Math.atan2(held.y,held.x)-aim)).toBeLessThan(0.3); expect(arm(p,1999).y).toBeGreaterThan(20); expect(arm(p,2600).y).toBeGreaterThan(20);});
 it("holds a point that ends the scene",()=>{const p=scene({x:"center-left"},[{action:"point",to:{x:600,y:190}}]); expect(arm(p,p.spec.durationMs).y).toBeLessThan(5);});
 it.each([[{action:"wave"},"armUp"],[{action:"point",to:{x:650,y:150}},"hold"]] as const)("$action reports $marker once the arm is up",(act,marker)=>{const p=scene({x:"center"},[act]); const event=p.events!.find(e=>e.marker===marker)!; expect(arm(p,event.timeMs).y).toBeLessThan(5); expect(arm(p,0).y).toBeGreaterThan(20);});
});
describe("world-space locomotion contacts",()=>{
 it.each(["walk","run"] as const)("%s ends at target both directions",(action)=>{for(const d of [1,-1]){const p=travel(action,d); expect(sampleAnimation(p,p.spec.durationMs).x).toBeCloseTo(320+d*200,0);}});
 it.each((["walk","run"] as const).flatMap(a=>[1,-1].flatMap(d=>[0,300,800,1400,2200].map(t=>[a,d,t] as const))))("%s dir %i has fixed rig/no floor at %i",(a,d,t)=>expectRig(sampleAnimation(travel(a,d),t)));
 it.each(["walk","run"] as const)("%s keeps planted feet still",(a)=>{expect(plantedSlide(travel(a,1))).toBeLessThan(0.25);});
 it("zero-distance travel remains near the authored root",()=>{const p=compile({...base,targets:{mark:{x:320,y:290}},actions:[{action:"walk",startMs:0,durationMs:1000,target:"mark"}]}); expect(sampleAnimation(p,500).x).toBeCloseTo(320,0);});
});
describe("jump and action boundaries",()=>{
 it.each([0.5,1])("jump is airborne inside action and lands on floor scale %f",(scale)=>{const spec={...base,actor:{x:320,groundY:290*scale},canvas:{width:640,height:360,fps:30},actions:[{action:"jump" as const,startMs:100,durationMs:1400}]}; const p=compile(spec); expect(sampleAnimation(p,700).segments.some(s=>s.id.includes("shin")&&s.y2<spec.actor.groundY-5)).toBe(true); expectRig(sampleAnimation(p,100)); expectRig(sampleAnimation(p,1500));});
 it.each(["wave","point","jump","walk","run"] as const)("%s boundary delta is bounded",(action)=>{const spec:any={...base,durationMs:2600,targets:{mark:{x:470,y:action==="point"?120:290}},actions:[{action,startMs:200,durationMs:1800,...(["walk","run","point"].includes(action)?{target:"mark"}:{})}]}; const p=compile(spec); for(const t of [199,200,1999,2000]) expectRig(sampleAnimation(p,t));});
 it.each(["walk","run"] as const)("%s to jump honors target before launch",(a)=>{const p=compile({...base,durationMs:3400,targets:{mark:{x:470,y:290}},actions:[{action:a,startMs:0,durationMs:1600,target:"mark"},{action:"jump",startMs:1600,durationMs:1000}]}); expect(sampleAnimation(p,1600).x).toBeCloseTo(470,0);});
});
describe("clean presentation locomotion profiles",()=>{
 it.each((["walk","run"] as const).flatMap(a=>[1,-1].flatMap(d=>[100,200,240].map(dist=>[a,d,dist] as const))))("%s dir %i distance %i exact endpoint",(a,d,dist)=>{const p=travel(a,d,dist); expect(sampleAnimation(p,p.spec.durationMs).x).toBeCloseTo(320+d*dist,0);});
 it.each(["walk","run"] as const)("%s has visible reciprocal arm motion",(a)=>{const p=travel(a,1); const a1=seg(sampleAnimation(p,500),"right-forearm"), a2=seg(sampleAnimation(p,1200),"right-forearm"); expect(Math.hypot(a1.x2-a2.x2,a1.y2-a2.y2)).toBeGreaterThan(10);});
 it.each(["walk","run"] as const)("%s remains deterministic under shuffled seeking",(a)=>{const p=travel(a,1); for(const t of [1700,100,900,2400,900]) expect(sampleAnimation(p,t)).toEqual(sampleAnimation(p,t));});
});
describe("bounded motion validation",()=>{
 it("rejects infeasible cadence",()=>expect(validateAnimation({...base,durationMs:500,targets:{mark:{x:620,y:290}},actions:[{action:"run",startMs:0,durationMs:500,target:"mark"}]}).valid).toBe(false));
 it("accepts a long route with adequate duration",()=>expect(compileAnimation({...base,durationMs:7000,targets:{mark:{x:600,y:290}},actions:[{action:"walk",startMs:0,durationMs:6500,target:"mark"}]}).valid).toBe(true));
});
