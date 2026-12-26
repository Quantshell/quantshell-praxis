// How a bee moves: paths over the comb, six stepping legs, and the acts (walk, enter, work, back out, dance, wait).
// Sources: legs step in two sets of three, left front and back with right middle, then the others (Zhao et al. 2018, PMC5930183).
// Dance: about 13 waggles a second through 14 degrees, forward at 15 mm/s, then a loop back in 2.1 s, on alternate sides (Landgraf et al. 2011, PMC3153927).
// Here the waggle is slowed to WAGGLE a second, so that it can be seen on a screen of 60 pictures a second, and a run takes longer.
import {add,sub,mul,dot,len,cross,unit,mix,clamp,lerp,smooth,spin} from './vec.js'
import {HIGH,FEET,HIPS} from './model.js'
import {WAYS,IN,DEEP,middle,cellAt,rim,wall} from './comb.js'
export const WAGGLE=8,SPEED=1.45
/// The still poses, for a bee that waits on the comb: set bee.show to one of these names, or to null.
/// face: the bee first turns head down, so that its face is upright for you.
/// rear: chest up, face to you. low: down on the comb. ears: feelers up or down. tail: abdomen up or down.
export const POSES={waiting:{face:1,rear:.30,look:.42,ears:1,tail:-.05},thinking:{look:.12,ears:.35,shut:.45,ponder:1},stuck:{low:.075,look:-.30,ears:-1,shut:.62,tail:-.05},finished:{face:1,rear:.10,look:.34,ears:.6,smile:1,tail:.07}}
const PART=['rear','look','ears','tail','low','shut','smile','ponder']
const LEGS=['FL','FR','ML','MR','BL','BR'],SET={FL:0,MR:0,BL:0,FR:1,ML:1,BR:1},Z=[0,0,1],STRIDE=.50,wrap=a=>Math.atan2(Math.sin(a),Math.cos(a)),dir=a=>[Math.cos(a),Math.sin(a),0]
const REACH={F:.42,M:.44,B:.50},TRY=[[0,0],[-.14,0],[.14,0],[-.28,0],[0,.14],[0,-.14],[-.14,.14],[-.14,-.14]]
// ---- Paths. A path answers: at length s, where is the bee, which way is forward, and which way is up from the surface?
/// Over the comb: a list of points close together. It runs on straight past both ends.
function flat(points,high){const S=[0];for(let i=1;i<points.length;i++)S.push(S[i-1]+Math.hypot(points[i][0]-points[i-1][0],points[i][1]-points[i-1][1]));const n=points.length,total=S[n-1],way=i=>{i=clamp(i,0,n-2);return unit([points[i+1][0]-points[i][0],points[i+1][1]-points[i][1],0])},first=way(0),last=way(n-2)
 return {total,at(s){if(s<=0)return {at:[points[0][0]+first[0]*s,points[0][1]+first[1]*s,high],f:first,up:Z};if(s>=total)return {at:[points[n-1][0]+last[0]*(s-total),points[n-1][1]+last[1]*(s-total),high],f:last,up:Z};let a=0,b=n-1;while(b-a>1){const m=a+b>>1;S[m]<=s?a=m:b=m}const t=(s-S[a])/(S[b]-S[a]||1),f0=way(a),f1=way(Math.min(a+1,n-2));return {at:[lerp(points[a][0],points[b][0],t),lerp(points[a][1],points[b][1],t),high],f:unit(mix(f0,f1,t)),up:Z}}}}
const curve=(p,a,q,b,pull)=>{const d=Math.hypot(q[0]-p[0],q[1]-p[1]),k=Math.min(pull,d*.42),c1=add(p,dir(a),k),c2=add(q,dir(b),-k),out=[];for(let i=0;i<=28;i++){const t=i/28,u=1-t;out.push([0,1,2].map(j=>u*u*u*p[j]+3*u*u*t*c1[j]+3*u*t*t*c2[j]+t*t*t*q[j]))}return out}
/// Over the rim and down inside: straight, a quarter turn round the edge, then down the wall and to the middle.
export const RUNUP=.62
function inside(m,way,high){const d=[way[0],way[1],0],edge=add([m[0],m[1],0],d,-IN+.0),arc=high*Math.PI/2
 return {total:RUNUP+arc+DEEP-.42*high/HIGH,at(s){if(s<RUNUP)return {at:add(add(edge,d,s-RUNUP),Z,high),f:d,up:Z};const a=(s-RUNUP)/high;if(a<Math.PI/2){const c=Math.cos(a),n=Math.sin(a);return {at:add(add(edge,Z,high*c),d,high*n),f:[d[0]*c,d[1]*c,-n],up:[d[0]*n,d[1]*n,c]}}const z=s-RUNUP-arc,k=smooth(z/.5);return {at:add(add(edge,d,lerp(high,Math.max(high,IN-.05),k)),Z,-z),f:[0,0,-1],up:d}}}}

export class Mover{
 constructor({cell=[0,0],facing=90,size=1.2,seed=1}={}){const [x,y]=middle(...cell);this.size=size;this.high=HIGH*size;this.angle=facing*Math.PI/180;this.p=[x,y,0];this.path=null;this.s=0;this.v=0;this.phase=0;this.time=seed*7.3;this.seed=seed;this.queue=[];this.act=null;this.cell=null;this.bend=[0,1,2,3,4].map(()=>[0,0]);this.look=[0,0];this.yaw=0;this.slide=0;this.wings=0;this.beat=0;this.load=0;this.mood='rest';this.show=null;this.now=Object.fromEntries(PART.map(k=>[k,0]));this.feet={};this.straight();for(const l of LEGS){const t=this.hold(l,0);this.feet[l]={at:t.at,up:t.up,from:t,to:t,t:1}}}
 /// Puts the bee somewhere at once, with no movement: on the rim of a cell, or inside it.
 place({cell,at,facing=90,inside:deep=false,comb}){this.stop();this.act?.done?.(false);this.act=null;this.goal?.done(false);this.goal=null;this.air=null;this.loose=false;this.load=0;if(comb!==undefined)this.comb=comb;this.in=null;this.cell=null;const m=at??middle(...cell);this.angle=facing*Math.PI/180;this.p=[m[0],m[1],0];if(deep){this.in=m;this.cell=cell;this.path=inside(m,WAYS[0],this.high);this.s=this.path.total;this.v=0}else this.straight();this.yaw=this.slide=this.shake=0;for(const g of this.bend)g[0]=g[1]=0;for(const l of LEGS){const t=this.hold(l,0);this.feet[l]={at:t.at,up:t.up,from:t,to:t,t:1}}for(let i=0;i<40;i++)this.step(1/30)}
 straight(){this.path=flat([this.p,add(this.p,dir(this.angle),.01)],this.high);this.s=0;this.v=0}
 /// Adds an act. The promise ends when the act does; its value is false when the act was dropped.
 do(kind,a={}){return new Promise(done=>this.queue.push({kind,...a,done}))}
 /// Go there now. It drops everything else (or, with `after`, waits for the acts), finds its own way, and stays there.
 /// {cell, comb, inside, side, at, facing, within, after}. side (0 to 5): stand beside the cell, on that side. at: any place [x, y].
 go(g){const same=this.goal&&['comb','inside','side','facing'].every(k=>this.goal[k]===g[k])&&''+this.goal.cell===''+g.cell&&''+this.goal.at===''+g.at;if(same)return this.goal.promise
  const late=this.goal&&!this.goal.there;this.goal?.done(false);const goal={...g,late};goal.promise=new Promise(done=>goal.done=done);this.goal=goal
  if(!g.after||this.act?.kind==='go'){if(!g.after)this.stop();this.drop()}return goal.promise}
 /// Leaves the act that has begun, wherever the bee is.
 drop(){const a=this.act;if(!a)return;this.act=null;this.mood='rest';this.shake=0;this.seal=0;if(!this.in&&!this.air)this.land();if(a.kind!=='go')a.done(false)}
 /// Drops what is waiting. The act that has begun ends first.
 stop(){for(const a of this.queue)a.done(false);this.queue=[]}
 busy(){return !!(this.act||this.queue.length||this.goal&&!this.goal.there)}
 origin(){return [0,0]}
 /// Counts places from another comb. The bee itself does not move.
 rebase(id){if(id===undefined||id===this.comb)return;const a=this.origin(this.comb),b=this.origin(id),d=[a[0]-b[0],a[1]-b[1],0];this.comb=id;this.p=add(this.p,d);if(this.air)this.air.at=add(this.air.at,d);for(const q of Object.values(this.feet)){const e={at:add(q.to.at,d),up:q.to.up};q.at=add(q.at,d);q.from={at:q.t>=1?e.at:add(q.from.at,d),up:q.from.up};q.to=e}if(!this.in&&!this.air)this.straight()}
 body(s=this.s){const b=this.path.at(s);if(this.yaw||this.slide){const f=spin(b.f,b.up,this.yaw),r=cross(b.up,b.f);return {at:add(b.at,r,this.slide),f,up:b.up}}return b}
 /// Where leg l would stand if the bee were `ahead` further on.
 hold(l,ahead,s=this.s){const [side,along]=FEET[l[0]],k=this.size,b=this.path.at(s+along*k+ahead),r=cross(b.up,b.f),q=add(add(b.at,b.up,-this.high),r,(l[1]==='L'?-1:1)*side*k*.96)
  if(this.in&&b.up[2]<.55&&b.at[2]<this.high*.9){const w=wall(this.in,q[0],q[1],Math.min(q[2],-.03));return {at:w.at,up:w.up}}
  // The nearest rim may be too far for the leg, so it looks at a few places and takes the one that costs least.
  const hip=add(b.at,b.f,HIPS[l[0]][2]*k),most=REACH[l[0]]*k;let best=null,cost=1e9;for(const [x,y] of TRY){const o=add(add(q,b.f,x*k),r,y*k),p=rim(o[0],o[1]),c=Math.hypot(p[0]-q[0],p[1]-q[1])+4*Math.max(0,Math.hypot(p[0]-hip[0],p[1]-hip[1])-most);if(c<cost){cost=c;best=p}}return {at:best,up:Z}}
 begin(){let a=this.act=this.queue.shift();if(!a){const g=this.goal;if(!g||g.there)return;a=this.act={kind:'go',goal:g,steps:[],done:()=>{g.there=true;g.done(true)}}
   if(this.in&&!(g.inside&&g.cell&&''+g.cell===''+this.cell&&(g.comb??this.comb)===this.comb))a.steps.push(['out']);a.steps.push(['plan']);a.t=0
   const span=(this.in?1.6:0)+(g.inside?1.8:0)+.6+(g.cell?Math.hypot(...[0,1].map(i=>middle(...g.cell)[i]-this.p[i])):1)/SPEED;a.need=span/(g.within??(g.late?1.2:3));a.hurry=clamp(a.need,1,5);return}
  a.t=0;if(a.kind==='carry'){a.hurry??=1.6;a.steps=[...(this.in?[['out']]:[]),['aim',a.from],['take'],['out'],['aim',a.to],['give'],['out']];return}
  if(a.kind==='cap'){a.goal={comb:a.comb,cell:a.cell,over:true};a.steps=[...(this.in?[['out']]:[]),['plan'],['seal']];return}
  if(this.air){this.queue.unshift(a);this.act={kind:'land',t:0,steps:[['fly',[...this.air.at.slice(0,2),0],this.angle]],done(){}};return}
  const goal=(q,face)=>{a.q=q;a.face=face;const to=Math.atan2(q[1]-this.p[1],q[0]-this.p[0]),far=Math.hypot(q[0]-this.p[0],q[1]-this.p[1]);a.steps=[];if(far>.08){if(Math.abs(wrap(to-this.angle))>.9)a.steps.push(['turn',to]);a.steps.push(['go'])}else if(face!==undefined)a.steps.push(['turn',face])}
  if(a.kind==='walk'){const m=a.to?a.to:middle(...a.cell);goal([m[0],m[1],0],a.facing===undefined?undefined:a.facing*Math.PI/180)}
  if(a.kind==='enter'){const m=middle(...a.cell);let best=null,cost=1e9;WAYS.forEach((w,i)=>{const q=[m[0]-w[0]*(IN+RUNUP),m[1]-w[1]*(IN+RUNUP),0],c=Math.hypot(q[0]-this.p[0],q[1]-this.p[1])+.35*Math.abs(wrap(i*Math.PI/3-this.angle));if(c<cost){cost=c;best=[q,i,w]}});goal(best[0],best[1]*Math.PI/3);a.m=m;a.way=best[2];a.steps.push(['square',best[1]*Math.PI/3],['in'])}
  if(a.kind==='leave'){a.steps=this.in?[['out']]:[]}
  if(a.kind==='dance'){a.runs??=4;a.length??=1.15;const f=Math.PI/2-(a.angle??0)*Math.PI/180;a.face=f;a.steps=[['turn',f]];a.home=this.p;for(let i=0;i<a.runs;i++)a.steps.push(['waggle',f],['loop',i%2?1:-1])}
 }
 /// The steps to a place, from where the bee is now.
 plan(a,g){const out=[];let q,face;const far=g.comb!==undefined&&g.comb!==this.comb;if(far)this.rebase(g.comb)
  if(this.in)return [['in']]
  if(g.inside||g.over||g.side!==undefined){const m=middle(...g.cell),off=g.over?.36*this.size:IN+RUNUP;let cost=1e9;WAYS.forEach((w,i)=>{if(g.side!==undefined&&i!==g.side)return;const o=[m[0]-w[0]*off,m[1]-w[1]*off,0],c=Math.hypot(o[0]-this.p[0],o[1]-this.p[1])+.35*Math.abs(wrap(i*Math.PI/3-this.angle));if(c<cost){cost=c;q=o;face=i*Math.PI/3;a.way=w}});a.m=m;a.cell=g.cell}
  else{const m=g.at??middle(...g.cell);q=[m[0],m[1],0];face=g.facing===undefined?undefined:g.facing*Math.PI/180}
  a.q=q;a.face=face;const d=Math.hypot(q[0]-this.p[0],q[1]-this.p[1]),to=Math.atan2(q[1]-this.p[1],q[0]-this.p[0])
  if(far||this.air||this.loose||d>9||(a.need??0)>2.6&&d>1.6)out.push(['fly',q,face??to]);else if(d>.08){if(Math.abs(wrap(to-this.angle))>.9)out.push(['turn',to]);out.push(['go'])}
  if(g.inside)out.push(['square',face],['in']);else if(face!==undefined)out.push(['turn',face]);return out}
 finish(){const a=this.act;this.act=null;a.done(true)}
 step(dt){
  this.time+=dt;if(!this.act)this.begin();
  if(!this.act&&!this.air&&!this.in&&POSES[this.show]?.face&&Math.abs(wrap(this.angle+Math.PI/2))>.5)this.act={kind:'face',t:0,steps:[['turn',-Math.PI/2+.12*Math.sin(this.seed*5)]],done(){}};
  const a=this.act;let still=true,turned=0,speed=0;this.yaw*=Math.exp(-dt*16);this.slide*=Math.exp(-dt*16);let buzz=0
  if(a){a.t+=dt;const st=a.steps&&a.steps[0],fast=a.hurry??1
   if(!st){if(a.kind==='work'||a.kind==='rest'){if(a.kind==='work')this.mood='work';if(a.t>=(a.seconds??1)){this.mood='rest';this.finish()}}else this.finish()}
   else{const [k,x]=st,next=()=>{a.steps.shift();a.go=null}
    if(k==='turn'||k==='square'){const d=wrap(x-this.angle),w=Math.sign(d)*clamp(Math.abs(d)*6,.9,3.8)*fast,m=Math.abs(w*dt)>=Math.abs(d)?d:w*dt;this.angle+=m;turned=Math.abs(m);this.straight();still=false;if(Math.abs(wrap(x-this.angle))<.015){this.angle=x;if(k==='square')this.p=a.q;this.straight();next()}}
    else if(k==='go'){if(!a.go){const to=Math.atan2(a.q[1]-this.p[1],a.q[0]-this.p[0]);this.path=flat(curve(this.p,this.angle,a.q,a.face??to,.8),this.high);this.s=0;a.go=1}
     const left=this.path.total-this.s;speed=Math.min(SPEED,.25+left*4)*fast;this.s+=speed*dt;still=false;if(this.s>=this.path.total-.004){this.s=this.path.total;this.land();next()}}
    else if(k==='in'){if(!a.go){if(!this.in){this.in=a.m;this.cell=a.cell;this.path=inside(a.m,a.way,this.high);this.s=0}a.go=1}const left=this.path.total-this.s;speed=Math.min(.92,.12+left*3)*fast;this.s+=speed*dt;still=false;if(left<.01)next()}
    else if(k==='out'){speed=-Math.min(.85,.12+this.s*4,.35+(this.path.total-this.s)*5)*fast;this.s+=speed*dt;still=false;if(this.s<=.01){this.s=0;this.in=null;this.cell=null;this.land();next()}}
    else if(k==='waggle'){if(!a.go){this.path=flat([this.p,add(this.p,dir(x),a.length)],this.high);this.s=0;a.go=1;a.w=0}const left=this.path.total-this.s;speed=.80;this.s+=speed*dt;still=false;a.w+=dt;const e=smooth(a.w/.12)*smooth(left/.10),w=Math.sin(a.w*WAGGLE*Math.PI*2);this.yaw=w*.17*e;this.slide=-w*.055*e*this.size;this.shake=w*e;buzz=e;if(left<=.004){this.land();this.shake=0;next()}}
    else if(k==='loop'){if(!a.go){const f=a.face,r=[Math.sin(f)*x*-1,-Math.cos(f)*x*-1,0],u=dir(f),o=this.p,L=a.length,at=(n,m)=>add(add(a.home,u,n*L),r,m*L),pts=[[1,0],[1.28,.14],[1.36,.48],[1.08,.80],[.5,.90],[-.08,.80],[-.36,.48],[-.28,.14],[0,0]].map(p=>at(...p));void o;const out=[];for(let i=0;i<pts.length-1;i++){const g=j=>pts[j<0?0:j>=pts.length?pts.length-1:j],[p0,p1,p2,p3]=[i?g(i-1):add(pts[0],u,-.3*L),g(i),g(i+1),i<pts.length-2?g(i+2):add(pts.at(-1),u,.3*L)];for(let q=i?1:0;q<=8;q++){const t=q/8;out.push([0,1,2].map(c=>.5*(2*p1[c]+(p2[c]-p0[c])*t+(2*p0[c]-5*p1[c]+4*p2[c]-p3[c])*t*t+(3*p1[c]-p0[c]-3*p2[c]+p3[c])*t*t*t)))}}this.path=flat(out,this.high);this.s=0;a.go=1}
     speed=1.75;this.s+=speed*dt;still=false;if(this.s>=this.path.total-.004){this.s=this.path.total;this.land();this.angle=a.face;this.p=a.home;next()}}
    else if(k==='plan'){next();a.steps.unshift(...this.plan(a,a.goal))}
    else if(k==='aim'){next();a.steps.unshift(...this.plan(a,{...x,inside:true}))}
    else if(k==='seal'){still=false;if(!a.go){a.go=1;a.w=0;a.start=a.from??0}a.w+=dt*fast;const t=clamp(a.w/(a.seconds??2.4));this.seal=1;this.wipe=a.w*2.6;const v=lerp(a.start,1,smooth(t));this.oncap?.(a.goal.cell,this.comb,v);a.oncap?.(v);if(t>=1){this.seal=0;next()}}
    else if(k==='take'||k==='give'){still=false;const on=k==='take';this.load=clamp(this.load+(on?1:-1)*dt*3.5*fast);if(!a.told){a.told=1;(on?a.ontake:a.ongive)?.()}if(this.load===(on?1:0)){a.told=0;next()}}
    else if(k==='fly'){still=false;if(!a.go){const b=this.air??this.body(),q=add(x,Z,this.high),d=Math.hypot(...sub(q,b.at));a.f0={at:b.at,f:b.f,up:b.up,d,long:(.75+d*.16)/Math.min(fast,2.4),out:.9+Math.min(1.5,d*.16)};a.go=1;a.w=0;this.air={...b};for(const q of Object.values(this.feet))q.to={at:q.at,up:q.up};
       this.p=x;this.angle=st[2];this.straight();a.down=Object.fromEntries(LEGS.map(l=>[l,this.hold(l,0)]))}
     a.w+=dt;const o=a.f0,t=clamp(a.w/o.long),e=smooth(t),q=add(x,Z,this.high),place=e=>add(mix(o.at,q,e),Z,Math.sin(Math.PI*Math.min(1,e))**.8*o.out),at=place(e),v=sub(place(Math.min(1,e+.02)),place(Math.max(0,e-.02))),way=unit(add([v[0],v[1],0],o.f,1e-4)),goal=dir(st[2]);
     const open=smooth(t/.14)*smooth((1-t)/.12),f=t<.3?mix(o.f,o.d>.6?way:goal,smooth(t/.3)):mix(o.d>.6?way:goal,goal,smooth((t-.62)/.3)),up=unit(add(t<.3?mix(o.up,Z,smooth(t/.3)):Z,[0,1,0],.28*open)),g=unit(add(unit(f),up,-dot(unit(f),up)));
     this.air={at:add(at,up,Math.sin(this.time*7)*.02*open),f:g,up};this.flap=open
     if(t>=1){this.air=null;this.flap=0;this.loose=false;for(const l of LEGS){const h=a.down[l];this.feet[l]={at:h.at,up:h.up,from:h,to:h,t:1}}next()}
     else{const r=cross(up,g);for(const l of LEGS){const [side,along]=FEET[l[0]],s=l[1]==='L'?-1:1,hang=add(add(add(this.air.at,up,-.27*this.size),r,s*side*.62*this.size),g,(along*.55-.10)*this.size),k1=smooth(t/.16),k2=smooth((t-.80)/.18),z=this.feet[l];z.at=mix(mix(z.to.at,hang,k1),a.down[l].at,k2);z.up=unit(mix(up,a.down[l].up,k2));z.t=1}}}
    if(!a.steps.length)this.finish()}
  }
  // At work in the cell the bee moves in and out a little.
  if(this.goal?.there&&!this.act)this.mood=this.doing==='work'&&this.in?'work':'rest';if(this.mood==='work')still=false;const busy=this.mood==='work';this.nudge=lerp(this.nudge??0,busy?1:0,1-Math.exp(-dt*5));const work=this.nudge*(Math.sin(this.time*5.1)*.022+Math.sin(this.time*2.3+1)*.018)
  // ---- Legs
  if(!this.air){
  const moved=Math.abs(speed)*dt+turned*.30*this.size;const some=LEGS.some(l=>this.feet[l].t<1);let go=moved/(STRIDE*this.size);if(some)go=Math.max(go,dt*2.2);this.phase+=go;const half=Math.floor(this.phase*2);
  if(half!==this.half){this.half=half;const now=half%2,want=moved>0;for(const l of LEGS)if(SET[l]===now){const q=this.feet[l],ahead=Math.sign(speed)*STRIDE*this.size*.70*(Math.abs(speed)>.2?1:Math.abs(speed)*3);const t=this.hold(l,want?ahead:0);if(want||len(sub(t.at,q.at))>.05){q.from={at:q.at,up:q.up};q.to=t;q.t=0}}}
  const f=(this.phase*2)%1;for(const l of LEGS){const q=this.feet[l];if(q.t>=1)continue;if(SET[l]===half%2){const t=clamp(f/.86);q.t=t>=.999?1:t}else q.t=1;const e=smooth(q.t),n=unit(add(add(q.from.up,q.to.up),[0,0,1e-6]));q.at=add(mix(q.from.at,q.to.at,e),n,Math.sin(Math.PI*e)*.085*this.size);q.up=q.t<1?unit(mix(q.from.up,q.to.up,e)):q.to.up}
  }const mid=!this.air&&LEGS.some(l=>this.feet[l].t<1);
  // ---- The abdomen follows the way that the thorax came. Each plate turns a part of it, a moment later.
  const b=this.air??this.path.at(this.s),r=cross(b.up,b.f),k=this.size,ease=1-Math.exp(-dt*13);let before=[0,0];for(let i=0;i<5;i++){const c=this.air?{f:b.f}:this.path.at(this.s-(.26+i*.125)*k),x=dot(c.f,r),y=dot(c.f,b.up),z=dot(c.f,b.f),t=[Math.atan2(x,Math.hypot(z,y)+1e-6)*.62,-Math.atan2(y,Math.max(z,-.2)+1e-6)*.92],own=[t[0]-before[0],clamp(t[1]-before[1]-(this.air?.10:0),-.62,.62)];before=t;const g=this.bend[i];if(this.shake)own[0]+=-this.shake*.05*(i+1)/3;g[0]+=(own[0]-g[0])*(this.shake?.6:ease);g[1]+=(own[1]-g[1])*ease}
  // The head looks where the path goes.
  const c=this.air??this.path.at(this.s+.30*k),lx=Math.atan2(dot(c.f,r),dot(c.f,b.f))*.8,ly=clamp(dot(c.f,b.up),-1,.4)*.7-(this.in?.25*this.nudge:0);this.look[0]+=(lx-this.look[0])*ease;this.look[1]+=(ly-this.look[1])*ease
  this.tuck=lerp(this.tuck??0,this.in&&!this.air&&b.up[2]<.8?1:0,1-Math.exp(-dt*8));const flap=this.air?this.flap??0:0;this.wings+=(Math.max(buzz*.16,flap)-this.wings)*(1-Math.exp(-dt*22));this.beat=buzz*Math.sin(this.time*150)*.10+flap*Math.sin(this.time*170)*.55
  this.still=still&&!mid
  // Still poses come in softly, and go when the bee moves.
  const show=!this.act&&!this.air&&!this.in&&POSES[this.show]||{},P=this.now,soft=1-Math.exp(-dt*(this.act?14:5));let going=false;for(const g of PART){const d=(show[g]??0)-P[g];P[g]+=d*soft;if(Math.abs(d)>.01)going=true}if(going)this.still=false;this.smile=P.smile;this.shut=P.shut
  // At the lid of a cell the head goes down and from side to side.
  this.down=lerp(this.down??0,this.seal?1:0,1-Math.exp(-dt*8));const wipe=this.down*Math.sin(this.wipe??0);
  let B=this.air??this.body();{const r=cross(B.up,B.f),tip=P.rear-.16*this.down;B={at:add(add(B.at,B.up,-P.low*this.size),B.f,wipe*.02),f:spin(B.f,r,-tip),up:spin(B.up,r,-tip)}}
  const q=this.time,n=this.seed;this.pose={at:add(B.at,B.f,work),f:B.f,up:B.up,k,feet:this.feet,bend:this.bend.map(([x,y],i)=>[x+wipe*.03,y+P.tail+(P.rear*(i===0?.8:0))]),look:[this.look[0]+wipe*.35,this.look[1]+P.look-this.down*.55-P.rear*.0],ears:P.ears-this.down*.6,roll:P.ponder*Math.sin(this.time*1.1)*.24,wings:this.wings,beat:this.beat,load:this.load,tuck:this.tuck??0,breath:Math.max(0,Math.sin(q*3.1+n))**2,feel:[Math.sin(q*3.7+n)*.7+Math.sin(q*6.1)*.3,Math.sin(q*2.9+n*2)*.8,Math.sin(q*3.3+n+2)*.7+Math.sin(q*5.7+1)*.3,Math.sin(q*3.1+n*3)*.8]}
 }
 /// The end of a path becomes the start of the next one.
 land(){const b=this.path.at(this.s);this.p=[b.at[0],b.at[1],0];this.angle=Math.atan2(b.f[1],b.f[0]);this.straight()}
}
