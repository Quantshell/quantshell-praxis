// The comb: upright, cells with a point at the top, one unit from side to side. x is right, y is up, z comes out. The rims are at z=0.
import {clamp} from './vec.js'
export const ROW=Math.sqrt(3)/2,WALL=.045,DEEP=1.18,IN=.5-WALL
export const middle=(col,row)=>[col+(row&1?.5:0),-row*ROW]
const WAYS=[0,1,2,3,4,5].map(i=>[Math.cos(i*Math.PI/3),Math.sin(i*Math.PI/3)])
export {WAYS}
/// The cell under a point.
export function cellAt(x,y){let best=null,far=1e9;const r=Math.round(-y/ROW);for(const row of [r-1,r,r+1]){const col=Math.round(x-(row&1?.5:0)),m=middle(col,row),d=(m[0]-x)**2+(m[1]-y)**2;if(d<far){far=d;best=[col,row,m]}}return best}
/// The nearest place on a rim: bees walk on the rims, not over the holes.
export function rim(x,y){const [, ,m]=cellAt(x,y),px=x-m[0],py=y-m[1];let w=null,most=-1;for(const v of WAYS){const d=px*v[0]+py*v[1];if(d>most){most=d;w=v}}const k=.5-most;return [x+w[0]*k,y+w[1]*k,0]}
/// The nearest place on the inside wall of the cell with middle m.
export function wall(m,x,y,z){let px=x-m[0],py=y-m[1],most=1e-6,w=WAYS[0];for(const v of WAYS){const d=px*v[0]+py*v[1];if(d>most){most=d;w=v}}const k=IN/most;return {at:[m[0]+px*k,m[1]+py*k,clamp(z,-DEEP+.08,-.03)],up:[-w[0],-w[1],0]}}
const corner=(r,i)=>{const a=Math.PI/6+i*Math.PI/3;return [Math.cos(a)*r/ROW,Math.sin(a)*r/ROW]}
/// One cell, as flat faces: the outside, the rim with a soft edge, the walls and a floor with three slopes.
export function cellMesh(){const v=[],face=(...p)=>{const a=p[0],b=p[1],c=p[2],u=[b[0]-a[0],b[1]-a[1],b[2]-a[2]],w=[c[0]-a[0],c[1]-a[1],c[2]-a[2]],n=[u[1]*w[2]-u[2]*w[1],u[2]*w[0]-u[0]*w[2],u[0]*w[1]-u[1]*w[0]],l=Math.hypot(...n)||1;for(let i=2;i<p.length;i++)for(const q of [p[0],p[i-1],p[i]])v.push(...q,n[0]/l,n[1]/l,n[2]/l)}
 const rings=[[.4985,-DEEP-.14],[.4985,-.02],[.502,0],[.476,0],[IN,-.018],[IN-.012,-DEEP]]
 for(let i=0;i<6;i++){for(let j=0;j<rings.length-1;j++){const [r0,z0]=rings[j],[r1,z1]=rings[j+1];face([...corner(r0,i),z0],[...corner(r0,i+1),z0],[...corner(r1,i+1),z1],[...corner(r1,i),z1])}}
 const c=[0,0,-DEEP-.12];for(let i=0;i<6;i+=2)face(c,[...corner(IN-.012,i),-DEEP],[...corner(IN-.012,i+1),-DEEP],[...corner(IN-.012,i+2),-DEEP])
 return new Float32Array(v)}
/// A six-sided lid of radius 1, a little domed. It is both the filling and the cap.
export function lidMesh(){const v=[],at=(k,i)=>{const [x,y]=corner(IN-.004,i);return [x*k,y*k,.045*(1-k*k)]},push=(p,k)=>{v.push(...p,p[0]*.2,p[1]*.2,1)};const K=[0,.4,.75,1];for(let i=0;i<6;i++)for(let j=0;j<3;j++){const a=at(K[j],i),b=at(K[j+1],i),c=at(K[j+1],i+1),d=at(K[j],i+1);for(const p of [a,b,c])push(p);if(j)for(const p of [a,c,d])push(p)}return new Float32Array(v)}
