// The flat icons of an agent in each Quantshell tool, as SVG text: cat (Theoria), queen (the person's own agent in Praxis) and bee (a worker in Praxis).
// No dependencies; works in a browser or in Node. These drawings are not under the Apache License: see ART-LICENSE.md.
//
//   animal({body, coat, mood, time, ring, star, dull, working, size, title}) -> '<svg …>'
//   coat   {fur, markings, ears, eyes, pattern}: four #rrggbb colours and one of PATTERNS. Or the name of one in LOOKS.
//   mood   'waiting' (blinks), 'thinking' (a light runs round each eye), 'pleased' (smiling eyes) or 'stuck' (flat eyes).
//   time   seconds, for the blink and the running light. Leave it out for open eyes.
//   ring   true: a round background behind it. star: the gold ring and star of your own helper. dull: faded.
//   working  true with ring: the mint ring the panel shows round a helper that is thinking.
const PATTERNS=['Plain','Tabby','Patch','Tuxedo','Points','Spots','Halves','Chin']
const MOODS=['waiting','thinking','pleased','stuck']
const coat=(fur,markings,ears,eyes,pattern)=>({fur,markings,ears,eyes,pattern})
const LOOKS={
 Marmalade:coat('#f67522','#ffd693','#b64825','#6effa0','Tabby'),Polar:coat('#ffffff','#0fb7aa','#59e2ce','#6effa0','Plain'),
 Midnight:coat('#1e2233','#6d7fc4','#8f6fd0','#ffd166','Tabby'),Tuxedo:coat('#26272f','#f7f3ea','#e6a0aa','#7fe0ff','Tuxedo'),
 Biscuit:coat('#fbe9d0','#d6965c','#de9682','#6effa0','Patch'),Siamese:coat('#f0e4cf','#5b4034','#c98f80','#62b6ff','Points'),
 Sakura:coat('#f7b6cf','#fff4f8','#e0718f','#ffffff','Spots'),Lagoon:coat('#86eed3','#0f5c63','#0f5c63','#d9fff4','Points'),
 Domino:coat('#f4f4f2','#202229','#e6a0aa','#ffd166','Halves'),Lavender:coat('#b9a5f2','#5b3fa8','#f0b7dc','#f6e7ff','Patch'),
 Chrome:coat('#aeb9c4','#39434e','#5d6b78','#ff7a5c','Chin'),Ember:coat('#2b1d20','#ff5a2c','#ff8a4c','#ffb03a','Tabby')}
// The app's quick picks: SHELLS for fur, markings and ears, LIGHTS for eyes. Any other colour is allowed too.
const SHELLS=['#ffffff','#fbe9d0','#aeb9c4','#4e4c55','#1e1f27','#5b4034','#f67522','#ffc857','#f28bb1','#9d84ea','#3f8fe0','#35c4a3']
const LIGHTS=['#6effa0','#86eed3','#7fe0ff','#62b6ff','#b79bff','#ff9be0','#ff7a9a','#ff7a5c','#ffb03a','#ffd166','#e6ff7a','#ffffff']
const ROUND=[[1,0],[2,0],[3,0],[4,0],[5,1],[5,2],[5,3],[5,4],[4,5],[3,5],[2,5],[1,5],[0,4],[0,3],[0,2],[0,1]]
const open=(x,y,rows)=>{const top=(6-rows)/2,corner=rows>2&&(x===1||x===4)&&(y===top||y+1===top+rows);return x>=1&&x<=4&&y>=top&&y<top+rows&&!corner?1:0}
/// How bright one light of the left eye is, 0 to 1. Each eye is 6 by 6 lights, and the right one is the left one's mirror.
function eye(mood,t,x,y){
 if(mood==='thinking'){
  const head=Math.floor(t*16)%16,at=ROUND.findIndex(p=>p[0]===x&&p[1]===y)
  if(at>=0){const back=(head+16-at)%16;return back<=2?1:back<=4?.7:back<=7?.4:back<=10?.2:.08}
  return x>=2&&x<=3&&y>=2&&y<=3?(head<8?.9:.35):0
 }
 if(mood==='pleased')return ['......','..##..','.####.','##..##','#....#','......'][y][x]==='#'?1:0
 if(mood==='stuck')return y===3?.8:0
 const since=t===undefined?1:t%4.7
 return open(x,y,since>=.2?6:[4,2,2,4][Math.floor(since/.05)%4])
}
// ---- What makes each animal. All places are in head radii from the middle of the head. Change the numbers here.
// behind: drawn before the head. front: drawn after the visor and its eyes.
const DARK='#2d2b2e',GOLD='#f6c163',light=h=>{const [r,g,b]=[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));return r*.3+g*.6+b*.1}
const pale=(h,k)=>'#'+[1,3,5].map(i=>Math.round(parseInt(h.slice(i,i+2),16)*(1-k)+255*k).toString(16).padStart(2,'0')).join('')
const ANIMALS={
 bee:{
  behind:(c,d)=>[-1,1].map(s=>d.petal(s,[.72,-.10],[1.34,-.64],.29,pale(c.eyes,.35))+d.petal(s,[.74,.20],[1.30,.36],.21,pale(c.eyes,.35))+d.curve([[s*.30,-.86],[s*.34,-1.22],[s*.62,-1.36]],DARK,.17,'#526172')+d.dot(s*.66,-1.38,.15,c.eyes,d.edge)).join(''),
  front:()=>''
 },
 // The queen: a crown of three gold pins between wide feelers, and longer wings that point down.
 queen:{
  behind:(c,d)=>[-1,1].map(s=>d.petal(s,[.70,-.02],[1.40,-.30],.25,pale(c.eyes,.35))+d.petal(s,[.66,.34],[1.30,.80],.21,pale(c.eyes,.35))+d.curve([[s*.62,-.70],[s*.80,-1.02],[s*1.08,-1.06]],DARK,.17,'#526172')+d.dot(s*1.12,-1.07,.15,c.eyes,d.edge)).join(''),
  front:(c,d)=>[[-.50,-1.30,-.66],[.50,-1.30,-.66],[0,-1.56,-.74]].map(([x,y,foot])=>d.box(x-.10,y,.20,foot-y,.09,GOLD,` stroke="${DARK}" stroke-width="${d.thin}"`)).join('')
   +[[DARK,.21],[GOLD,.12]].map(([k,w])=>`<path d="${d.arc(-.66,-.60,.66,-.74)}" fill="none" stroke="${k}" stroke-width="${d.wide(w)}" stroke-linecap="round"/>`).join('')
 }}
const BODIES=['cat','queen','bee']
/// Draws one icon. `body` is 'cat', 'queen' or 'bee' (a worker).
function animal({body='cat',coat:c='Marmalade',mood='waiting',time,ring=false,star=false,dull=false,working=false,size=80,title=''}={}){
 if(typeof c==='string')c=LOOKS[c]
 for(const k of ['fur','markings','ears','eyes'])if(!/^#[0-9a-f]{6}$/i.test(c[k]))throw Error(k+' must be a colour such as #ff8800')
 // 100 across. In a ring, the face's square is 1.7 times the ring's radius.
 const R=ring?44:0,side=ring?R*1.7:100,r=side*.34,cx=50,cy=50+side*.08,n=v=>+v.toFixed(2),line='#526172',w=n(r*.06)
 const X=x=>n(cx+x*r),Y=y=>n(cy+y*r),poly=(pts,fill,edge)=>`<path d="M${pts.map(([x,y])=>X(x)+' '+Y(y)).join('L')}Z" fill="${fill}"${edge?` stroke="${line}" stroke-width="${w}" stroke-linejoin="round"`:''}/>`
 const dot=(x,y,s,fill,more='')=>`<circle cx="${X(x)}" cy="${Y(y)}" r="${n(s*r)}" fill="${fill}"${more}/>`
 // Part of the head's own circle, between two angles (0 is right, a quarter turn is down).
 const slice=(a,b)=>`<path d="M${X(Math.cos(a))} ${Y(Math.sin(a))}A${n(r)} ${n(r)} 0 0 1 ${X(Math.cos(b))} ${Y(Math.sin(b))}Z" fill="${c.markings}"/>`
 const edge=` stroke="${line}" stroke-width="${w}"`,d={dot,edge,box:(x,y,bw,h,rx,fill,more='')=>`<rect x="${X(x)}" y="${Y(y)}" width="${n(bw*r)}" height="${n(h*r)}" rx="${n(rx*r)}" fill="${fill}"${more}/>`,oval:(x,y,rx,ry,fill,more='')=>`<ellipse cx="${X(x)}" cy="${Y(y)}" rx="${n(rx*r)}" ry="${n(ry*r)}" fill="${fill}"${more}/>`,
  curve:([a,b,e],fill,wide,rim)=>[[rim,wide],[fill,wide-.07]].map(([k,q])=>`<path d="M${X(a[0])} ${Y(a[1])}Q${X(b[0])} ${Y(b[1])} ${X(e[0])} ${Y(e[1])}" fill="none" stroke="${k}" stroke-width="${n(q*r)}" stroke-linecap="round"/>`).join(''),
  // A wing from its root to its tip, `wide` to each side.
  thin:n(.045*r),wide:k=>n(k*r),arc:(x,y,e,top)=>`M${X(x)} ${Y(y)}Q${X((x+e)/2)} ${Y(2*top-y)} ${X(e)} ${Y(y)}`,bar:([a,b,e,f],k)=>`<path d="M${X(a)} ${Y(b)}L${X(e)} ${Y(f)}" stroke="${k}" stroke-width="${n(.05*r)}"/>`,
  petal:(s,a,b,wide,fill,rim=DARK)=>{const u=[b[0]-a[0],b[1]-a[1]],l=Math.hypot(...u),v=[-u[1]/l*wide,u[0]/l*wide],at=(k,m)=>X(s*(a[0]+u[0]*k+v[0]*m))+' '+Y(a[1]+u[1]*k+v[1]*m);return `<path d="M${at(0,0)}C${at(.35,1.1)} ${at(1.02,1.35)} ${at(1,0)}C${at(1.02,-1.35)} ${at(.35,-1.1)} ${at(0,0)}Z" fill="${fill}" stroke="${rim}" stroke-width="${n(.075*r)}" stroke-linejoin="round"/>`}}
 const extra=body==='cat'?null:ANIMALS[body];if(extra===undefined)throw Error('body must be one of '+BODIES.join(', '))
 let o=extra?extra.behind(c,d):''
 if(!extra)for(const s of [-1,1]){
  const marked=c.pattern==='Points'||c.pattern==='Halves'&&s>0
  o+=poly([[s*.98,-.18],[s*.84,-1.32],[s*.18,-.86]],marked?c.markings:c.fur,true)+poly([[s*.8,-.42],[s*.76,-1.06],[s*.38,-.8]],c.ears)
 }
 o+=dot(0,0,1,c.fur)
 const m=c.markings,P=Math.PI
 if(c.pattern==='Halves')o+=slice(-P/2,P/2)
 if(c.pattern==='Chin')o+=slice(.62,P-.62)
 if(c.pattern==='Tuxedo')o+=slice(.36,P-.36)
 if(c.pattern==='Patch')o+=dot(.44,-.46,.35,m)
 if(c.pattern==='Points')o+=`<rect x="${X(-.92)}" y="${Y(-.47)}" width="${n(1.84*r)}" height="${n(1.06*r)}" rx="${n(.46*r)}" fill="${m}"/>`
 if(c.pattern==='Tabby'){
  for(const x of [-.32,0,.32]){const top=-Math.sqrt(1-x*x);o+=poly([[x-.09,top+.03],[x+.09,top+.03],[x*.9,-.42]],m)}
  for(const s of [-1,1])for(const y of [.56,.74]){const x=Math.sqrt(1-y*y)*s;o+=poly([[x,y-.06],[x*.98,y+.06],[x*.45,y]],m)}
 }
 if(c.pattern==='Spots')for(const [x,y,s] of [[-.38,-.62,.16],[.16,-.72,.13],[.58,-.5,.11],[-.42,.7,.12],[.3,.74,.15]])o+=dot(x,y,s,m)
 o+=dot(0,0,1,'none',` stroke="${line}" stroke-width="${w}"`)
 o+=`<rect x="${X(-.79)}" y="${Y(-.34)}" width="${n(1.58*r)}" height="${n(.8*r)}" rx="${n(.36*r)}" fill="#060b10"/>`
 // The visor is a screen of small square lights. The ones that are off just show, where there is room for them.
 const cell=.075,gap=size/100*r*cell>=2.4?.012:0,light=(x,y,a)=>`<rect x="${X(x*cell)}" y="${Y(.06+y*cell)}" width="${n((cell-gap)*r)}" height="${n((cell-gap)*r)}" opacity="${a}"/>`
 o+=`<g fill="${c.eyes}">`
 if(gap)for(let x=-8;x<8;x++)for(let y=-4;y<4;y++)o+=light(x,y,.07)
 for(const s of [-1,1])o+=dot(s*5*cell,.06,4.4*cell,c.eyes,' opacity=".1"')
 for(let y=0;y<6;y++)for(let x=0;x<6;x++){const a=eye(mood,time,x,y);if(a)o+=light(x-8,y-3,a)+light(7-x,y-3,a)}
 o+='</g>'
 if(extra)o+=extra.front(c,d)
 if(dull)o=`<g opacity=".4">${o}</g>`
 let behind='',front=''
 if(ring){
  behind=`<circle cx="50" cy="50" r="${R}" fill="#1b212a" stroke="${star?'#ffd166':working?'#86eed3':'#1f2630'}" stroke-width="${star||working?2.2:1.1}"/>`
  if(star){const at=k=>Array.from({length:10},(_,i)=>{const a=-P/2+i*P/5,l=k*(i%2?.25:.54)*2;return n(50+.71*R+Math.cos(a)*l)+' '+n(50-.71*R+Math.sin(a)*l)}).join('L');front=`<path d="M${at(R*.3+3)}Z" fill="#12161d"/><path d="M${at(R*.3)}Z" fill="#ffd166"/>`}
 }
 const safe=title.replace(/[&<>"]/g,k=>`&#${k.charCodeAt(0)};`)
 return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${size}" height="${size}" ${safe?`role="img" aria-label="${safe}"`:'aria-hidden="true"'}>${behind}${o}${front}</svg>`
}

export{BODIES,animal,LOOKS,PATTERNS,MOODS,SHELLS,LIGHTS}
