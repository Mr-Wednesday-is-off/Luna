/* Luna — 3D ground for the surface view.

   The ground around you is a real 3D mesh, built from the best height data for the spot (LOLA, SLDEM, or LROC stereo
   at Taurus-Littrow) and filled in below the data's resolution with generated craters, boulders and soil texture
   drawn from lunar statistics. Nothing finer than the data is real; everything coarser is.

   How it's put together
   - Eight nested square height maps centred on you (512 x 512 each, 6 cm spacing for the first, x4 per level, out to
     about 260 km). Each is baked on the GPU: the measured heights (sampled on the CPU from observer.js) smoothly
     interpolated, plus every generated crater and boulder big enough to show at that level's spacing.
   - Generated craters follow a power-law size distribution near equilibrium (cumulative N(>D) ~ 0.08 D^-2 per m^2,
     after Trask 1966), with fresh, sharp, bright-haloed bowls (depth ~0.19 D) and old, soft, shallow ones (~0.02 D).
     Younger craters bury older, smaller ones; ages compare as (fraction of lifetime) x D, since small craters erode
     away faster. Only craters smaller than about 2x the data spacing are invented; maria get fewer large ones.
   - Boulders cluster around fresh craters big enough to dig through the soil, and are sparse elsewhere.
   - A polar mesh (rings spaced geometrically) is displaced by the maps, with the Moon's curvature; it's drawn in a far
     and a near pass so both a pebble at your feet and a mountain 50 km away get depth precision.
   - Shading: lunar photometry (lunar-Lambert, McEwen 1991) with the opposition surge (the ground brightens around your
     own shadow), Earthshine, a little light bounced from sunlit ground, soft sun shadows marched across the height maps
     (the Sun is half a degree wide), and your own shadow. */
(function () {
'use strict';
const N = 512, LEVELS = 8, D0 = 0.0625, NAZ = 480, RSPLIT = 200, RMAX = 250000, Q = 1.03;
const half = k => D0 * Math.pow(4, k) * N / 2;
const BANDS = 14;   // crater bands: smallest diameter 0.0375 m x 2^b

const COMMON = `
uint pcg(uint v){uint s=v*747796405u+2891336453u;uint w=((s>>((s>>28u)+4u))^s)*277803737u;return (w>>22u)^w;}
uint h3(ivec2 c,uint b){return pcg(uint(c.x)^pcg(uint(c.y)^pcg(b)));}
float u01(inout uint s){s=pcg(s);return float(s)*(1.0/4294967296.0);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
  float a=float(pcg(uint(int(i.x))^pcg(uint(int(i.y)))))/4294967296.0,b=float(pcg(uint(int(i.x)+1)^pcg(uint(int(i.y)))))/4294967296.0;
  float c=float(pcg(uint(int(i.x))^pcg(uint(int(i.y)+1))))/4294967296.0,d=float(pcg(uint(int(i.x)+1)^pcg(uint(int(i.y)+1))))/4294967296.0;
  return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);}
`;

/* ---------- bake: measured heights + generated craters and boulders ---------- */
const BAKE_VS = `varying vec2 vU;void main(){vU=uv;gl_Position=vec4(position.xy,0.0,1.0);}`;
const BAKE_FS = `precision highp float;precision highp int;varying vec2 vU;
uniform sampler2D uData;uniform int uM;uniform float uHalf,uD;uniform vec2 uOff[${BANDS}];uniform vec2 uROff[6];
${COMMON}
vec4 fetchD(ivec2 p){p=clamp(p,ivec2(0),ivec2(uM-1));return texelFetch(uData,p,0);}
vec4 cubicRow(ivec2 p,float t){vec4 a=fetchD(p+ivec2(-1,0)),b=fetchD(p),c=fetchD(p+ivec2(1,0)),d=fetchD(p+ivec2(2,0));
  return b+0.5*t*(c-a+t*(2.0*a-5.0*b+4.0*c-d+t*(3.0*(b-c)+d-a)));}
vec4 dataAt(vec2 xz){vec2 g=(xz/(2.0*uHalf)+0.5)*float(uM)-0.5;ivec2 i=ivec2(floor(g));vec2 f=g-vec2(i);
  vec4 a=cubicRow(i+ivec2(0,-1),f.x),b=cubicRow(i,f.x),c=cubicRow(i+ivec2(0,1),f.x),d=cubicRow(i+ivec2(0,2),f.x);float t=f.y;
  return b+0.5*t*(c-a+t*(2.0*a-5.0*b+4.0*c-d+t*(3.0*(b-c)+d-a)));}
struct Cr{vec2 c;float R;float a;float t;float ph;};
void main(){
  vec2 xz=(vU-0.5)*2.0*uHalf;
  vec4 dat=dataAt(xz);float res=max(dat.z,5.0),Dmax=clamp(2.2*res,4.0,2500.0),mare=smoothstep(0.95,0.72,dat.y);
  float Dmin=3.0*uD;   // smallest crater this level can show
  float hp=0.0,al=1.0,coverT=1e9,coverW=0.0,block=0.0;
  for(int b=${BANDS - 1};b>=0;b--){
    float Db=0.0375*exp2(float(b));if(Db>Dmax||2.0*Db<Dmin)continue;
    float wb=smoothstep(Dmax,0.55*Dmax,Db)*smoothstep(Dmin*0.5,Dmin,2.0*Db);
    float pm=Db<10.0?0.53:0.53*mix(1.15,mix(1.0,0.35,smoothstep(40.0,400.0,Db)),mare);   // small craters saturate everywhere; maria have fewer big ones
    float C=3.0*Db;vec2 g=(xz+uOff[b])/C;ivec2 gi=ivec2(floor(g));
    Cr L[9];int n=0;
    for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ivec2 c=gi+ivec2(i,j);uint s=h3(c,uint(b)*7919u+17u);
      if(u01(s)>pm)continue;vec2 ctr=(vec2(c)+vec2(u01(s),u01(s)))*C-uOff[b];float D=Db/sqrt(1.0-0.75*u01(s)),a=u01(s);
      if(length(xz-ctr)>1.5*D)continue;L[n]=Cr(ctr,0.5*D,a,a*D,u01(s)*6.2832);n++;}
    for(int i=1;i<9;i++){if(i>=n)break;Cr x=L[i];int j=i-1;while(j>=0&&L[j].t>x.t){L[j+1]=L[j];j--;}L[j+1]=x;}   // youngest first
    for(int i=0;i<9;i++){if(i>=n)break;Cr k=L[i];vec2 d=xz-k.c;float r=length(d),rho=r/k.R,D=2.0*k.R;
      float sup=coverW*smoothstep(coverT,coverT*1.04+1e-4,k.t),amp=wb*(1.0-sup);
      float f=exp(-5.0*k.a),dD=0.02+0.17*exp(-4.0*k.a),rim=(0.038*exp(-6.0*k.a)+0.003)*D;
      float an=atan(d.y,d.x),irr=1.0+0.22*f*sin(3.0*an+k.ph)*sin(5.0*an+2.0*k.ph);
      float hf=rho<1.0?dD*D*(rho*rho-1.0)+rim*irr:rim*irr*pow(rho,-3.0)*(1.0-smoothstep(2.2,3.0,rho));
      float x2=max(1.0-rho*rho,0.0),hd=-dD*D*x2*x2*1.3+rim*exp(-pow((rho-1.0)/0.32,2.0));
      hp+=amp*mix(hd,hf,smoothstep(0.15,0.7,f));
      al*=1.0+amp*0.55*f*f*(1.0-smoothstep(0.8,2.3,rho));
      float wIn=amp*(1.0-smoothstep(0.85,1.6,rho));if(wIn>0.3&&k.t<coverT){coverT=k.t;coverW=wIn;}
      if(D>15.0)block+=amp*f*f*(1.0-smoothstep(1.0,2.6,rho))*min(D/40.0,1.0);}
  }
  // gentle undulation at every scale the level can show (rms slope a few degrees, like real regolith)
  for(int o=0;o<10;o++){float lam=0.25*exp2(float(o)*1.5);if(lam>0.5*Dmax)break;if(lam<4.0*uD)continue;hp+=(vnoise(xz/lam+float(o)*17.3)-0.5)*0.03*lam;}
  // boulders: sparse everywhere, crowded around fresh craters that dug through the soil
  for(int rb=0;rb<5;rb++){float S=0.15*exp2(float(rb));if(S<2.5*uD)continue;
    float p=clamp(0.119/sqrt(S)*(1.0+18.0*block)*(rb>=3?0.25:1.0),0.0,0.8),C=6.0*S;vec2 g=(xz+uROff[rb])/C;ivec2 gi=ivec2(floor(g));
    for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ivec2 c=gi+ivec2(i,j);uint s=h3(c,uint(rb)*104729u+911u);if(u01(s)>p)continue;
      vec2 ctr=(vec2(c)+vec2(u01(s),u01(s)))*C-uROff[rb];float a=0.5*S*exp2(u01(s)),e=0.55+0.45*u01(s),th=u01(s)*3.1416,H=a*(0.45+0.4*u01(s));
      vec2 d=xz-ctr;d=vec2(cos(th)*d.x+sin(th)*d.y,-sin(th)*d.x+cos(th)*d.y);vec2 q=d/vec2(a,a*e);float kk=1.0-dot(q,q);if(kk<=0.0)continue;
      float an=atan(q.y,q.x),ph=u01(s)*6.2832,fac=0.78+0.22*abs(sin(2.5*an+ph))+0.08*sin(7.0*an+2.0*ph);
      hp+=H*pow(kk,0.28)*fac*(1.0-0.25*clamp(q.x*0.7+q.y*0.4,-1.0,1.0));al*=mix(1.0,1.25,smoothstep(0.0,0.08,kk));}}
  gl_FragColor=vec4(dat.x+hp,dat.y*clamp(al,0.6,2.2),0.0,1.0);}`;
// slopes from the baked heights, packed with height and albedo into one filterable half-float texture
const SLOPE_FS = `precision highp float;varying vec2 vU;uniform sampler2D uH;uniform float uD;
void main(){ivec2 p=ivec2(vU*${N}.0);ivec2 m=ivec2(${N - 1});vec4 c=texelFetch(uH,p,0);
  float l=texelFetch(uH,clamp(p-ivec2(1,0),ivec2(0),m),0).x,r=texelFetch(uH,clamp(p+ivec2(1,0),ivec2(0),m),0).x;
  float u=texelFetch(uH,clamp(p-ivec2(0,1),ivec2(0),m),0).x,d=texelFetch(uH,clamp(p+ivec2(0,1),ivec2(0),m),0).x;
  gl_FragColor=vec4(c.x,(r-l)/(2.0*uD),(d-u)/(2.0*uD),c.y);}`;

/* ---------- render ---------- */
const GROUND_COMMON = `
uniform sampler2D T0,T1,T2,T3,T4,T5,T6,T7;uniform float uHalf[${LEVELS}];uniform float uEye,uR0;
vec4 levTex(int k,vec2 uv){if(k==0)return textureLod(T0,uv,0.0);if(k==1)return textureLod(T1,uv,0.0);if(k==2)return textureLod(T2,uv,0.0);if(k==3)return textureLod(T3,uv,0.0);
  if(k==4)return textureLod(T4,uv,0.0);if(k==5)return textureLod(T5,uv,0.0);if(k==6)return textureLod(T6,uv,0.0);return textureLod(T7,uv,0.0);}
int levFor(vec2 xz){float m=max(abs(xz.x),abs(xz.y));for(int k=0;k<${LEVELS - 1};k++)if(m<0.93*uHalf[k])return k;return ${LEVELS - 1};}
// height (relative to the ground under you), slopes and albedo, blended across level edges
vec4 terr(vec2 xz){float m=max(abs(xz.x),abs(xz.y));int k=levFor(xz);vec4 a=levTex(k,xz/(2.0*uHalf[k])+0.5);
  if(k<${LEVELS - 1}){float t=smoothstep(0.7,0.93,m/uHalf[k]);if(t>0.0)a=mix(a,levTex(k+1,xz/(2.0*uHalf[k+1])+0.5),t);}return a;}
float hFast(vec2 xz){int k=levFor(xz);return levTex(k,xz/(2.0*uHalf[k])+0.5).x;}
// drop of the ground below your tangent plane at distance s (exact, no cancellation)
float dropAt(float s,float h){float q=sin(s/(2.0*uR0));return 2.0*(uR0+h)*q*q;}
`;
const GROUND_VS = `precision highp float;precision highp int;attribute vec2 pol;varying vec3 vP;varying vec2 vXZ;varying float vS;
${GROUND_COMMON}
void main(){float r=pol.x,a=pol.y;vec2 xz=r*vec2(sin(a),-cos(a));float h=terr(xz).x;
  float sc=r>1.0?(uR0+h)*sin(r/uR0)/r:1.0;   // ground distance -> straight-line horizontal distance on a curved Moon
  vec3 p=vec3(xz.x*sc,h-uEye-dropAt(r,h),xz.y*sc);vP=p;vXZ=xz;vS=r;
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.0);}`;
const GROUND_FS = `precision highp float;precision highp int;varying vec3 vP;varying vec2 vXZ;varying float vS;
uniform vec3 sunL,earthL;uniform float sunVis,earthLit,uK,uKe,uSteps,uMe,uFill;uniform vec2 uDOff[6];uniform vec2 uROffF[4];
${GROUND_COMMON}
${COMMON}
// fine detail below the first height map's spacing: tiny craters, pebbles and grain, as analytic slopes (no geometry)
float bakeW(float Db,float dmin){return smoothstep(dmin*0.5,dmin,2.0*Db);}
vec3 detail(vec2 xz,float fw){vec3 g=vec3(0.0);if(fw>0.25)return g;
  float m=max(abs(xz.x),abs(xz.y));int k=levFor(xz);float tb=k<${LEVELS - 1}?smoothstep(0.7,0.93,m/uHalf[k]):0.0;
  float dk=3.0*${D0}*pow(4.0,float(k)),dk1=dk*4.0,rk=2.5*${D0}*pow(4.0,float(k)),rk1=rk*4.0;
  for(int b=0;b<6;b++){float Db=0.0375*exp2(float(b)),w=smoothstep(2.0*fw,5.0*fw,Db)*(1.0-mix(bakeW(Db,dk),bakeW(Db,dk1),tb));if(w<0.01)continue;float C=3.0*Db;vec2 gg=(xz+uDOff[b])/C;ivec2 gi=ivec2(floor(gg));
    for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ivec2 c=gi+ivec2(i,j);uint s=h3(c,uint(b)*7919u+17u);if(u01(s)>0.53)continue;
      vec2 ctr=(vec2(c)+vec2(u01(s),u01(s)))*C-uDOff[b];float D=Db/sqrt(1.0-0.75*u01(s)),a=u01(s),R=0.5*D;vec2 d=xz-ctr;float r=length(d),rho=r/R;if(rho>3.0||r<1e-5)continue;
      float f=exp(-5.0*a),dD=0.02+0.17*exp(-4.0*a),rim=(0.038*exp(-6.0*a)+0.003)*D;
      float dh=rho<1.0?2.0*dD*D*rho/R:-3.0*rim*pow(rho,-4.0)/R*(1.0-smoothstep(2.2,3.0,rho));
      g.xy+=w*mix(0.45,1.0,smoothstep(0.15,0.7,f))*dh*d/r;g.z+=w*0.55*f*f*(1.0-smoothstep(0.8,2.3,rho));}}
  // boulder bands 0-3 exactly as baked (same seeds), wherever the active map is too coarse for them; then pebbles
  for(int rb=0;rb<6;rb++){bool peb=rb>=4;float S=peb?0.04*exp2(float(rb-4)):0.15*exp2(float(rb));
    float w=smoothstep(2.0*fw,5.0*fw,S)*(peb?1.0:1.0-mix(step(rk,S),step(rk1,S),tb));if(w<0.01)continue;
    float p=peb?0.3:0.119/sqrt(S)*(rb>=3?0.25:1.0);float C=6.0*S;vec2 off=peb?uDOff[clamp(rb-4,0,5)]:uROffF[min(rb,3)];vec2 gg=(xz+off)/C;ivec2 gi=ivec2(floor(gg));
    for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ivec2 c=gi+ivec2(i,j);uint s=h3(c,peb?uint(rb)*7741u+3u:uint(rb)*104729u+911u);if(u01(s)>p)continue;
      vec2 ctr=(vec2(c)+vec2(u01(s),u01(s)))*C-off;float a=0.5*S*exp2(u01(s)),e=0.55+0.45*u01(s),th=u01(s)*3.1416,H=a*(0.45+0.4*u01(s));
      vec2 d0=xz-ctr,d=vec2(cos(th)*d0.x+sin(th)*d0.y,-sin(th)*d0.x+cos(th)*d0.y);vec2 q=d/vec2(a,a*e);float kk=1.0-dot(q,q);if(kk<=0.002)continue;
      vec2 dq=-2.0*q/vec2(a,a*e);float dhk=H*0.28*pow(kk,-0.72);vec2 gl=dhk*dq;gl=vec2(cos(th)*gl.x-sin(th)*gl.y,sin(th)*gl.x+cos(th)*gl.y);
      g.xy+=w*clamp(gl,-4.0,4.0);g.z+=w*0.22;}}
  float wg=1.0-smoothstep(0.004,0.02,fw);if(wg>0.0){vec2 p=xz*60.0;float e=0.02;
    g.xy+=wg*0.18*vec2(vnoise(p+vec2(e,0.0))-vnoise(p-vec2(e,0.0)),vnoise(p+vec2(0.0,e))-vnoise(p-vec2(0.0,e)))/(2.0*e)/60.0*6.0;}
  return g;}
float D0F(float s){return ${D0}*pow(4.0,float(levFor(vec2(s*0.75,0.0))));}
// soft sun shadow: march toward the Sun across the height maps, keeping the steepest terrain angle seen
float sunShadow(vec3 P,vec2 xz,float hP,float s){vec3 L=sunL;float lh=length(L.xz);if(L.y<-0.05-s/uR0)return 0.0;vec2 dir=L.xz/max(lh,1e-6);float tanS=L.y/max(lh,1e-6);
  // start from the height map's own surface (not the interpolated mesh), a couple of texels out, with a small lift
  float tx=D0F(s),t=2.5*tx,best=-1e9,y0=hP-uEye-dropAt(s,hP)+0.35*tx+0.0002*s;
  P=vec3(xz.x,0.0,xz.y);
  for(int i=0;i<64;i++){if(float(i)>=uSteps)break;vec2 q=P.xz+dir*t;float sq=length(q);float hq=hFast(q);float yq=hq-uEye-dropAt(sq,hq);
    best=max(best,(yq-y0)/t);t*=1.33;if(t>3.0e5)break;}
  float aS=atan(tanS),aT=atan(best);return smoothstep(-0.0047,0.0047,aS-aT);}
// your own shadow: a suited astronaut (Apollo A7L proportions, about 1.85 m to the top of the helmet) standing where you
// are and facing the way you look. Distance functions for legs, boots, arms, gloves, torso, backpack and helmet are
// marched along the ray toward the Sun; the penumbra widens with distance as the Sun's half-degree disc dictates.
float sdCap(vec3 p,vec3 a,vec3 b,float r){vec3 pa=p-a,ba=b-a;float h=clamp(dot(pa,ba)/dot(ba,ba),0.0,1.0);return length(pa-ba*h)-r;}
float sdBox(vec3 p,vec3 c,vec3 he,float rr){vec3 q=abs(p-c)-he+rr;return length(max(q,0.0))+min(max(q.x,max(q.y,q.z)),0.0)-rr;}
float meSDF(vec3 p){   // body frame: x to your right, y up from your feet, z the way you face
  float d=sdCap(p,vec3(0.13,0.12,0.0),vec3(0.12,0.86,0.0),0.105);                       // legs
  d=min(d,sdCap(p,vec3(-0.13,0.12,0.0),vec3(-0.12,0.86,0.0),0.105));
  d=min(d,sdBox(p,vec3(0.13,0.06,0.05),vec3(0.07,0.06,0.15),0.03));                      // boots
  d=min(d,sdBox(p,vec3(-0.13,0.06,0.05),vec3(0.07,0.06,0.15),0.03));
  d=min(d,sdBox(p,vec3(0.0,1.13,0.0),vec3(0.24,0.33,0.15),0.08));                        // torso
  d=min(d,sdBox(p,vec3(0.0,1.22,-0.28),vec3(0.23,0.34,0.11),0.03));                      // life-support backpack
  d=min(d,sdBox(p,vec3(0.0,1.62,-0.27),vec3(0.17,0.07,0.09),0.03));                      // its oxygen purge unit on top
  d=min(d,sdCap(p,vec3(0.33,1.38,0.0),vec3(0.37,0.95,0.07),0.075));                      // arms, a hand's width from the body
  d=min(d,sdCap(p,vec3(-0.33,1.38,0.0),vec3(-0.37,0.95,0.07),0.075));
  d=min(d,length(p-vec3(0.38,0.86,0.09))-0.07);d=min(d,length(p-vec3(-0.38,0.86,0.09))-0.07);   // gloves
  d=min(d,length(p-vec3(0.0,1.66,0.03))-0.19);                                            // helmet
  return d;}
uniform vec2 uFace;
float meShadow(vec3 P,vec3 L){if(L.y<=0.01)return 1.0;
  vec2 f=normalize(uFace),rt=vec2(-f.y,f.x);
  vec3 o=vec3(dot(P.xz,rt),P.y+1.7,dot(P.xz,f)),d=normalize(vec3(dot(L.xz,rt),L.y,dot(L.xz,f)));
  // only march the stretch of the ray that passes over the figure (within 0.75 m horizontally, below 2 m)
  float t0=0.0,t1=(2.0-o.y)/d.y;vec2 oh=o.xz,dh=d.xz;float A=dot(dh,dh),B=dot(oh,dh),C=dot(oh,oh)-0.5625;
  if(A>1e-8){float disc=B*B-A*C;if(disc<0.0)return 1.0;float sq=sqrt(disc);t0=max(t0,(-B-sq)/A);t1=min(t1,(-B+sq)/A);}
  else if(C>0.0)return 1.0;
  if(t1<=t0)return 1.0;
  float res=1.0,t=t0;
  for(int i=0;i<40;i++){float h=meSDF(o+d*t),w=0.0047*t+0.004;res=min(res,smoothstep(-w,w,h));if(res<0.01||t>t1)break;t+=max(h*0.8,0.008);}
  return res;}
void main(){vec3 P=vP;float s=vS;vec2 xz=vXZ;vec3 V=normalize(-P);
  vec4 T=terr(xz);   // (height, dh/dx, dh/dz, albedo)
  float fw=length(fwidth(xz));vec3 dg=s<120.0?detail(xz,fw):vec3(0.0);
  vec3 n=normalize(vec3(-(T.y+dg.x),1.0,-(T.z+dg.y)));
  vec2 u=s>1.0?xz/s:vec2(0.0);float be=s/uR0;n=normalize(n+n.y*vec3(u.x*sin(be),cos(be)-1.0,u.y*sin(be)));   // the ground tilts away with the Moon's curvature
  float alb=T.w*(1.0+dg.z);
  // lunar photometry: lunar-Lambert with phase-dependent limb darkening, plus the opposition surge
  float mu0=dot(n,sunL),mu=max(dot(n,V),0.02),ca=clamp(dot(sunL,V),-1.0,1.0),al=acos(ca),ad=degrees(al);
  float Lp=clamp(1.0-0.019*ad+0.000242*ad*ad-0.00000146*ad*ad*ad,0.0,1.0);
  float f=mu0>0.0?2.0*Lp*mu0/(mu0+mu)+(1.0-Lp)*mu0:0.0;
  float B=1.0+0.6/(1.0+tan(0.5*al)/0.06),ph=exp(-0.6*al);
  float sh=f>0.0?sunShadow(P,xz,T.x,s):0.0;if(uMe>0.5&&s<60.0)sh*=meShadow(P,sunL);
  float sunUp=smoothstep(-1.0,3.0,degrees(asin(clamp(sunL.y,-1.0,1.0))))*sunVis;
  vec3 col=vec3(0.95,0.93,0.9)*alb*(f*B*ph*sh*sunVis*uK+uFill*sunUp*max(n.y,0.0));
  float mue=dot(n,earthL);col+=vec3(0.55,0.65,0.85)*alb*earthLit*max(mue,0.0)*uKe;
  col+=vec3(0.0011,0.0012,0.0015);
  col=1.0-exp(-col*2.2);gl_FragColor=vec4(pow(col,vec3(1.0/2.2)),1.0);}`;

function supported(renderer) {
  try { const gl = renderer.getContext(); return !!(renderer.capabilities.isWebGL2 && (renderer.extensions.has('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_float'))); } catch (_) { return false; }
}
function ringMesh(r0, r1, withCentre) {
  const rs = []; if (withCentre) rs.push(0, 0.12); for (let r = Math.max(r0, 0.25); ; r *= Q) { rs.push(Math.min(r, r1)); if (r >= r1) break; }
  const pol = new Float32Array(rs.length * NAZ * 2), idx = [];
  for (let i = 0; i < rs.length; i++) for (let j = 0; j < NAZ; j++) pol.set([rs[i], j / NAZ * 2 * Math.PI], (i * NAZ + j) * 2);
  for (let i = 0; i < rs.length - 1; i++) for (let j = 0; j < NAZ; j++) { const a = i * NAZ + j, b = i * NAZ + (j + 1) % NAZ, c = a + NAZ, d = b + NAZ; idx.push(a, b, c, b, d, c); }   // counter-clockwise seen from above
  const g = new THREE.BufferGeometry(); g.setAttribute('pol', new THREE.BufferAttribute(pol, 2)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), r1 * 2); return g;
}
function create(renderer) {
  const lev = []; for (let k = 0; k < LEVELS; k++) lev.push(new THREE.WebGLRenderTarget(N, N, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping }));
  const tmp = new THREE.WebGLRenderTarget(N, N, { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, generateMipmaps: false });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), qs = new THREE.Scene(); quad.frustumCulled = false; qs.add(quad);
  const qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const bake = new THREE.ShaderMaterial({ vertexShader: BAKE_VS, fragmentShader: BAKE_FS, depthTest: false, depthWrite: false,
    uniforms: { uData: { value: null }, uM: { value: 64 }, uHalf: { value: 1 }, uD: { value: D0 }, uOff: { value: Array.from({ length: BANDS }, () => new THREE.Vector2()) }, uROff: { value: Array.from({ length: 6 }, () => new THREE.Vector2()) } } });
  const slope = new THREE.ShaderMaterial({ vertexShader: BAKE_VS, fragmentShader: SLOPE_FS, depthTest: false, depthWrite: false, uniforms: { uH: { value: tmp.texture }, uD: { value: D0 } } });
  const U = { uHalf: { value: Array.from({ length: LEVELS }, (_, k) => half(k)) }, uEye: { value: 1.7 }, uR0: { value: 1737400 },
    sunL: { value: new THREE.Vector3(0, 1, 0) }, earthL: { value: new THREE.Vector3(0, 1, 0) }, sunVis: { value: 1 }, earthLit: { value: 0 },
    uK: { value: 0.25 }, uKe: { value: 0.03 }, uSteps: { value: 48 }, uMe: { value: 1 }, uFace: { value: new THREE.Vector2(0, -1) }, uFill: { value: 0.012 }, uDOff: { value: Array.from({ length: 6 }, () => new THREE.Vector2()) },
    uROffF: { value: Array.from({ length: 4 }, () => new THREE.Vector2()) } };
  for (let k = 0; k < LEVELS; k++) U['T' + k] = { value: lev[k].texture };
  const mat = new THREE.ShaderMaterial({ vertexShader: GROUND_VS, fragmentShader: GROUND_FS, uniforms: U, depthTest: true, depthWrite: true, side: THREE.FrontSide });
  mat.extensions = { derivatives: true };
  const near = new THREE.Mesh(ringMesh(0, RSPLIT, true), mat), far = new THREE.Mesh(ringMesh(RSPLIT, RMAX, false), mat);
  near.frustumCulled = far.frustumCulled = false;
  const sNear = new THREE.Scene(), sFar = new THREE.Scene(); sNear.add(near); sFar.add(far);
  const cNear = new THREE.PerspectiveCamera(70, 1, 0.04, RSPLIT * 2.2), cFar = new THREE.PerspectiveCamera(70, 1, RSPLIT * 0.3, RMAX * 1.5);
  return { renderer, lev, tmp, quad, qs, qc, bake, slope, U, mat, sNear, sFar, cNear, cFar, ready: false, dataTex: [] };
}
/* opts.sample(x, z) -> [height relative to the ground under you (m), albedo factor, data spacing (m)];
   opts.offset = [east, north] of your spot in metres (for steady generated detail); opts.R0 = Moon radius + ground height. */
async function bakeAll(G, opts) {
  G.ready = false; const r = G.renderer, U = G.U; U.uR0.value = opts.R0; U.uEye.value = opts.eye || 1.7;
  const mod = (a, m) => ((a % m) + m) % m, E = opts.offset[0], Nn = opts.offset[1];
  const offs = (base, n, cellOf) => Array.from({ length: n }, (_, b) => { const C = cellOf(b), P = C * 65536; return new THREE.Vector2(mod(E, P), mod(-Nn, P)); });
  const cOff = offs(0, BANDS, b => 3 * 0.0375 * Math.pow(2, b)), rOff = offs(0, 6, b => 6 * 0.15 * Math.pow(2, b));
  G.bake.uniforms.uOff.value = cOff; G.bake.uniforms.uROff.value = rOff;
  // fragment detail: crater bands 0-5 and boulder bands 0-3 share the bake's offsets (pebbles reuse two of them with their own seeds)
  U.uDOff.value = cOff.slice(0, 6); U.uROffF.value = rOff.slice(0, 4);
  const Ms = [32, 48, 64, 128, 160, 192, 224, 192];
  const prevT = r.getRenderTarget(), prevAuto = r.autoClear; let tCPU = 0, tGPU = 0;
  try { for (let k = 0; k < LEVELS; k++) {
    const M = Ms[k], hk = half(k), arr = new Float32Array(M * M * 4); let tc = performance.now();
    for (let j = 0; j < M; j++) {
      for (let i = 0; i < M; i++) { const x = ((i + 0.5) / M * 2 - 1) * hk, z = ((j + 0.5) / M * 2 - 1) * hk, v = opts.sample(x, z); arr.set([v[0], v[1], v[2], 0], (j * M + i) * 4); }
      if (performance.now() - tc > 30) { tCPU += performance.now() - tc; await new Promise(res => setTimeout(res, 0)); if (opts.cancelled && opts.cancelled()) return false; tc = performance.now(); }
    }
    tCPU += performance.now() - tc; const tg = performance.now();
    if (G.dataTex[k]) G.dataTex[k].dispose();
    const dt = new THREE.DataTexture(arr, M, M, THREE.RGBAFormat, THREE.FloatType); dt.minFilter = dt.magFilter = THREE.NearestFilter; dt.needsUpdate = true; G.dataTex[k] = dt;
    const bu = G.bake.uniforms; bu.uData.value = dt; bu.uM.value = M; bu.uHalf.value = hk; bu.uD.value = D0 * Math.pow(4, k);
    G.quad.material = G.bake; r.setRenderTarget(G.tmp); r.render(G.qs, G.qc);
    if (k === 0) {   // the generated relief changes the height under your feet: stand on the baked surface, not the measured one
      const px = new Float32Array(16); r.readRenderTargetPixels(G.tmp, N / 2 - 1, N / 2 - 1, 2, 2, px);
      G.hCentre = (px[0] + px[4] + px[8] + px[12]) / 4; U.uEye.value = (opts.eye || 1.7) + (Number.isFinite(G.hCentre) ? G.hCentre : 0);
    }
    G.slope.uniforms.uD.value = D0 * Math.pow(4, k); G.quad.material = G.slope; r.setRenderTarget(G.lev[k]); r.render(G.qs, G.qc);
    tGPU += performance.now() - tg; r.setRenderTarget(prevT); r.autoClear = prevAuto;
  }
  G.timing = { cpu: Math.round(tCPU), gpu: Math.round(tGPU) };
  } finally { r.setRenderTarget(prevT); r.autoClear = prevAuto; }   // never leave the renderer pointed at a bake target
  G.ready = true; return true;
}
function frame(G, s) {   // per-frame lighting: sun and Earth directions in scene coordinates, eclipse and earthshine
  const U = G.U; U.sunL.value.copy(s.sunL); U.earthL.value.copy(s.earthL); U.sunVis.value = s.sunVis; U.earthLit.value = s.earthLit;
  if (s.steps) U.uSteps.value = s.steps; if (s.me != null) U.uMe.value = s.me ? 1 : 0; if (s.face) U.uFace.value.set(s.face[0], s.face[1]);
}
function render(G, r, cam) {   // draw after the sky: far ground, then (with fresh depth) near ground
  for (const c of [G.cFar, G.cNear]) { c.fov = cam.fov; c.aspect = cam.aspect; c.position.copy(cam.position); c.quaternion.copy(cam.quaternion); c.updateProjectionMatrix(); c.updateMatrixWorld(); }
  const auto = r.autoClear; r.autoClear = false;
  r.clearDepth(); r.render(G.sFar, G.cFar); r.clearDepth(); r.render(G.sNear, G.cNear);
  r.autoClear = auto;
}
function dispose(G) { G.lev.forEach(t => t.dispose()); G.tmp.dispose(); G.dataTex.forEach(t => t && t.dispose()); }
window.LunaGround = { supported, create, bake: bakeAll, frame, render, dispose, half, LEVELS };
})();
