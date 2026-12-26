// The paint and finishes of an agent, as shading for WebGL 2. The bees use the same paint as the cats in Quantshell Theoria.
const FOG=`uniform vec2 lit;vec3 fog(vec3 c,vec3 w){return c;}`
export const CAT_FS=`in vec3 vp_,vg,vw;in vec3 vcat;flat in vec3 own;flat in int finish;flat in mat3 sides;out vec4 o;
uniform vec3 eyeAt,tints[5];uniform vec4 face;uniform ivec2 kind;
const int HEAD=1,EAR=2,CHEST=3,TOE=4,TUBE=5,ARMOR=6,WAIST=7,DISC=8,PANEL=9,LIGHT=10,HIP=11;
const int TABBY=1,PATCH=2,TUXEDO=3,POINTS=4,SPOTS=5,HALVES=6,CHIN=7;const vec3 DARK=vec3(45.,43.,46.),WHITE=vec3(255.,250.,243.);
float sq(float x){return x*x;}float sm(float x){float t=clamp(x,0.,1.);return t*t*(3.-2.*t);}
vec3 blend(vec3 a,vec3 b,float t){return a+(b-a)*clamp(t,0.,1.);}float edge(float i){return sm(i*14.+.5);}float band(float x,float h){return edge(h-abs(x));}
float smile(float dx,float dy){float y=dy*1.44+.62,r=clamp(atan(dx,y),-1.15,1.15);return (sq(dx-sin(r)*1.3)+sq(y-cos(r)*1.3))/sq(.36);}
float spots(vec3 p){vec4 all[11]=vec4[11](vec4(.42,.88,.22,.965),vec4(-.30,.94,-.16,.950),vec4(.10,.80,-.59,.965),vec4(-.72,.52,-.46,.955),vec4(.80,.30,-.52,.950),vec4(-.96,-.08,.26,.970),vec4(.93,-.32,.17,.965),vec4(-.34,.12,-.93,.945),vec4(.36,-.22,-.91,.965),vec4(-.66,-.58,-.48,.960),vec4(-.40,.84,.36,.985));
 float m=0.;for(int i=0;i<11;i++)m=max(m,edge((dot(p,normalize(all[i].xyz))-all[i].w)*4.));return m;}
float marking(vec3 p,float visor){int k=kind.x;bool shell=finish==HEAD||finish==HIP||finish==CHEST;
 if(k==HALVES&&shell)return edge(p.x);
 if((k==CHIN||k==TUXEDO)&&finish==HEAD)return edge(-.56-p.y)*edge(p.z+.15);
 if(k==TUXEDO&&finish==CHEST)return edge(p.z-.35-abs(p.x)*.55);
 if(k==PATCH&&finish==HEAD)return edge((1.-sq((p.x-.60)/.46)-sq((p.y-.78)/.53)-sq((p.z-.19)/.66))*.4);
 if(k==PATCH&&finish==HIP)return edge((1.-sq((p.x+.72)/.62)-sq((p.y-.45)/.62)-sq(p.z/.7))*.4);
 if(k==POINTS&&finish==HEAD&&p.z>0.)return edge((1.75-visor)*.4);
 if(k==TABBY){
  if(finish==HEAD)return max(max(band(p.x,.075),band(abs(p.x)-.30,.06))*edge(p.y-.60),max(band(p.y+.02,.055),band(p.y+.30,.055))*edge(abs(p.x)-.62));
  if(finish==HIP||finish==CHEST)return max(max(band(p.z-.42,.10),band(p.z,.10)),band(p.z+.42,.10))*edge(p.y+.35);
  if(finish==ARMOR)return band(p.y-.05,.20);}
 if(k==SPOTS&&shell)return spots(p);return 0.;}
vec3 colour(vec3 p,vec3 n,vec3 eye){
 vec3 trim=tints[1],lining=tints[2],eyes=tints[3],glow=tints[4],base=own,light=vec3(-.53,.819,.22);
 float facing=clamp(dot(n,eye),0.,1.),shine=max(dot(n,normalize(light+eye)),0.),rim=sq(1.-facing);
 float spec=sq(sq(sq(shine)))*12.+sq(sq(sq(sq(sq(shine)))))*36.+rim*42.,diffuse=.675+.308*max(dot(n,light),0.)+.105*n.y;vec3 outline=vec3(0.);
 if(finish!=TUBE&&finish!=PANEL&&finish!=LIGHT)outline=vec3(.62,.82,1.)*(clamp(1.-dot(base,vec3(.3,.6,.1))/95.,0.,1.)*(14.+rim*95.));
 if(finish==HEAD){
  float x=abs(p.x),y=p.y,a=pow(x/(.952-.125*y),2.55)+pow(abs((y+.048)/.689),2.55);
  if(p.z>0.&&a<1.){
   vec3 r=n*(2.*facing)-eye;float w=sm((r.y-.31)*2.7)*sm((.95-r.y)*8.);vec3 col=vec3(25.,23.,24.)+vec3(1.,1.,1.1)*(w*22.+spec*.48+rim*17.);
   if(a>.934)col=blend(DARK,base*.68,(a-.934)*16.);
   float dx=(x-.35)/.108,dy=(y+.06)/.198,d=dx*dx+dy*dy;d=mix(d,smile(dx,dy),face.y);d=mix(d,sq(dx)+sq(dy*(1.+5.*face.x)),face.x);
   col=blend(col,eyes,.55/(1.+d*.88));return blend(col,blend(eyes,WHITE,.48),sm((1.18-d)*4.));}
  base=blend(base,trim,marking(p,a));if(abs(p.z+.19)<.012)diffuse*=.55;
 }else if(finish==EAR){if(p.z>0.&&sq(p.x)+sq(.26*(p.y+.16))<sq(max(.53-.41*p.y,0.))&&p.y>-.66){base=lining;diffuse*=.88-.2*p.y;spec*=.2;}
 }else if(finish==TOE){if(p.y<-.34){base=DARK;spec*=.12;}
 }else if(finish==DISC){float r=sq(p.y)+sq(p.z);if(r>.69)diffuse*=.67;if(r<.095){base=DARK;spec*=.14;}if(r<.061&&abs(p.y-p.z)>.05)base=vec3(139.,132.,124.);if(abs(r-.45)<.025)diffuse*=.67;
 }else if(finish==TUBE)spec*=.78;
 else if(finish==ARMOR){base=blend(base,trim,marking(p,0.));if(abs(p.y+.59)<.037){diffuse*=.49;spec*=.15;}
 }else if(finish==WAIST){if(kind.x==HALVES&&p.x>0.)base=trim*.8;if(abs(p.z)<.15)base=DARK;if(abs(abs(p.z)-.18)<.03)base=trim;
 }else if(finish==HIP)base=blend(base,trim,marking(p,0.));
 else if(finish==CHEST){base=blend(base,trim,marking(p,0.));if(p.z>.65){float d=sq(sq(p.x/.31))+sq(sq((p.y-.095)/.146));base=blend(base,glow,.34/(1.+d*.25));if(d<1.6)base=blend(base*.28,glow,.47);if(d<.83)return blend(glow,WHITE,.24);}
 }else if(finish==LIGHT)return base;
 if(finish!=TUBE&&finish!=PANEL){if(kind.y==1)spec*=.12;if(kind.y==2){float sky=2.*facing*n.y-eye.y,b=sm((sky+.15)*3.)*sm((.80-sky)*3.);diffuse=diffuse*.62+b*.42;return base*diffuse+blend(base,WHITE,.55)*(spec*.016+b*.10)+outline;}}
 return base*diffuse+vec3(1.,.94,.87)*spec+outline;}
${FOG}
void main(){vec3 p=vp_,g=vg;if(finish!=EAR&&finish!=TUBE&&finish!=PANEL&&!(finish==TOE&&p.y<-.49)){p=normalize(p);g=p;}
 vec3 n=normalize(sides[0]*(g.x/dot(sides[0],sides[0]))+sides[1]*(g.y/dot(sides[1],sides[1]))+sides[2]*(g.z/dot(sides[2],sides[2])));
 vec3 c=colour(p,n,normalize(eyeAt-vw));c*=.78+.22*sm(vcat.y*5.);if(finish==CHEST)c*=1.-.35*sm((p.y-.33)*1.5);o=vec4(fog(clamp(c/255.,0.,1.),vw),1.);}`
