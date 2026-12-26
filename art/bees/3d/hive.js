// Draws an upright comb and the bees on it, on one canvas (WebGL2, no other code needed).
import {CAT_FS} from './cats.js'
import {PARTS,COUNT,mesh,pose} from './model.js'
import {cellMesh,lidMesh,middle,cellAt,DEEP,ROW} from './comb.js'
import {Mover} from './move.js'
import {add,sub,mul,dot,cross,unit,clamp,lerp} from './vec.js'
const PATTERNS=['Plain','Tabby','Patch','Tuxedo','Points','Spots','Halves','Chin'],BEES=32
const times=(a,b)=>{const o=new Float32Array(16);for(let c=0;c<4;c++)for(let r=0;r<4;r++)for(let k=0;k<4;k++)o[c*4+r]+=a[k*4+r]*b[c*4+k];return o}
const see=(eye,to)=>{const f=unit(sub(to,eye)),r=unit(cross(f,[0,1,0])),u=cross(r,f);return {r,u,f,m:new Float32Array([r[0],u[0],-f[0],0,r[1],u[1],-f[1],0,r[2],u[2],-f[2],0,-dot(r,eye),-dot(u,eye),dot(f,eye),1])}}
const LAMP=unit([-.50,.62,.72]),HEAD='#version 300 es\nprecision highp float;precision highp int;precision highp sampler2DShadow;\n'
const SHADE=`uniform mat4 sun;uniform sampler2DShadow shade;uniform vec3 eyeAt,sky;const vec3 LAMP=vec3(${LAMP.map(v=>v.toFixed(4))});
float sunny(vec3 at){vec3 s=(sun*vec4(at,1.)).xyz*.5+.5;if(any(lessThan(s.xy,vec2(.005)))||any(greaterThan(s.xy,vec2(.995))))return 1.;s.z-=.0040;float a=0.,k=1.1/float(textureSize(shade,0).x);for(int i=0;i<9;i++)a+=texture(shade,s+vec3(float(i%3)-1.,float(i/3)-1.,0.)*k);return a/9.;}
vec3 film(vec3 x){x*=1.05;return pow(clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.),vec3(1./2.2));}
`
const BEE_VS=`layout(location=0) in vec3 p;layout(location=1) in vec3 g;layout(location=2) in float part;uniform sampler2D poses,parts,coats;uniform mat4 vp;
out vec3 vp_,vg,vw;out vec3 vcat;flat out vec3 own;flat out int finish;flat out mat3 sides;flat out vec3 tints[5];flat out vec4 face;flat out ivec2 kind;
vec3 get(int c){return texelFetch(poses,ivec2(int(part)*4+c,gl_InstanceID),0).xyz;}
void main(){sides=mat3(get(1),get(2),get(3));vw=get(0)+sides*p;vcat=vec3(0.,1.,0.);gl_Position=vp*vec4(vw,1.);vp_=p;vg=g;
 for(int i=0;i<5;i++)tints[i]=texelFetch(coats,ivec2(min(i,3),gl_InstanceID),0).rgb;vec4 f=texelFetch(coats,ivec2(4,gl_InstanceID),0);face=vec4(f.xy,0.,0.);kind=ivec2(int(f.z),0);
 vec4 a=texelFetch(parts,ivec2(0,int(part)),0),b=texelFetch(parts,ivec2(1,int(part)),0),d=texelFetch(parts,ivec2(2,int(part)),0);finish=int(a.x);own=tints[0]*a.y+tints[1]*a.z+tints[2]*a.w+tints[3]*b.x+tints[4]*b.y+vec3(b.z,b.w,d.x);}`
// The cat's own shading, so that the paint looks the same, with finishes for a plate (16 to 20), a limb (22), a wing (13) and a small light (14).
const BEE_FS=(()=>{let s=CAT_FS
 const swap=(a,b)=>{if(!s.includes(a))throw Error('shading: '+a);s=s.replace(a,b)}
 swap('uniform vec3 eyeAt,tints[5];uniform vec4 face;uniform ivec2 kind;','flat in vec3 tints[5];flat in vec4 face;flat in ivec2 kind;');swap('float sq(',SHADE+'float sq(');swap('light=vec3(-.53,.819,.22)','light=LAMP')
 swap('finish!=EAR&&finish!=TUBE','finish<16&&finish!=EAR&&finish!=TUBE&&finish!=13')
 swap('uniform vec2 lit;','');swap('}else if(finish==LIGHT)return base;',`}else if(finish>=16&&finish<=20){float i=float(finish-16),t=0.;int k=kind.x;float side=p.x/max(length(p.xz),.001);
   if(k==HALVES)t=edge(p.x);if(k==TABBY)t=band(p.y-.27,.10);if(k==TUXEDO||k==CHIN)t=edge(-p.z/max(length(p.xz),.001)-.45);if(k==POINTS)t=step(2.5,i);if(k==PATCH)t=edge((1.-sq((i*.75+.6-p.y*.75-1.15)/.62)-sq((side-.55)/.5))*.4)*step(0.,p.z);if(k==SPOTS)t=spots(normalize(vec3(p.x*4.,i*.9-1.6+p.y*.7,p.z*4.)));
   base=blend(base,trim,t);if(p.y>.548){base=DARK*(p.y>.99?.8:1.);spec*=.6;diffuse*=.80+.2*sin(p.y*120.);}if(p.y<.02)diffuse*=.6;
  }else if(finish==22||finish==23){if(abs(p.y-.72)<.022)diffuse*=.5;if(kind.x==TABBY||kind.x==POINTS)base=blend(base,trim,band(p.y-.36,.08));if(kind.x==HALVES&&finish==23)base=trim;
  }else if(finish==14)return blend(eyes,WHITE,.12+.5*sq(facing));
  else if(finish==LIGHT)return base;`)
 swap('c*=.78+.22*sm(vcat.y*5.);','float day=sunny(vw+n*.012);c*=mix(.60,1.,day)*mix(.55,1.,smoothstep(-1.1,.0,vw.z));')
 const k=s.lastIndexOf('}');return s.slice(0,k)+`;vec3 seen=film(pow(o.rgb,vec3(2.2)));o=vec4(seen,1.);
 if(finish==13){float r=length(vec2((p.x-.16*p.y*p.y)/max(.2,.32+.68*pow(clamp(p.y,0.,1.),.75)),p.y*2.-1.));vec3 skin=pow(mix(tints[3],vec3(255.),.55)/255.,vec3(2.2));float shine=pow(abs(dot(n,normalize(LAMP+normalize(eyeAt-vw)))),18.);
  float vein=min(abs(p.x-.16*p.y*p.y),min(abs(p.x+.62*(p.y-.28)*step(.28,p.y)),abs(p.x-.70*(p.y-.42)*step(.42,p.y)-.05)));float line=max(smoothstep(.88,.91,r),(1.-smoothstep(.010,.026,vein))*.8);
  vec3 frame=pow(vec3(49.,48.,53.)/255.,vec3(2.2));o=vec4(film(mix(skin*.9+shine*.5,frame*(1.+shine*4.),line)),mix(.20+shine*.35,.95,line));o.rgb*=o.a;}}`})()
const COMB_VS=`layout(location=0) in vec3 p;layout(location=1) in vec3 g;layout(location=3) in vec4 put;layout(location=4) in vec4 tint;uniform mat4 vp;out vec3 w,n,l;flat out vec4 own;void main(){l=p;w=vec3(p.x*put.w+put.x,p.y*put.w+put.y,p.z+put.z);n=g;own=tint;gl_Position=vp*vec4(w,1.);}`
// Cells: white, darker inside. own.rgb with own.a: a light in the cell where a bee works, or a tint where the wax is so bright that no light shows. Lids: own colour, own.a is how shiny.
const COMB_FS=SHADE+`in vec3 w,n,l;flat in vec4 own;uniform float lid,pulse;uniform vec3 wax,call;out vec4 o;void main(){vec3 g=normalize(n),e=normalize(eyeAt-w);float day=max(dot(g,LAMP),0.);if(day>0.)day*=sunny(w+g*.035);vec3 amb=mix(vec3(.034,.036,.038),vec3(.084,.090,.088),clamp(g.z*.5+.3+g.y*.2,0.,1.));
 float asks=step(1.5,own.a),mine=own.a-asks*2.;vec3 base=lid>.5?own.rgb:wax,c=base*(vec3(1.,.96,.89)*day*.50+amb*(lid>.5?2.6:3.7));
 if(lid<.5){float d=clamp(-l.z/${DEEP.toFixed(2)},0.,1.);c*=mix(1.,.62,smoothstep(0.,1.,d));float in_=step(.01,-l.z);c=wax.r>1.?mix(c,c*own.rgb,min(1.,mine*1.7)*in_):c+own.rgb*mine*mix(.05,.55,d)*in_;c*=mix(.94,1.05,fract(sin(dot(floor(w.xy*.9),vec2(12.9,78.2)))*43758.5));}
 else{float s=pow(max(dot(g,normalize(LAMP+e)),0.),40.);c+=vec3(1.)*s*mine*.5;}
 if(asks>.5){float ring=lid<.5?1.-smoothstep(.03,.75,-l.z):smoothstep(.80,.93,max(abs(l.x),max(abs(l.x*.5+l.y*.866),abs(l.x*.5-l.y*.866)))/.455);c=mix(c,call*1.15,ring*pulse*(lid<.5?.92:.85));}
 o=vec4(film(c*1.35),1.);}`

// A thin line round a white comb on a white page: a flat ring round each cell, just under the rims, so that only the outside shows.
const EDGE_VS=`layout(location=0) in vec3 p;layout(location=3) in vec4 put;uniform mat4 vp;out vec2 l;void main(){l=p.xy*1.05;gl_Position=vp*vec4(l+put.xy,put.z-.02,1.);}`
const EDGE_FS=`in vec2 l;uniform vec3 edge;out vec4 o;void main(){if(max(abs(l.x),max(abs(l.x*.5+l.y*.866),abs(l.x*.5-l.y*.866)))<.495)discard;o=vec4(edge,1.);}`
/// hive(canvas, {sky, wax, size}): fails with an Error when the browser has no WebGL 2.
export async function hive(canvas,{sky=[.725,.765,.745],wax=[.87,.90,.885],map=2048,call=[1,.40,.02],edge=null,calm=false}={}){
 const gl=canvas.getContext('webgl2',{antialias:true,alpha:false,powerPreference:'low-power',preserveDrawingBuffer:true});if(!gl)throw Error('This browser has no WebGL 2')
 const program=(vs,fs)=>{const p=gl.createProgram();for(const [k,s] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]){const h=gl.createShader(k);gl.shaderSource(h,HEAD+s);gl.compileShader(h);if(!gl.getShaderParameter(h,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(h));gl.attachShader(p,h)}gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));const u={};for(let i=0,n=gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);i<n;i++){const a=gl.getActiveUniform(p,i);u[a.name]=gl.getUniformLocation(p,a.name)}return {p,u}}
 const VOID='void main(){}',P={bee:program(BEE_VS,BEE_FS),beeDeep:program(BEE_VS,VOID),comb:program(COMB_VS,COMB_FS),combDeep:program(COMB_VS,VOID),edge:edge&&program(EDGE_VS,EDGE_FS)}
 const buffer=(k,d,u=gl.STATIC_DRAW)=>{const b=gl.createBuffer();gl.bindBuffer(k,b);gl.bufferData(k,d,u);return b}
 const M=mesh(),shape=gl.createVertexArray();gl.bindVertexArray(shape);buffer(gl.ARRAY_BUFFER,M.verts);for(const [i,n,o] of [[0,3,0],[1,3,12],[2,1,24]]){gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,n,gl.FLOAT,false,28,o)}
 const faces=new Uint16Array(M.solid.length+M.clear.length);faces.set(M.solid);faces.set(M.clear,M.solid.length);buffer(gl.ELEMENT_ARRAY_BUFFER,faces)
 const many=data=>{const a=gl.createVertexArray();gl.bindVertexArray(a);buffer(gl.ARRAY_BUFFER,data);for(const i of [0,1]){gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,3,gl.FLOAT,false,24,i*12)}const put=buffer(gl.ARRAY_BUFFER,new Float32Array(8),gl.DYNAMIC_DRAW);for(const i of [3,4]){gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,4,gl.FLOAT,false,32,(i-3)*16);gl.vertexAttribDivisor(i,1)}return {a,put,n:data.length/6,count:0}},cellsM=many(cellMesh()),lids=many(lidMesh());gl.bindVertexArray(null)
 const texture=(unit,w,h,d)=>{const t=gl.createTexture();gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,t);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32F,w,h,0,gl.RGBA,gl.FLOAT,d);for(const k of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,k,gl.NEAREST);return t}
 const parts=new Float32Array(COUNT*12);PARTS.forEach((p,i)=>parts.set([p.finish,...p.tint],i*12));const poseT=texture(0,COUNT*4,BEES,null);texture(1,3,COUNT,parts);const coatT=texture(2,5,BEES,null)
 const shadeT=gl.createTexture();gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D,shadeT);gl.texImage2D(gl.TEXTURE_2D,0,gl.DEPTH_COMPONENT24,map,map,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null);for(const [k,v] of [[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D,k,v)
 const under=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,under);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,shadeT,0);gl.drawBuffers([gl.NONE]);gl.bindFramebuffer(gl.FRAMEBUFFER,null)
 const cells=new Map(),bees=[],combs=new Map([['main',[0,0]]]),key=(k,c,r)=>k+' '+c+','+r;let dirty=true,raf=0,last=0,idle=0,gone=false;const moved=new Set()
 const rgb=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)),line=h=>rgb(h).map(v=>(v/255)**2.2)
 const look={to:[0,0,0],high:6,turn:-.42,lift:.16},one=new Float32Array(COUNT*12),wide=new Float32Array(COUNT*16),coat=new Float32Array(20)
 let vp=null,seen=null,glide=null,clock=0
 function layout(){const a=[],b=[];for(const c of cells.values()){const m=middle(c.col,c.row),g=combs.get(c.comb),x=m[0]+g[0],y=m[1]+g[1],t=line(c.colour);a.push(x,y,0,1,...t,Math.min(1,c.glow)+(c.asks?2:0));if(c.fill>.01||c.cap>.01){if(c.fill>.01)b.push(x,y,-DEEP+.10+c.fill*(DEEP-.36),1,...t.map(v=>v*.92+.02),1+(c.asks&&c.cap<.01?2:0));if(c.cap>.01)b.push(x,y,-.055,c.cap,...t.map((v,i)=>wax[0]>1?v:lerp(v,wax[i],.22)),.25+(c.asks?2:0))}}
  for(const [m,d] of [[cellsM,a],[lids,b]]){gl.bindBuffer(gl.ARRAY_BUFFER,m.put);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(d.length?d:[0]),gl.DYNAMIC_DRAW);m.count=d.length/8}dirty=false}
 function aim(W,H){const lens=.30,far=look.high/2/Math.tan(lens/2),way=[Math.sin(look.turn)*Math.cos(look.lift),Math.sin(look.lift),Math.cos(look.turn)*Math.cos(look.lift)],eye=add(look.to,way,far),v=see(eye,look.to),cot=1/Math.tan(lens/2),near=far*.4,end=far*2.2;seen={eye,v}
   vp=times(new Float32Array([cot*H/W,0,0,0,0,cot,0,0,0,0,(end+near)/(near-end),-1,0,0,2*end*near/(near-end),0]),v.m)
   return seen}
 const api={cells,bees,look,combs,
  /// A comb stands at [x, y], in cells. Its own cells and bees move with it.
  comb(id,at=[0,0]){combs.set(id,at);dirty=true;return id},
  /// Adds or changes a cell. fill and cap run from 0 to 1, glow is the light of work, colour is a hex colour.
  cell(col,row,change={},comb='main'){let c=cells.get(key(comb,col,row));if(!c)cells.set(key(comb,col,row),c={comb,col,row,fill:0,cap:0,glow:0,colour:'#ffffff'});Object.assign(c,change);dirty=true;return c},
  /// Adds a bee: {name, coat, queen, size, cell, facing}. The result has do(kind, options), stop() and the state.
  bee(o){if(bees.length>=BEES)throw Error('no more than '+BEES+' bees');const b=new Mover({...o,seed:bees.length+1});b.coat=o.coat;b.comb=o.comb??'main';b.origin=id=>{const g=combs.get(id);if(!g)throw Error('no comb '+id);return g};b.queen=!!o.queen;b.name=o.name;b.oncap=(at,id,v)=>api.cell(at[0],at[1],{cap:v},id);bees.push(b);return b},
  /// Takes away a bee, a cell or a comb. Bees on a comb that goes stay where they are, and fly at their next go().
  remove(what){if(what instanceof Mover){const i=bees.indexOf(what);if(i>=0){bees.splice(i,1);what.stop();what.drop();what.goal?.done(false)}}
   else if(typeof what==='string'){const other=[...combs.keys()].find(id=>id!==what);if(other===undefined&&bees.length)throw Error('the bees need a comb');for(const b of bees)if(b.comb===what){b.stop();b.drop();b.goal?.done(false);b.goal=null;const p=b.air??b.body();b.in=null;b.cell=null;b.air={...p};b.rebase(other);b.loose=true}for(const [k,c] of cells)if(c.comb===what)cells.delete(k);combs.delete(what)}
   else cells.delete(key(what.comb,what.col,what.row));dirty=true},
  /// Moves the view so that these combs (all, if you name none) fill the canvas inside `pad` (pixels), in `seconds`.
  fit(ids=[...combs.keys()],{pad={},seconds=0,turn=look.turn,lift=look.lift}={}){const W=canvas.clientWidth,H=canvas.clientHeight,{top=20,right=20,bottom=20,left=20}=pad,old={...look,to:[...look.to]},want=[...cells.values()].filter(c=>ids.includes(c.comb));if(!want.length)return
   Object.assign(look,{turn,lift});const all=()=>{aim(W,H);const b=ids.filter(id=>want.some(c=>c.comb===id)).map(id=>api.box(id)),x=Math.min(...b.map(q=>q.x)),y=Math.min(...b.map(q=>q.y));return {x,y,w:Math.max(...b.map(q=>q.x+q.w))-x,h:Math.max(...b.map(q=>q.y+q.h))-y}}
   for(let i=0;i<12;i++){let b=all();look.high*=Math.max(b.w/(W-left-right),b.h/(H-top-bottom));b=all();const u=look.high/H;look.to=[look.to[0]+(b.x+b.w/2-(left+(W-right))/2)*u/Math.cos(turn),look.to[1]-(b.y+b.h/2-(top+(H-bottom))/2)*u/Math.cos(lift),0]}
   const goal={...look,to:[...look.to]};if(seconds){Object.assign(look,old);glide={from:old,goal,t:0,seconds}}else glide=null;aim(W,H);return goal},
  step(dt){clock+=dt;for(const b of bees)b.step(dt);if(glide){glide.t=Math.min(1,glide.t+dt/glide.seconds);const k=glide.t*glide.t*(3-2*glide.t),{from:f,goal:g}=glide;for(const p of ['high','turn','lift'])look[p]=lerp(f[p],g[p],k);look.to=f.to.map((v,i)=>lerp(v,g.to[i],k));if(glide.t>=1)glide=null}},
  /// The pixel, from the top left of the canvas, where a place in the world is.
  pixel(p){const q=[0,1,3].map(r=>vp[r]*p[0]+vp[4+r]*p[1]+vp[8+r]*p[2]+vp[12+r]);return [(q[0]/q[2]*.5+.5)*canvas.clientWidth,(.5-q[1]/q[2]*.5)*canvas.clientHeight]},
  /// The box {x, y, w, h} in pixels round a cell, a bee or a comb.
  box(what){const pts=[];const g=combs.get(typeof what==='string'?what:what.comb);if(what instanceof Mover){const p=what.pose.at,r=.75*what.size;for(const x of [-r,r])for(const y of [-r,r])pts.push([p[0]+x,p[1]+y,p[2]])}else for(const c of typeof what==='string'?[...cells.values()].filter(c=>c.comb===what):[what]){const m=middle(c.col,c.row);for(const x of [-.5,.5])for(const y of [-.577,.577])pts.push([m[0]+x,m[1]+y,0])}
   const q=pts.map(p=>api.pixel([p[0]+g[0],p[1]+g[1],p[2]])),x=q.map(v=>v[0]),y=q.map(v=>v[1]),a=Math.min(...x),b=Math.min(...y);return {x:a,y:b,w:Math.max(...x)-a,h:Math.max(...y)-b}},
  /// What is under a pixel: {bee}, {cell} or null.
  pick(x,y){let best=null,far=1e9;for(const b of bees){const q=api.box(b),d=Math.hypot(q.x+q.w/2-x,q.y+q.h/2-y);if(d<Math.min(q.w,q.h)*.42&&d<far){far=d;best={bee:b}}}if(best)return best;for(const c of cells.values()){const q=api.box(c),d=Math.hypot(q.x+q.w/2-x,q.y+q.h/2-y);if(d<q.w*.5&&d<far){far=d;best={cell:c}}}return best},
  /// Tells you when the view has moved, so that labels can follow.
  onview(f){moved.add(f);return()=>moved.delete(f)},
  /// Runs by itself: every picture while a bee moves, about 20 a second while all wait, and none when the page is hidden. `before(dt)` runs first.
  start(before){last=0;const f=now=>{if(gone)return;raf=requestAnimationFrame(f);if(document.hidden){last=now;return}const dt=Math.min(.05,(now-(last||now))/1000);if(bees.every(b=>b.still)&&!dirty&&!api.busy&&!glide&&now-idle<48)return;idle=last=now;before?.(dt);api.step(dt*(api.pace??1));const k=Math.min(2,devicePixelRatio||1);api.draw(Math.round(canvas.clientWidth*k),Math.round(canvas.clientHeight*k))};raf=requestAnimationFrame(f)},
  halt(){cancelAnimationFrame(raf)},
  destroy(){gone=true;cancelAnimationFrame(raf);moved.clear();gl.getExtension('WEBGL_lose_context')?.loseContext()},
  draw(W,H){
   if(canvas.width!==W||canvas.height!==H){canvas.width=W;canvas.height=H}if(dirty)layout()
   const n=bees.length;bees.forEach((b,i)=>{const g=combs.get(b.comb);pose(one,{...b.pose,queen:b.queen});for(let p=0;p<COUNT;p++){one[p*12]+=g[0];one[p*12+1]+=g[1]}for(let p=0;p<COUNT;p++)for(let c=0;c<4;c++)for(let k=0;k<3;k++)wide[p*16+c*4+k]=one[p*12+c*3+k];gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,poseT);gl.texSubImage2D(gl.TEXTURE_2D,0,0,i,COUNT*4,1,gl.RGBA,gl.FLOAT,wide)
    const c=b.coat;[c.fur,c.markings,c.ears,c.eyes].forEach((h,k)=>coat.set(rgb(h),k*4));coat.set([b.shut,b.smile,PATTERNS.indexOf(c.pattern),0],16);gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,coatT);gl.texSubImage2D(gl.TEXTURE_2D,0,0,i,5,1,gl.RGBA,gl.FLOAT,coat)})
   const {eye}=aim(W,H);
   const now=[...look.to,look.high,look.turn,look.lift,W,H].join();if(now!==api.view){api.view=now;for(const f of moved)f()}
   const reach=Math.max(look.high,look.high*W/H)*.62+1,s=see(add(look.to,LAMP,20),look.to),sun=times(new Float32Array([1/reach,0,0,0,0,1/reach,0,0,0,0,-1/16,0,0,0,-20/16,1]),s.m)
   const use=(p,m)=>{gl.useProgram(p.p);const u=p.u;gl.uniformMatrix4fv(u.vp,false,m);if(u.sun)gl.uniformMatrix4fv(u.sun,false,sun);if(u.shade)gl.uniform1i(u.shade,3);if(u.eyeAt)gl.uniform3fv(u.eyeAt,eye);if(u.sky)gl.uniform3fv(u.sky,sky);if(u.wax)gl.uniform3fv(u.wax,wax);if(u.call){gl.uniform3fv(u.call,call);gl.uniform1f(u.pulse,calm?.9:.80+.20*Math.sin(clock*3))}for(const [k,i] of [['poses',0],['parts',1],['coats',2]])if(u[k])gl.uniform1i(u[k],i);return u}
   const comb=u=>{for(const [m,l] of [[cellsM,0],[lids,1]])if(m.count){if(u.lid)gl.uniform1f(u.lid,l);gl.bindVertexArray(m.a);gl.drawArraysInstanced(gl.TRIANGLES,0,m.n,m.count)}},crowd=(a,k)=>{gl.bindVertexArray(shape);gl.drawElementsInstanced(gl.TRIANGLES,k,gl.UNSIGNED_SHORT,a*2,n)}
   gl.enable(gl.DEPTH_TEST);gl.disable(gl.BLEND);gl.bindFramebuffer(gl.FRAMEBUFFER,under);gl.viewport(0,0,map,map);gl.clear(gl.DEPTH_BUFFER_BIT);gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D,null);use(P.combDeep,sun);comb({});if(n){use(P.beeDeep,sun);crowd(0,M.solid.length)}gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.bindTexture(gl.TEXTURE_2D,shadeT)
   gl.viewport(0,0,W,H);const S=sky.map(x=>{x*=1.05;return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14))**(1/2.2)});gl.clearColor(...S,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);comb(use(P.comb,vp));if(edge&&cellsM.count){gl.uniform3fv(use(P.edge,vp).edge,edge);gl.bindVertexArray(cellsM.a);gl.drawArraysInstanced(gl.TRIANGLES,0,cellsM.n,cellsM.count)}if(!n)return
   use(P.bee,vp);crowd(0,M.solid.length);gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false);crowd(M.solid.length,M.clear.length);gl.depthMask(true);gl.disable(gl.BLEND)},
  triangles:(M.solid.length+M.clear.length)/3}
 return api
}
export {middle,cellAt}
