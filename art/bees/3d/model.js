// The bee: its shapes, and pose(), which puts every part in its place for one moment.
// The bee's own axes: x to its right, y up from its back, z forward. 1 is about four fifths of the length of a worker.
import {add,sub,mul,dot,len,cross,unit,mix,clamp,lerp,spin} from './vec.js'
const T=Math.PI*2
const grid=(nu,nv,at)=>{const p=[],f=[];for(let j=0;j<=nv;j++)for(let i=0;i<=nu;i++)p.push(at(i/nu,j/nv,j));for(let j=0;j<nv;j++)for(let i=0;i<nu;i++){const a=j*(nu+1)+i,b=a+1,c=a+nu+1,d=c+1;f.push(a,c,b,b,c,d)}
 const n=p.map(()=>[0,0,0]);for(let k=0;k<f.length;k+=3){const [a,b,c]=[f[k],f[k+1],f[k+2]],g=cross(sub(p[b],p[a]),sub(p[c],p[a]));for(const q of [a,b,c])n[q]=add(n[q],g)}
 for(let j=0;j<=nv;j++){const a=j*(nu+1),b=a+nu;if(len(sub(p[a],p[b]))<1e-5)n[a]=n[b]=add(n[a],n[b])}
 for(const j of [0,nv]){const r=j*(nu+1);if(len(sub(p[r],p[r+1]))<1e-5){let s=[0,0,0];for(let i=0;i<=nu;i++)s=add(s,n[r+i]);for(let i=0;i<=nu;i++)n[r+i]=s}}
 return {p,n:n.map(unit),f}}
// Round about the y axis, from a list of [radius, height].
const lathe=(nu,line)=>grid(nu,line.length-1,(u,_,j)=>{const a=-u*T,[r,y]=line[line.length-1-j];return [r*Math.cos(a),y,r*Math.sin(a)]})
const ball=(nu,nv)=>grid(nu,nv,(u,v)=>{const a=-u*T,b=v*Math.PI;return [Math.sin(b)*Math.cos(a),Math.cos(b),Math.sin(b)*Math.sin(a)]})
// A limb from y=0 to y=1 with round ends, thicker at `a` than at `b`.
const limb=(a,b,e=.16)=>lathe(8,[[0,0],[a*.72,e*.18],[a,e*.8],[lerp(a,b,.5)*1.04,.5],[b,1-e*.7],[b*.7,1-e*.14],[0,1]])
// One plate of the abdomen: a dark ribbed neck at the front (y=1) and a shell that swells and ends in a rolled lip (y=0).
const plate=(front,rear)=>lathe(22,[[rear*.72,-.01],[rear*.96,-.02],[rear*1.0,.05],[lerp(rear,front,.4)*1.03,.28],[front*1.0,.52],[front*.95,.55],[front*.925,.57],[front*.925,.75],[front*.80,1.0]])
const wing=(()=>{const N=3;return grid(26,N,(u,v,j)=>{const [r,z]=[[0,1],[1,.6],[1,-.6],[0,-1]][j],a=-u*T,y=(1-Math.cos(a))/2,x=Math.sin(a);return [(x*(.32+.68*y**.75)+.16*y*y)*r+.0*(1-r),lerp(.5,y,r),z]})})()
const FUR=[1,0,0,0,0,0,0,0],TRIM=[0,1,0,0,0,0,0,0],GLOW=[0,0,0,0,1,0,0,0],DARK=[0,0,0,0,0,45,43,46],GOLD=[0,0,0,0,0,246,193,99],STEEL=[0,0,0,0,0,96,92,96]
// The abdomen: the radius where each plate starts and ends, and each plate's length.
const WORKER={r:[.150,.205,.222,.205,.158,.088],l:[.12,.145,.15,.14,.125]},QUEEN={r:[.145,.190,.205,.196,.165,.092],l:[.17,.215,.225,.215,.20]}
export const FINISH={head:1,ball:0,shell:11,smooth:5,light:14,wing:13,limb:22,plate:16}
const list=[],add_=(name,shape,finish,tint)=>list.push({name,shape,finish,tint})
add_('head',ball(32,20),1,FUR);add_('thorax',ball(24,16),11,FUR)
const rib=lathe(18,[[.9,-1],[1,-.8],[1,-.45],[.86,-.3],[.86,-.12],[1,.0],[1,.35],[.86,.5],[.86,.65],[1,.8],[.9,1]])
add_('neck',rib,5,DARK);add_('waist',rib,5,DARK)
WORKER.l.forEach((l,i)=>add_('plate'+i,plate(WORKER.r[i],WORKER.r[i+1]),16+i,FUR))
const small=ball(8,6),knob=lathe(10,[[0,1],[.8,1],[1,.6],[1,-.6],[.8,-1],[0,-1]]),peg=lathe(8,[[0,0],[1,0],[1,.8],[.8,.95],[0,1]])
add_('tail',ball(12,8),0,DARK);add_('plug',lathe(14,[[0,1.02],[.62,1],[.80,.9],[.84,.6],[1,.55],[1,.2],[.9,.1],[0,.05]]),22,FUR)
for(const s of ['L','R'])add_('pin'+s,peg,5,GOLD)
const LEG=['F','M','B'],fem=limb(.046,.034),tib=limb(.036,.027),basket=limb(.040,.064,.22),tars=limb(.021,.014),claw=lathe(5,[[0,0],[1,.1],[0,1]])
for(const l of LEG)for(const s of ['L','R']){const k=l+s;add_('hip'+k,small,0,DARK);add_('fem'+k,fem,s==='L'?22:23,FUR);add_('knee'+k,knob,5,DARK);add_('kneecap'+k,knob,5,STEEL);add_('tib'+k,l==='B'?basket:tib,s==='L'?22:23,FUR);add_('ankle'+k,small,0,DARK);add_('tars'+k,tars,5,DARK);add_('clawa'+k,claw,5,DARK);add_('clawb'+k,claw,5,DARK)}
for(const s of ['L','R']){add_('scape'+s,limb(.020,.016),5,DARK);add_('elbow'+s,small,0,STEEL);add_('flag'+s,limb(.014,.017),5,DARK);add_('tip'+s,small,14,GLOW);add_('load'+s,ball(10,8),14,GLOW)}
for(const s of ['L','R'])for(const w of ['wing','under'])add_(w+s,wing,13,GLOW)
add_('crown',lathe(26,[[.94,1],[1,.8],[1,-.8],[.94,-1]]),5,GOLD);for(const s of ['L','M','R'])add_('crownpin'+s,lathe(8,[[0,0],[1,0],[1,.86],[.7,.97],[0,1]]),5,GOLD)
export const PARTS=list,ID=Object.fromEntries(list.map((p,i)=>[p.name,i])),COUNT=list.length
export function mesh(){const P=[],solid=[],clear=[];list.forEach((q,i)=>{const b=P.length/7;q.shape.p.forEach((p,k)=>P.push(...p,...q.shape.n[k],i));(q.finish===13?clear:solid).push(...q.shape.f.map(f=>f+b))});return {verts:new Float32Array(P),solid:new Uint16Array(solid),clear:new Uint16Array(clear)}}

// ---- Where the legs start, and where a standing bee puts its feet: [side, along]. The thorax is .235 above the comb.
export const HIGH=.235,HIPS={F:[.085,-.085,.095],M:[.105,-.085,.0],B:[.09,-.080,-.095]},FEET={F:[.27,.30],M:[.39,.03],B:[.33,-.34]},BONE={F:[.25,.25,.11],M:[.27,.28,.12],B:[.31,.33,.13]}
/// Fills `out` (12 numbers a part: place, then three sides) for one bee.
/// at, f, up: the thorax's place and directions in the world. k: the bee's size. feet: {FL:{at,up}...}, places in the world.
/// bend: for each plate, [turn, lift] from the one before it. wings: 0 folded to 1 open, with `beat`. look: [turn, lift] of the head.
export function pose(out,{at,f,up,k=1,queen=false,feet,bend,wings=0,beat=0,look=[0,0],feel=[0,0,0,0],breath=0,load=0,tuck=0,ears=0,roll=0}){
 const r=cross(up,f).map(v=>v),L=[r,up,f],W=(p)=>[0,1,2].map(i=>at[i]+k*(r[i]*p[0]+up[i]*p[1]+f[i]*p[2])),D=v=>[0,1,2].map(i=>r[i]*v[0]+up[i]*v[1]+f[i]*v[2])
 const set=(name,o,x,y,z)=>{const q=ID[name]*12;for(let i=0;i<3;i++){out[q+i]=o[i];out[q+3+i]=x[i]*k;out[q+6+i]=y[i]*k;out[q+9+i]=z[i]*k}},hide=name=>set(name,at,[1e-5,0,0],[0,1e-5,0],[0,0,1e-5])
 // o, y in the bee's axes; `side` says which way x lies.
 const rod=(name,o,y,wide,long,deep=wide,side=[1,0,0])=>{y=unit(y);let x=unit(add(side,y,-dot(side,y)));const z=cross(x,y);set(name,W(o),D(mul(x,wide)),D(mul(y,long)),D(mul(z,deep)))}
 set('thorax',W([0,0,0]),D([.168,0,0]),D([0,.158,0]),D([0,0,.188]))
 // The head looks up a little from the comb, so that its face can be seen.
 const hx0=spin([1,0,0],[0,1,0],look[0]),h0=spin([0,0,1],[0,1,0],look[0]),tip=-.92-look[1],hz=spin(h0,hx0,tip),hx=roll?spin(hx0,hz,roll):hx0,hy=cross(hz,hx),H=add([0,.055,.190],hz,.115),hs=.61,onHead=(x,y,z)=>add(add(add(H,hx,x*hs),hy,y*hs),hz,z*hs)
 set('head',W(H),D(mul(hx,.321*hs)),D(mul(hy,.253*hs)),D(mul(hz,.285*hs)))
 rod('neck',mix([0,.02,.13],H,.42),sub(H,[0,.03,.08]),.100,.06)
 // The waist and the plates, each hung from the one before it.
 const B=queen?QUEEN:WORKER;let o=[0,.0,-.155],y=[0,-.02,1],x=[1,0,0];
 rod('waist',[0,0,-.175],[0,0,1],.092,.05)
 o=[0,0,-.185];const swell=1+breath*.018
 B.l.forEach((l,i)=>{const [turn,lift]=bend[i];y=spin(y,[0,1,0],turn);y=unit(spin(y,x,lift));x=unit(add([1,0,0],y,-y[0]));const z=cross(x,y),stretch=1+breath*.035;o=add(o,y,-l*stretch*.86);const wide=swell*(B.r[i]+B.r[i+1])/(WORKER.r[i]+WORKER.r[i+1]);set('plate'+i,W(o),D(mul(x,wide)),D(mul(y,l*stretch*1.22)),D(mul(z,wide*.94)))})
 const e=B.r[5],back=mul(y,-1);rod('tail',add(o,back,.004),y,e*.86,e*.70,e*.8,x);rod('plug',add(o,back,.035),back,.050,.085,.050,x)
 for(const s of [-1,1])rod('pin'+(s<0?'L':'R'),add(add(o,back,.112),x,s*.020),back,.0085,.058,.0085,x)
 // The legs: from the hip, up to the knee, down to the ankle, and the foot on the comb.
 for(const l of LEG)for(const s of [-1,1]){
  const n=l+(s<0?'L':'R'),ft=feet[n],inv=p=>{const d=sub(p,at);return [dot(d,r)/k,dot(d,up)/k,dot(d,f)/k]},F=inv(ft.at),U=unit([dot(ft.up,r),dot(ft.up,up),dot(ft.up,f)]),[hx_,hy_,hz_]=HIPS[l],S=[s*hx_,hy_,hz_],[a,b,c]=BONE[l]
  const inward=unit(add(sub(S,F),U,-dot(sub(S,F),U)));let A=add(add(F,U,.055),inward,c*.72),d=sub(A,S),m=len(d);const most=(a+b)*.995;if(m>most){A=add(S,d,most/m);d=sub(A,S);m=most}
  const h=clamp((a*a-b*b+m*m)/(2*m),-a,a),u=unit(d),pole=[s*.55,1,l==='F'?.25:l==='B'?-.45:0],w=unit(add(pole,u,-dot(pole,u))),K=add(add(S,u,h),w,Math.sqrt(Math.max(0,a*a-h*h))),side=unit(cross(sub(K,S),sub(A,K)))
  rod('hip'+n,S,[0,1,0],.047,.047);rod('fem'+n,S,sub(K,S),1,a);rod('tib'+n,K,sub(A,K),1,len(sub(A,K)),1,side)
  {const q=ID['fem'+n]*12;void q}
  const ks=side;rod('knee'+n,K,ks,.036,.026);rod('kneecap'+n,K,ks,.018,.032)
  rod('ankle'+n,A,[0,1,0],.025,.025);rod('tars'+n,A,sub(F,A),1,len(sub(F,A)))
  const out_=mul(inward,-1),across=cross(U,out_);for(const [q,g] of [['clawa',1],['clawb',-1]])rod(q+n,F,add(add(mul(out_,.7),across,g*.6),U,-.45),.010,.042)
  if(l==='B'){const g=load;if(g>.02){const m_=add(mix(K,A,.62),[s*.085,.05,0]);rod('load'+(s<0?'L':'R'),m_,sub(A,K),.088*g,.115*g)}else hide('load'+(s<0?'L':'R'))}
 }
 // The feelers: a short stem from the face, an elbow, and a long end that feels the way.
 for(const s of [-1,1]){const L_=s<0?'L':'R',[p,q]=s<0?[feel[0],feel[1]]:[feel[2],feel[3]],a=onHead(s*.10,.215,.10),e1=add(add(add(a,hx,s*(.075+q*.02)),hy,.105-tuck*.11),hz,.055+tuck*.03),e2=add(add(add(e1,hx,s*(.085+q*.05)),hy,(.04+p*.06+ears*(ears>0?.15:.20))*(1-tuck)),hz,(.17-Math.abs(p)*.02)*(1-tuck*.45)*(1-Math.max(0,ears)*.55));
  rod('scape'+L_,a,sub(e1,a),1,len(sub(e1,a)));rod('elbow'+L_,e1,[0,1,0],.019,.019);rod('flag'+L_,e1,sub(e2,e1),1,len(sub(e2,e1)));rod('tip'+L_,e2,[0,1,0],.026,.026)}
 // The wings lie back over the abdomen, and open to the sides for flight or to buzz.
 for(const s of [-1,1]){const L_=s<0?'L':'R';for(const [w,shut,open,long,wide,y0] of [['wing',[.30,.12,-1],[1,.35,-.28],queen?.72:.70,.150,.012],['under',[.17,.09,-1],[1,.12,-.62],queen?.50:.48,.115,0]]){
  let d=unit(mix([shut[0]*(1-tuck*.75),shut[1]*(1+tuck*.6),shut[2]],open,wings));d=unit(spin(d,[0,0,1],beat*(w==='wing'?1:.8)));d=[d[0]*s,d[1],d[2]];const flat=unit(mix([s*.30,1,.10],[s*.05,1,.25],wings)),x=unit(cross(d,flat)),n=cross(x,d);const root=[s*.070,.128+y0,-.03-(w==='under'?.03:0)]
  set(w+L_,W(root),D(mul(x,wide*(s>0?-1:1))),D(mul(d,long)),D(mul(n,.004*(s>0?-1:1))))}}
 if(queen){const y=.755,w=Math.sqrt(1-y*y)*1.03;set('crown',W(add(add(H,hy,y*.253*hs),hz,.012*hs)),D(mul(hx,w*.321*hs)),D(mul(hy,.032*hs)),D(mul(hz,w*.285*hs)))
  for(const [n,a,h] of [['L',-.62,.115],['M',0,.17],['R',.62,.115]]){const q=[Math.sin(a),Math.cos(a)],p=onHead(q[0]*w*.311,y*.253-.012,.012+q[1]*w*.276);rod('crownpin'+n,p,add(add(hy,hx,q[0]*.2),hz,q[1]*.12),.031*hs,h*1.12*hs,.031*hs,hx)}
 }else for(const n of ['crown','crownpinL','crownpinM','crownpinR'])hide(n)
}
