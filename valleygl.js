/* Luna, Expeditions: the Taurus-Littrow flight and valley views drawn on the graphics chip (WebGL 2 via three.js).
   Same terrain (the seven nested grids in expedition/range0-6.png) and the same camera path as valley.js, which stays
   as the fallback when WebGL 2 is missing. What changes:
   - Shape: a mesh of about a million points fanned out from the camera across the view, so ridgelines get on-screen
     detail everywhere. Each grid is used where its spacing suits the on-screen size, and neighbouring grids are
     blended rather than switched. The Moon's curvature is exact (the grids are an orthographic map around Challenger).
   - Light: the Sun's real direction over Taurus-Littrow at landing and during each moonwalk (Astronomy Engine),
     lunar-soil photometry as in the surface view (lunar-Lambert, McEwen 1991, with the opposition surge), and terrain
     shadows traced on the graphics chip whenever the Sun changes. The grids' blue channel is computed shading, so it
     is not used here.
   - Surface brightness: the lab's colour map times the LRO WAC (400 m) and NAC (14 m) brightness ratios, as in the
     surface view, plus faint generated grain below a metre.
   - The lunar module, rover, experiments and flag are lit 3D models that cast shadows.
   Coordinates: x east, y south, z up, in metres, on the tangent plane at Challenger (as in valley.js). */
window.ValleyGL = function (canvas) {
  'use strict';
  if (!window.THREE || !window.Valley) return null;
  let gl;
  try { gl = document.createElement('canvas').getContext('webgl2'); } catch (_) { gl = null; }
  if (!gl) return null;
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  try { return build(canvas); }
  catch (e) {
    console.warn('Expeditions: GPU renderer unavailable, using the CPU renderer.', e);
    // the canvas now holds a WebGL context, so hand the CPU renderer a fresh copy of it
    const fresh = canvas.cloneNode(false); canvas.replaceWith(fresh); return null;
  }
};

function build(canvas) {
  const T = THREE, spare = document.createElement('canvas');
  spare.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;z-index:-2;pointer-events:none';
  const cpu = Valley(spare);   // shared decoding, path and sampling; also the fallback if the GPU shaders fail
  let mode = 'gpu';
  const STEPS = [2200, 320, 46, 12.5, 5, 0.5, 0.06], NL = 7, R = 1737400, LAT0 = 20.19091, LON0 = 30.77168;
  // The Sun over Challenger in local x east, y south, z up, from Astronomy Engine (IAU lunar rotation model).
  const LIGHTS = [
    { id: 'landing', label: 'Landing', when: '11 Dec 1972, 19:55 UTC', ms: Date.UTC(1972, 11, 11, 19, 54, 57), el: 13.4, sun: [0.96791, 0.09917, 0.23089] },
    { id: 'eva1', label: 'Moonwalk 1', when: '12 Dec 1972, 03:30 UTC', ms: Date.UTC(1972, 11, 12, 3, 30), el: 16.9, sun: [0.94891, 0.12124, 0.29134] },
    { id: 'eva2', label: 'Moonwalk 2', when: '13 Dec 1972, 03:16 UTC', ms: Date.UTC(1972, 11, 13, 3, 16), el: 28.1, sun: [0.86221, 0.18676, 0.47086] },
    { id: 'eva3', label: 'Moonwalk 3', when: '14 Dec 1972, 02:02 UTC', ms: Date.UTC(1972, 11, 14, 2, 2), el: 38.6, sun: [0.74356, 0.24229, 0.62323] }];
  let light = LIGHTS[0];

  const ctx = canvas.getContext('webgl2', { antialias: true, alpha: false, depth: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
  if (!ctx) throw Error('no webgl2');
  const renderer = new T.WebGLRenderer({ canvas, context: ctx, antialias: true, logarithmicDepthBuffer: true });
  renderer.setClearColor(0x000000, 1);
  renderer.debug.checkShaderErrors = true;
  const floatLinear = !!ctx.getExtension('OES_texture_float_linear');

  /* ---------------- shared GLSL ---------------- */
  const unroll = (body) => [6, 5, 4, 3, 2, 1, 0].map(i => body.replace(/@/g, i)).join('');
  const LEVELS = `
uniform sampler2D hT0,hT1,hT2,hT3,hT4,hT5,hT6;
uniform float uStp[7],uN[7],uOff[7],uSpan[7],uFadeK[7];
const float RM=1737400.0;
float dropAt(vec2 p){float r2=dot(p,p);return r2/(RM+sqrt(max(RM*RM-r2,0.0)));}
vec2 hUv(int i,vec2 p){return (p/uStp[i]+0.5*uN[i]+0.5)/uN[i];}
float cover(int i,float rad){if(i==0)return 1.0;float v=clamp((uSpan[i]-rad)*uFadeK[i]/uSpan[i],0.0,1.0);return v*v*(3.0-2.0*v);}
float allow(int i,float fp){if(i==0)return 1.0;return clamp(log2(uStp[i]/fp)+1.0,0.0,1.0);}
float hAt(sampler2D t,int i,vec2 p,float fp){return textureLod(t,hUv(i,p),max(log2(fp/uStp[i]),0.0)).r+uOff[i];}
float heightAt(vec2 p,float fp){float h=0.0,w=1.0,rad=max(abs(p.x),abs(p.y)),m;
  ${unroll('if(w>0.002){m=cover(@,rad)*allow(@,fp);if(m>0.0){h+=w*m*hAt(hT@,@,p,fp);w*=1.0-m;}}')}return h/(1.0-w);}   // renormalise: heights are ~2.6 km, so a dropped 0.1% is metres
vec2 gAt(sampler2D t,int i,vec2 p,float fp){float e=max(uStp[i],fp*0.5),l=max(log2(fp/uStp[i]),0.0);
  vec2 ex=vec2(e/uStp[i]/uN[i],0.0),ey=vec2(0.0,ex.x),u=hUv(i,p);
  return vec2(textureLod(t,u+ex,l).r-textureLod(t,u-ex,l).r,textureLod(t,u+ey,l).r-textureLod(t,u-ey,l).r)/(2.0*e);}
vec2 gradAt(vec2 p,float fp){vec2 g=vec2(0.0);float w=1.0,rad=max(abs(p.x),abs(p.y)),m;
  ${unroll('if(w>0.002){m=cover(@,rad)*allow(@,fp);if(m>0.0){g+=w*m*gAt(hT@,@,p,fp);w*=1.0-m;}}')}return g/(1.0-w);}
`;

  /* Shadows cast by the models: a sun's-eye depth map 90 m across around the nearest model (9 cm texels), and when the
     camera is near Challenger a second one 13 m across around it alone (1.3 cm texels), so the ladder, struts and
     antennas shadow the stage and the ground crisply. Each lookup steps a texel and a half off the surface toward
     the Sun (normal offset), so surfaces do not shadow themselves. Outside the fine map's box the coarse one is used. */
  const SHADOW_GLSL = `uniform float uModelShOn,uFineOn;uniform sampler2D uModelSh,uFineSh;uniform mat4 uModelMat,uFineMat;uniform vec4 uShParm;
float pcf(sampler2D t,mat4 M,vec3 p,float bias){vec4 q=M*vec4(p,1.0);vec3 s=q.xyz*0.5+0.5;
  if(any(lessThan(s,vec3(0.0)))||any(greaterThan(s,vec3(1.0))))return -1.0;
  float v=0.0;for(int j=-1;j<=1;j++)for(int k=-1;k<=1;k++)v+=step(s.z-bias,texture(t,s.xy+vec2(j,k)/1024.0).r);return v/9.0;}
float modelShadowAt(vec3 p,vec3 off){float f=-1.0;
  if(uFineOn>0.5)f=pcf(uFineSh,uFineMat,p+off*uShParm.y*1.5,uShParm.w);
  if(f<0.0&&uModelShOn>0.5)f=pcf(uModelSh,uModelMat,p+off*uShParm.x*1.5,uShParm.z);
  return f<0.0?1.0:f;}`;

  /* ---------------- terrain material ---------------- */
  const terrainU = {
    hT0: { value: null }, hT1: { value: null }, hT2: { value: null }, hT3: { value: null }, hT4: { value: null }, hT5: { value: null }, hT6: { value: null },
    uStp: { value: STEPS.slice() }, uN: { value: new Array(NL).fill(1024) }, uOff: { value: new Array(NL).fill(0) }, uSpan: { value: new Array(NL).fill(1) },
    uFadeK: { value: [8, 8, 8, 8, 8, 2.6, 2.6] },
    uCam: { value: new T.Vector3() }, uCamH: { value: 0 }, uYaw: { value: 0 }, uAz: { value: new T.Vector2(-1, 1) }, uR: { value: new T.Vector2(1, 1000) }, uFpK: { value: new T.Vector2(0.01, 0.01) },
    uSun: { value: new T.Vector3(...light.sun) }, uK: { value: 0.25 }, uFill: { value: 0.012 },
    uShadow: { value: null }, uSRect: { value: Array.from({ length: NL }, () => new T.Vector4()) }, uShadowOn: { value: 0 },
    uCol: { value: null }, uColBox: { value: new T.Vector4(-20, 60, -14, 76) }, uWac: { value: null }, uWacBox: { value: new T.Vector4(17.5, 23, 28, 33.5) },
    uNac: { value: null }, uNacBox: { value: new T.Vector4(19.3906673, 21.3033847, 29.905747, 31.6578316) }, uAlbOn: { value: 0 },
    uModelSh: { value: null }, uModelMat: { value: new T.Matrix4() }, uModelShOn: { value: 0 }, uDebug: { value: 0 }, uRelief: { value: 1 },
    uFineSh: { value: null }, uFineMat: { value: new T.Matrix4() }, uFineOn: { value: 0 }, uShParm: { value: new T.Vector4(0.088, 0.0127, 0.0015, 0.0012) },
  };
  const terrainMat = new T.ShaderMaterial({
    uniforms: terrainU,
    vertexShader: `#include <common>
#include <logdepthbuf_pars_vertex>
${LEVELS}
uniform vec3 uCam;uniform float uYaw,uCamH;uniform vec2 uAz,uR,uFpK;
out vec3 vRel;out vec2 vXY;
void main(){
  float az=mix(uAz.x,uAz.y,position.x)+uYaw,r=uR.x*exp(log(uR.y/uR.x)*position.y);
  vec2 dir=vec2(sin(az),-cos(az)),xy=uCam.xy+r*dir;
  float fp=max(r*max(uFpK.x,uFpK.y),0.004);
  float h=heightAt(xy,fp);
  // exact sphere: the point h metres above the surface, minus the camera, in x east, y south, z up
  float dz=(h*(1.0-dropAt(xy)/RM)-dropAt(xy))-uCam.z;
  vRel=vec3(r*dir*(1.0+h/RM)+uCam.xy*((h-uCamH)/RM),dz);
  vXY=xy;
  gl_Position=projectionMatrix*viewMatrix*vec4(vRel.x,vRel.z,vRel.y,1.0);
  #include <logdepthbuf_vertex>
}`,
    fragmentShader: `#include <common>
#include <logdepthbuf_pars_fragment>
${LEVELS}
uniform vec3 uSun;uniform float uK,uFill,uShadowOn,uAlbOn,uDebug,uRelief;uniform sampler2D uShadow,uCol,uWac,uNac;uniform vec4 uSRect[7],uColBox,uWacBox,uNacBox;
${SHADOW_GLSL}
in vec3 vRel;in vec2 vXY;
float sAt(int i,vec2 p){vec2 u=clamp(hUv(i,p),vec2(0.002),vec2(0.998));return texture(uShadow,uSRect[i].xy+u*uSRect[i].zw).r;}
float shadowAt(vec2 p,float fp){float s=0.0,w=1.0,rad=max(abs(p.x),abs(p.y)),m;
  ${unroll('if(w>0.002){m=@==0?1.0:cover(@,rad)*clamp(log2(2.0*uStp[@]/fp)+1.0,0.0,1.0);if(m>0.0){s+=w*m*sAt(@,p);w*=1.0-m;}}')}return s/(1.0-w);}
vec2 latlon(vec2 p){float z=sqrt(max(RM*RM-dot(p,p),1.0)),b=radians(${LAT0.toFixed(5)});
  return vec2(degrees(asin(clamp((z*sin(b)-p.y*cos(b))/RM,-1.0,1.0))),${LON0.toFixed(5)}+degrees(atan(p.x,z*cos(b)+p.y*sin(b))));}
float boxFade(vec2 q){vec2 e=min(q,1.0-q);return smoothstep(0.0,0.04,min(e.x,e.y));}
float hash(vec2 p){p=fract(p*vec2(443.897,441.423));p+=dot(p,p.yx+19.19);return fract((p.x+p.y)*p.x);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
vec2 dnoise(vec2 p){vec2 i=floor(p),f=fract(p),u=f*f*(3.0-2.0*f),du=6.0*f*(1.0-f);   // gradient of value noise
  float a=hash(i),b=hash(i+vec2(1,0)),c=hash(i+vec2(0,1)),d=hash(i+vec2(1,1));
  return du*vec2(b-a+(a-b-c+d)*u.y,c-a+(a-b-c+d)*u.x);}
vec2 regolith(vec2 p,float fp){vec2 g=vec2(0.0);float a=0.32,f=0.25;
  for(int k=0;k<4;k++){float fade=1.0-smoothstep(0.25,1.0,fp*f*2.0);g+=a*fade*dnoise(p*f+float(k)*17.3);f*=2.9;a*=0.62;}
  return g*0.25;}
float albedoAt(vec2 p,float fp){
  if(uAlbOn<0.5)return 1.0;
  vec2 ll=latlon(p);
  vec2 cu=vec2((ll.y-uColBox.z)/(uColBox.w-uColBox.z),(uColBox.y-ll.x)/(uColBox.y-uColBox.x));
  vec3 c=texture(uCol,cu).rgb;c=mix(c/12.92,pow((c+0.055)/1.055,vec3(2.4)),step(0.04045,c));
  float a=clamp(pow((pow(c.r*c.g*c.b,1.0/3.0)+0.003)/0.12,0.6),0.4,2.2);
  vec2 wu=vec2((ll.y-uWacBox.z)/(uWacBox.w-uWacBox.z),(uWacBox.y-ll.x)/(uWacBox.y-uWacBox.x));
  if(all(greaterThan(wu,vec2(0.0)))&&all(lessThan(wu,vec2(1.0))))a*=mix(1.0,clamp(texture(uWac,wu).r*2.0,0.5,1.8),boxFade(wu));
  vec2 nu=vec2((ll.y-uNacBox.z)/(uNacBox.w-uNacBox.z),(uNacBox.y-ll.x)/(uNacBox.y-uNacBox.x));
  if(all(greaterThan(nu,vec2(0.0)))&&all(lessThan(nu,vec2(1.0))))a*=mix(1.0,clamp(texture(uNac,nu).r*2.0,0.5,1.8),boxFade(nu));
  // generated grain below a metre: fades in only where a pixel covers less than ~0.3 m
  float gk=1.0-smoothstep(0.05,0.3,fp);
  if(gk>0.0)a*=1.0+gk*(0.10*(vnoise(p*7.0)-0.5)+0.07*(vnoise(p*31.0)-0.5));
  return a;}
float modelShadow(vec3 rel){return modelShadowAt(vec3(rel.x,rel.z,rel.y),vec3(0.0));}
void main(){
  #include <logdepthbuf_fragment>
  vec2 p=vXY;
  // footprint of this pixel on the ground, weighted toward its sharper axis (grazing views stay detailed)
  float fa=length(dFdx(p)),fb=length(dFdy(p)),fp=max(pow(min(fa,fb),0.75)*pow(max(fa,fb),0.25),0.002);
  vec2 g=gradAt(p,fp);
  // where only the 5 m survey exists, add faint generated regolith relief (shading only), as the surface view does
  float rad=max(abs(p.x),abs(p.y)),dk=(1.0-cover(5,rad))*(1.0-smoothstep(0.15,1.2,fp));
  if(dk>0.0)g+=dk*regolith(p,fp);
  float c=sqrt(max(RM*RM-dot(p,p),1.0));
  g*=uRelief;   // 1 = true slopes; the Relief menu can double them in the lighting
  vec3 n=normalize(vec3(-(g.x-p.x/c),-(g.y-p.y/c),1.0));
  vec3 V=normalize(-vRel),L=uSun;
  // lunar photometry, as in the surface view (ground.js)
  float mu0=dot(n,L),mu=max(dot(n,V),0.02),al=acos(clamp(dot(L,V),-1.0,1.0)),ad=degrees(al);
  float Lp=clamp(1.0-0.019*ad+0.000242*ad*ad-0.00000146*ad*ad*ad,0.0,1.0);
  float f=mu0>0.0?2.0*Lp*mu0/(mu0+mu)+(1.0-Lp)*mu0:0.0;
  float B=1.0+0.6/(1.0+tan(0.5*al)/0.06),ph=exp(-0.6*al);
  float sh=uShadowOn>0.5?shadowAt(p,fp):1.0;
  if(f>0.0&&length(vRel)<900.0)sh*=modelShadow(vRel);
  // the Sun's height above this spot's own horizon, for the faint fill light
  vec3 up=normalize(vec3(p,c));float sunUp=smoothstep(-0.02,0.05,dot(L,up));
  float alb=albedoAt(p,fp);
  vec3 col=vec3(0.95,0.93,0.9)*alb*(f*B*ph*sh*uK+uFill*sunUp*max(dot(n,up),0.0));
  col+=vec3(0.0011,0.0012,0.0015);
  col=1.0-exp(-col*2.2);gl_FragColor=vec4(pow(col,vec3(1.0/2.2)),1.0);
  if(uDebug>0.5){gl_FragColor=uDebug<1.5?vec4(n*0.5+0.5,1.0):uDebug<2.5?vec4(vec3(alb*0.5),1.0):uDebug<3.5?vec4(vec3(sh),1.0):vec4(clamp(abs(g),0.0,1.0),fract(log2(fp)*0.25),1.0);}
}`,
  });

  /* ---------------- polar mesh (one fan of points from the camera across the view) ---------------- */
  const meshes = {};
  function fan(na, nr) {
    const key = na + 'x' + nr; if (meshes[key]) return meshes[key];
    const pos = new Float32Array(na * nr * 2), idx = new Uint32Array((na - 1) * (nr - 1) * 6);
    for (let j = 0, k = 0; j < nr; j++) for (let i = 0; i < na; i++, k += 2) { pos[k] = i / (na - 1); pos[k + 1] = j / (nr - 1); }
    for (let j = 0, k = 0; j < nr - 1; j++) for (let i = 0; i < na - 1; i++) {   // near rings first, so nearer ground fills the depth buffer early
      const a = j * na + i, b = a + 1, c = a + na, d = c + 1; idx.set([a, b, c, b, d, c], k); k += 6;   // counter-clockwise seen from above
    }
    const g = new T.BufferGeometry(), free = function () { this.array = null; };
    g.setAttribute('position', new T.BufferAttribute(pos, 2).onUpload(free)); g.setIndex(new T.BufferAttribute(idx, 1).onUpload(free));
    return meshes[key] = { g, na, nr };
  }
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(50, 1, 0.03, 3e6);
  camera.rotation.order = 'YXZ';
  const terrain = new T.Mesh(fan(2, 2).g, terrainMat); terrain.frustumCulled = false; scene.add(terrain);

  /* ---------------- models: lunar module, rover, experiments, flag, SEP transmitter ---------------- */
  // Models share one shader. The home-made parts are flat-shaded with a colour and (shine, foil) per vertex; NASA's lunar
  // module (SMOOTH) brings its own normals, an sRGB colour with flags (1 shiny, 2 foil, 4 decal, 8 gold metal) and decal coordinates. The astronauts use it too.
  const modelU = Object.assign({ uSun: { value: new T.Vector3() }, uK: { value: 0.25 }, uDecal: { value: null } },
    { uModelSh: terrainU.uModelSh, uModelMat: terrainU.uModelMat, uModelShOn: terrainU.uModelShOn, uFineSh: terrainU.uFineSh, uFineMat: terrainU.uFineMat, uFineOn: terrainU.uFineOn, uShParm: terrainU.uShParm });
  function modelShader(smooth) {
    return new T.ShaderMaterial({
      side: T.DoubleSide, vertexColors: !smooth, uniforms: modelU,
      vertexShader: `#include <common>
#include <logdepthbuf_pars_vertex>
${smooth ? 'in vec3 nrm;in vec4 cf;in vec2 duv;out vec3 vNrm;out vec2 vUv;' : 'in vec2 shine;'}
out vec3 vCol;out vec3 vPos;out vec3 vObj;out vec4 vShine;
void main(){
  ${smooth ? 'float fl=floor(cf.a*255.0+0.5);vCol=pow(cf.rgb,vec3(2.2));vShine=vec4(mod(fl,2.0),step(1.5,mod(fl,4.0)),step(3.5,mod(fl,8.0)),max(step(1.5,mod(fl,4.0)),step(7.5,fl)));vNrm=mat3(modelMatrix)*nrm;vUv=duv;'
          : 'vCol=color;vShine=vec4(shine,0.0,shine.y);'}
  vObj=position;vec4 w=modelMatrix*vec4(position,1.0);vPos=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;
#include <logdepthbuf_vertex>
}`,
      fragmentShader: `#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uSun;uniform float uK;uniform sampler2D uDecal;
${SHADOW_GLSL}
in vec3 vCol;in vec3 vPos;in vec3 vObj;in vec4 vShine;${smooth ? 'in vec3 vNrm;in vec2 vUv;' : ''}
float hash(vec3 p){p=fract(p*0.3183099+0.1);p*=17.0;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
void main(){
  #include <logdepthbuf_fragment>
  vec3 fn=normalize(cross(dFdx(vPos),dFdy(vPos))),V=normalize(-vPos);
  vec3 n=${smooth ? 'normalize(vNrm)' : 'fn'};if(dot(n,V)<0.0)n=-n;
  vec3 col0=vCol;
  ${smooth ? 'if(vShine.z>0.5)col0=pow(texture(uDecal,vUv).rgb,vec3(2.2));' : ''}
  // crinkled foil: each small patch of the model tilts a little (fixed to the model, so it glints as you move)
  if(vShine.y>0.5){vec3 q=floor(vObj*9.0);n=normalize(n+0.22*(vec3(hash(q),hash(q+7.1),hash(q+3.7))-0.5));}
  float sh=modelShadowAt(vPos,dot(fn,uSun)<0.0?-fn:fn);
  float d=max(dot(n,uSun),0.0)*sh;
  vec3 hv=normalize(uSun+V);float sp=pow(max(dot(n,hv),0.0),vShine.x>0.5?60.0:12.0)*(vShine.x>0.5?2.4:0.25)*sh;
  vec3 col=col0*(d*uK*2.6+0.02)+vec3(1.0,0.97,0.9)*sp*uK*(vShine.w>0.5?col0:vec3(0.8));
  // gold metal (foil, visors) also mirrors the sunlit ground below it, tinted by the metal
  if(vShine.w>0.5){vec3 r=reflect(-V,n);col+=col0*0.35*uK*smoothstep(0.05,-0.35,r.y);}
  col=1.0-exp(-col*2.2);gl_FragColor=vec4(pow(col,vec3(1.0/2.2)),1.0);
}`,
    });
  }
  const modelMat = modelShader(false), lmMat = modelShader(true);
  const sunMat = new T.ShaderMaterial({
    uniforms: { uDir: { value: new T.Vector3(0, 1, 0) } }, transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide,
    vertexShader: `#include <common>
#include <logdepthbuf_pars_vertex>
uniform vec3 uDir;out vec2 vQ;
void main(){vQ=position.xy;vec3 d=normalize(uDir),up=abs(d.y)<0.99?vec3(0,1,0):vec3(1,0,0),r=normalize(cross(up,d)),u=cross(d,r);
  vec3 p=(d+(r*position.x+u*position.y)*0.14)*2.0e6;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.0);
  #include <logdepthbuf_vertex>
}`,
    fragmentShader: `#include <common>
#include <logdepthbuf_pars_fragment>
in vec2 vQ;
void main(){
  #include <logdepthbuf_fragment>
  float x=length(vQ)*0.14,disc=1.0-smoothstep(0.0043,0.0049,x);   // radius 0.267 degrees
  vec3 c=vec3(1.0,0.98,0.95)*disc+vec3(1.0,0.95,0.85)*(0.55*exp(-x/0.006)+0.07*exp(-x/0.035));
  gl_FragColor=vec4(c,1.0);
}`,
  });
  const sunDisc = new T.Mesh(new T.PlaneGeometry(2, 2), sunMat); sunDisc.frustumCulled = false; sunDisc.renderOrder = 2; scene.add(sunDisc);
  const models = new T.Group(); scene.add(models);
  const S2T = (x, y, z) => new T.Vector3(x, z, y);   // plane (east, south, up) to three (east, up, south)
  function part(geo, hex, shine = 0, foil = 0) {
    const c = new T.Color(hex).convertSRGBToLinear(), n = geo.attributes.position.count, col = new Float32Array(n * 3), sh = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { col.set([c.r, c.g, c.b], i * 3); sh.set([shine, foil], i * 2); }
    const g = geo.index ? geo.toNonIndexed() : geo; g.setAttribute('color', new T.BufferAttribute(col.length === g.attributes.position.count * 3 ? col : expand(col, g), 3));
    g.setAttribute('shine', new T.BufferAttribute(sh.length === g.attributes.position.count * 2 ? sh : expand2(sh, g), 2));
    return g;
  }
  function expand(col, g) { const n = g.attributes.position.count, out = new Float32Array(n * 3); for (let i = 0; i < n; i++) out.set(col.subarray(0, 3), i * 3); return out; }
  function expand2(sh, g) { const n = g.attributes.position.count, out = new Float32Array(n * 2); for (let i = 0; i < n; i++) out.set(sh.subarray(0, 2), i * 2); return out; }
  // a drum (frustum) between heights z0 and z1 centred at (u,v): the same primitive valley.js draws
  function drum(u, v, z0, z1, r1, r2, n, hex, shine, foil) {
    const g = new T.CylinderGeometry(r2, r1, Math.max(z1 - z0, 0.001), n, 1, false, Math.PI / 2);
    g.translate(u, (z0 + z1) / 2, v); return part(g, hex, shine, foil);
  }
  function rod(a, b, w, hex, shine = 0) {   // a, b in plane coordinates
    const A = S2T(...a), B = S2T(...b), len = A.distanceTo(B), g = new T.CylinderGeometry(w / 2, w / 2, len, 6, 1);
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), B.clone().sub(A).normalize()));
    g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2); return part(g, hex, shine);
  }
  function quad(pts, hex, shine = 0) {   // flat polygon from plane points (fan)
    const P = pts.map(p => S2T(...p)), pos = [];
    for (let i = 1; i < P.length - 1; i++) pos.push(...P[0].toArray(), ...P[i].toArray(), ...P[i + 1].toArray());
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); return part(g, hex, shine);
  }
  function group(parts, x, y) {
    const g = mergeGeos(parts), m = new T.Mesh(g, modelMat); m.userData.at = [x, y]; m.frustumCulled = false; return m;
  }
  function mergeGeos(list) {
    let n = 0; for (const g of list) n += g.attributes.position.count;
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), sh = new Float32Array(n * 2); let o = 0;
    for (const g of list) { const c = g.attributes.position.count; pos.set(g.attributes.position.array, o * 3); col.set(g.attributes.color.array, o * 3); sh.set(g.attributes.shine.array, o * 2); o += c; }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('color', new T.BufferAttribute(col, 3)); g.setAttribute('shine', new T.BufferAttribute(sh, 2)); return g;
  }
  const GOLD = '#d9a94f', GOLD2 = '#b8862f', SILVER = '#c9c6bd', GREY = '#8e8b85', DARK = '#26272a', WHITE = '#eeeae0';
  function lunarModule() {
    const P = [];
    P.push(drum(0, 0, 0.35, 1.4, 0.74, 0.36, 10, '#5d5b57', 1));                       // descent engine bell
    P.push(drum(0, 0, 1.2, 2.94, 2.17, 2.14, 8, GOLD, 1, 1));                            // descent stage, gold foil
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2, u = Math.cos(a), v = Math.sin(a);
      P.push(rod([1.9 * u, 1.9 * v, 2.7], [4.3 * u, 4.3 * v, 0.13], 0.16, GOLD2, 1));    // primary strut
      for (const s of [-1, 1]) P.push(rod([1.7 * u + s * v, 1.7 * v - s * u, 1.1], [3.67 * u, 3.67 * v, 0.84], 0.07, '#e8d6a8', 1));
      P.push(drum(4.3 * u, 4.3 * v, 0, 0.16, 0.49, 0.38, 10, GOLD, 1, 1));                // footpad
    }
    P.push(drum(0, 0, 2.95, 3.3, 1.67, 1.44, 8, GREY, 1));                                // ascent stage
    P.push(drum(0, 0, 3.3, 5.04, 1.52, 1.71, 8, SILVER, 1));
    P.push(drum(0, 0, 5.04, 6.1, 1.71, 0.85, 8, SILVER, 1));
    for (const s of [-1, 1]) P.push(quad([[1.62, s * 0.2, 5.08], [1.54, s * 1.12, 5.02], [1.68, s * 0.19, 4.36]], DARK, 1));   // windows
    P.push(quad([[1.72, -0.43, 3.32], [1.72, 0.43, 3.32], [1.76, 0.45, 4.27], [1.76, -0.45, 4.27]], '#4b4b47'));               // hatch
    P.push(quad([[1.75, -0.37, 3.4], [1.75, 0.37, 3.4], [1.78, 0.4, 4.2], [1.78, -0.4, 4.2]], '#b8b6ab'));
    for (const d of [-0.3, 0.3]) P.push(rod([4.3, d, 0.28], [2.15, d, 3.2], 0.055, '#aea9a0', 1));          // ladder rails, on the forward leg
    for (let j = 0; j < 9; j++) P.push(rod([4.15 - j * 0.22, -0.27, 0.42 + j * 0.27], [4.15 - j * 0.22, 0.27, 0.42 + j * 0.27], 0.045, WHITE));
    for (const s of [-1, 1]) { P.push(drum(0.06, s * 1.44, 3.54, 4.86, 0.62, 0.54, 7, SILVER, 1)); P.push(rod([0.2, s * 1.15, 4.9], [0.15, s * 1.65, 5.6], 0.062, '#efe7d1')); }
    P.push(rod([-0.65, 0, 6], [-0.65, 0, 7.1], 0.055, '#999999', 1)); P.push(drum(-0.65, 0, 6.72, 7.13, 0.13, 0.56, 9, SILVER, 1));   // rendezvous radar
    for (const s of [-1, 1]) P.push(rod([1.51, s * 0.2, 6], [1.47, s * 0.82, 6.84], 0.04, '#dddddd'));
    // built with the hatch toward +x; Challenger's hatch and ladder faced west (Apollo Lunar Surface Journal), so turn it round
    const lm = group(P, 0, 0); lm.geometry.rotateY(Math.PI);
    lm.userData.feet = [[4.3, 0], [0, 4.3], [-4.3, 0], [0, -4.3]]; lm.userData.h = 7.13; return lm;
  }
  function rover() {
    const P = [drum(0, 0, 0.35, 0.73, 1.4, 1.38, 4, GOLD2, 1, 1)];
    for (const u of [-1, 1]) for (const v of [-0.85, 0.85]) { const g = new T.CylinderGeometry(0.41, 0.41, 0.23, 12); g.rotateX(Math.PI / 2); g.translate(u, 0.41, v * 1.08); P.push(part(g, '#3a3a38')); }
    P.push(rod([0.9, 0, 0.62], [0.9, 0, 2], 0.06, WHITE)); P.push(drum(0.9, 0, 1.72, 2, 0.1, 0.43, 10, SILVER, 1));
    P.push(rod([-0.9, -0.4, 0.73], [-0.9, -0.4, 1.3], 0.05, '#cccccc')); P.push(drum(-0.9, -0.4, 1.25, 1.35, 0.25, 0.25, 8, '#cccccc'));
    const r = group(P, 132, 43); r.userData.feet = [[-1, -0.92], [1, -0.92], [-1, 0.92], [1, 0.92]]; return r;
  }
  function alsep() { return group([drum(0, 0, 0, 0.55, 0.47, 0.43, 4, SILVER, 1, 1), rod([0, 0, 0], [0, 0, 1.65], 0.05, '#bbbbbb')], -192, -36); }
  function flag() {
    const P = [rod([0, 0, 0], [0, 0, 2.35], 0.035, '#d3d2ce')], w = 1.48, h = w * 13 / 21;
    for (let i = 0; i < 13; i++) { const z1 = 2.3 - i * h / 13, z0 = z1 - h / 13; P.push(quad([[0.02, 0, z0], [0.02 + w, 0, z0], [0.02 + w, 0, z1], [0.02, 0, z1]], i % 2 ? '#eeeeee' : '#a3362d')); }
    P.push(quad([[0.021, -0.002, 2.3 - h * 7 / 13], [0.021 + w * 0.43, -0.002, 2.3 - h * 7 / 13], [0.021 + w * 0.43, -0.002, 2.3], [0.021, -0.002, 2.3]], '#1b3157'));
    return group(P, -5.4, -18.2);
  }
  function sep() { return group([rod([0, 0, 0], [0, 0, 1.2], 0.04, '#d3d2ce'), drum(0, 0, 0.05, 0.4, 0.35, 0.35, 4, '#dddddd', 1)], 129, -26.7); }
  /* The crew: Apollo 17 moonwalkers in A7LB suits, built from rounded shapes (no Apollo suit model is available freely;
     NASA's own "Astronaut" is a Shuttle/Station suit). Local frame: three.js units, standing on y = 0, facing +x, right
     hand +z. About 1.89 m to the top of the helmet: life-support backpack with the oxygen purge unit on top, gold visor
     down, chest control box, blue and red gas connectors with their hoses, lunar overshoes, dust rising from the boots.
     The commander, Cernan, has the red stripes Apollo commanders wore from Apollo 13 on (arms, legs, helmet); their exact
     placement here is approximate. Schmitt holds a long-handled scoop and is drawn 4 per cent smaller, so the two read apart. */
  function astronaut(cdr) {
    const P = [], N = [], C = [], I = [], up = new T.Vector3(0, 1, 0), cl = (v, a) => Math.max(-a, Math.min(a, v));
    const add = (g, hex, fl = 0) => {
      const pos = g.attributes.position, nor = g.attributes.normal, b = P.length / 3, c = new T.Color(hex);
      for (let i = 0; i < pos.count; i++) { P.push(pos.getX(i), pos.getY(i), pos.getZ(i)); N.push(nor.getX(i), nor.getY(i), nor.getZ(i)); C.push(c.r * 255, c.g * 255, c.b * 255, fl); }
      if (g.index) for (let i = 0; i < g.index.count; i++) I.push(b + g.index.getX(i)); else for (let i = 0; i < pos.count; i++) I.push(b + i);
    };
    const along = (g, A, B) => { g.applyQuaternion(new T.Quaternion().setFromUnitVectors(up, B.clone().sub(A).normalize())); g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2); return g; };
    const limb = (a, b, r, hex, fl = 0) => { const A = new T.Vector3(...a), B = new T.Vector3(...b); add(along(new T.CapsuleGeometry(r, A.distanceTo(B), 5, 14), A, B), hex, fl); };
    const band = (a, b, t, r, w, hex) => { const A = new T.Vector3(...a), B = new T.Vector3(...b), d = B.clone().sub(A).normalize(), M = A.clone().lerp(B, t);
      add(along(new T.CylinderGeometry(r, r, w, 16, 1, true), M.clone().addScaledVector(d, -w / 2), M.clone().addScaledVector(d, w / 2)), hex); };
    const ball = (c, r, sc, hex, fl = 0) => { const g = new T.SphereGeometry(r, 20, 14); if (sc) g.scale(...sc); g.translate(...c); add(g, hex, fl); };
    const rbox = (c, sz, rad, hex, fl = 0) => {   // box with rounded edges: every vertex pushed to `rad` from an inner box
      const g = new T.BoxGeometry(...sz, ...sz.map(v => Math.min(8, Math.max(3, Math.ceil(v / (rad * 0.8)))))), p = g.attributes.position, n = g.attributes.normal, h = sz.map(v => v / 2 - rad), v = new T.Vector3(), q = new T.Vector3();
      for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); q.set(cl(v.x, h[0]), cl(v.y, h[1]), cl(v.z, h[2])); const dn = v.sub(q).normalize(); n.setXYZ(i, dn.x, dn.y, dn.z); p.setXYZ(i, q.x + dn.x * rad, q.y + dn.y * rad, q.z + dn.z * rad); }
      g.translate(...c); add(g, hex, fl);
    };
    const tube = (pts, r, hex) => add(new T.TubeGeometry(new T.CatmullRomCurve3(pts.map(q => new T.Vector3(...q))), 12, r, 6), hex);
    const SUIT = '#ebe9e3', BOOT = '#dddbd4', SOLE = '#4f5a68', METAL = '#a3a5a8', RED = '#b3332b';
    for (const z of [-1, 1]) {
      const hip = [0, 0.95, 0.11 * z], knee = [0.05, 0.52, 0.125 * z], ankle = [0, 0.17, 0.13 * z];
      const sh = [0, 1.43, 0.235 * z], el = [0.07, 1.16, 0.3 * z], wr = [0.24, 1.02, 0.29 * z];
      limb(knee, hip, 0.098, SUIT); limb(ankle, knee, 0.085, SUIT);
      rbox([0.06, 0.09, 0.13 * z], [0.30, 0.15, 0.14], 0.05, BOOT); rbox([0.06, 0.02, 0.13 * z], [0.31, 0.04, 0.145], 0.015, SOLE);
      ball(sh, 0.115, null, SUIT); limb(sh, el, 0.078, SUIT); limb(el, wr, 0.068, SUIT);
      band(el, wr, 1, 0.074, 0.035, METAL);                                    // glove locking ring
      ball([0.31, 0.99, 0.29 * z], 0.06, [1.3, 1, 0.8], '#e4e2dc'); ball([0.36, 0.975, 0.29 * z], 0.04, [1, 0.9, 1.1], '#4e6178');   // glove, blue-grey fingertips
      if (cdr) { band(sh, el, 0.72, 0.083, 0.07, RED); band(knee, hip, 0.22, 0.104, 0.08, RED); }
      add(new T.CylinderGeometry(0.022, 0.022, 0.045, 10).rotateZ(Math.PI / 2).translate(0.15, 1.12, 0.1 * z), z < 0 ? '#2f5fb0' : RED, 1);   // gas connectors: blue in, red out
      tube([[0.16, 1.12, 0.1 * z], [0.13, 1.0, 0.22 * z], [-0.05, 0.97, 0.29 * z], [-0.2, 1.05, 0.26 * z]], 0.016, '#d8d6cf');
    }
    { const g = new T.CapsuleGeometry(0.13, 0.2, 5, 14); g.rotateX(Math.PI / 2); g.scale(0.9, 1, 1); g.translate(-0.01, 0.95, 0); add(g, SUIT); }   // hips
    { const g = new T.CapsuleGeometry(0.2, 0.34, 6, 18); g.scale(0.78, 1, 1.28); g.translate(-0.01, 1.22, 0); add(g, SUIT); }                  // torso
    add(new T.TorusGeometry(0.125, 0.022, 8, 24).rotateX(Math.PI / 2).translate(0.01, 1.57, 0), METAL, 1);                                     // neck ring
    ball([0.02, 1.71, 0], 0.18, null, '#f1efe9');                                                                                              // helmet shell
    add(new T.SphereGeometry(0.187, 24, 14, Math.PI - 1.2, 2.4, 0.55, 1.25).translate(0.02, 1.71, 0), '#4d3d1c', 9);                           // gold visor, down
    if (cdr) for (const ph of [Math.PI, 0]) add(new T.SphereGeometry(0.183, 3, 10, ph - 0.07, 0.14, 0.02, ph ? 0.55 : 1.4).translate(0.02, 1.71, 0), RED);
    rbox([-0.30, 1.24, 0], [0.24, 0.62, 0.48], 0.05, '#ecebe6');                                                                                 // backpack (PLSS)
    rbox([-0.28, 1.65, 0], [0.21, 0.17, 0.44], 0.04, '#e3e1db');                                                                                 // oxygen purge system
    limb([-0.33, 1.73, 0.17], [-0.33, 2.0, 0.17], 0.007, METAL);                                                                                // antenna
    rbox([0.19, 1.27, 0], [0.11, 0.13, 0.22], 0.02, '#dcdad4'); rbox([0.21, 1.345, 0], [0.07, 0.02, 0.16], 0.008, '#3a3c40');                // chest control box
    if (!cdr) { limb([0.31, 0.99, 0.29], [0.72, 0.07, 0.4], 0.012, '#b9bbbd', 1); rbox([0.75, 0.04, 0.41], [0.09, 0.03, 0.07], 0.01, '#a7a9ab', 1); }   // scoop
    // dust: grey rising from the boots, strongest below the knees
    const dust = new T.Color('#8f8a80');
    for (let i = 0; i < P.length / 3; i++) { if (C[4 * i + 3] & 8) continue; const y = P[3 * i + 1], t = 0.5 * Math.max(0, Math.min(1, (0.75 - y) / 0.7)) ** 1.3;
      C[4 * i] += (dust.r * 255 - C[4 * i]) * t; C[4 * i + 1] += (dust.g * 255 - C[4 * i + 1]) * t; C[4 * i + 2] += (dust.b * 255 - C[4 * i + 2]) * t; }
    const k = cdr ? 1 : 0.96, g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(new Float32Array(P.map(v => v * k)), 3)); g.setAttribute('nrm', new T.BufferAttribute(new Float32Array(N), 3));
    g.setAttribute('cf', new T.BufferAttribute(Uint8Array.from(C, v => Math.round(Math.max(0, Math.min(255, v)))), 4, true)); g.setAttribute('duv', new T.BufferAttribute(new Float32Array(P.length / 3 * 2), 2));
    g.setIndex(I);
    const m = new T.Mesh(g, lmMat); m.frustumCulled = false; m.visible = false;
    Object.assign(m.userData, { at: [0, 0], face: 0, upright: true, want: false, crew: cdr ? 'Cernan' : 'Schmitt', h: 1.9 * k }); return m;
  }
  const crew = [astronaut(true), astronaut(false)];   // [Cernan, Schmitt]
  const modelList = [lunarModule(), rover(), alsep(), flag(), sep(), ...crew];
  modelList.forEach(m => models.add(m));

  // sun's-eye depth map of the models, so they cast shadows on the ground and on each other
  function depthTarget() {
    const rt = new T.WebGLRenderTarget(1024, 1024, { minFilter: T.NearestFilter, magFilter: T.NearestFilter, depthBuffer: true, format: T.RedFormat });
    rt.depthTexture = new T.DepthTexture(1024, 1024, T.UnsignedIntType); return rt;
  }
  const shRT = depthTarget(), fineRT = depthTarget();   // 90 m square (9 cm texels) and 13 m square (1.3 cm)
  const shCam = new T.OrthographicCamera(-45, 45, 45, -45, 1, 900), shScene = new T.Scene(), shGroup = new T.Group(); shScene.add(shGroup);
  const fineCam = new T.OrthographicCamera(-6.5, 6.5, 6.5, -6.5, 1, 900), fineScene = new T.Scene();
  const depthMat = new T.MeshBasicMaterial({ colorWrite: false });
  modelList.forEach(m => { const c = new T.Mesh(m.geometry, depthMat); c.userData.at = m.userData.at; shGroup.add(c); });
  const fineLM = new T.Mesh(modelList[0].geometry, depthMat); fineScene.add(fineLM);
  const fineCrew = crew.map(m => { const c = new T.Mesh(m.geometry, depthMat); fineScene.add(c); return c; });
  // sun's-eye depth of one scene, half the square's side and the depth range (metres either side of the centre) given
  function shadowPass(rt, cam, scn, cen, half, range, sunT) {
    cam.left = cam.bottom = -half; cam.right = cam.top = half; cam.near = 400 - range; cam.far = 400 + range;
    cam.position.copy(cen).addScaledVector(sunT, 400); cam.lookAt(cen); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
    renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scn, cam); renderer.setRenderTarget(null);
    return new T.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  }
  let shadowCentre = null;

  /* ---------------- terrain shadows, traced on the GPU into an atlas (half the grid resolution) ---------------- */
  let atlas = null, rects = [];
  const bakeMat = new T.ShaderMaterial({
    uniforms: Object.assign({}, terrainU, { uLev: { value: 0 }, uStpL: { value: 1 }, uNL: { value: 1 } }),
    vertexShader: `out vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}`,
    fragmentShader: `${LEVELS}
uniform vec3 uSun;uniform float uStpL,uNL;in vec2 vUv;
void main(){
  vec2 p=(vUv*uNL-0.5-0.5*uNL)*uStpL;
  float z0=heightAt(p,uStpL)-dropAt(p)+uStpL*0.04,t=uStpL*1.1,m=1e9,ce=length(uSun.xy);
  for(int k=0;k<170;k++){
    vec3 q=vec3(p,z0)+uSun*t;
    if(q.z>4800.0||t>120000.0)break;
    float hq=heightAt(q.xy,max(uStpL,t*0.006))-dropAt(q.xy);
    m=min(m,(q.z-hq)*ce/t);
    if(m<-0.01)break;
    t*=1.085;
  }
  // the Sun is a disc 0.53 degrees across: soft edges from the fraction of it still showing
  float v=clamp(0.5+m/0.0093,0.0,1.0);gl_FragColor=vec4(v*v*(3.0-2.0*v),0.0,0.0,1.0);
}`,
  });
  const quadScene = new T.Scene(), quadCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1), quadMesh = new T.Mesh(new T.PlaneGeometry(2, 2), bakeMat);
  quadMesh.frustumCulled = false; quadScene.add(quadMesh);
  let bakeQueue = [];
  function startBake() { if (!atlas) return; bakeMat.uniforms.uSun.value.set(...light.sun); bakeQueue = [0, 1, 2, 3, 4, 5, 6]; }
  function bakeStep(budgetMs) {   // a level or two per frame, coarse first, so the first frames are never stalled
    const t0 = performance.now(), keepClear = renderer.autoClear; renderer.autoClear = false;
    while (bakeQueue.length && performance.now() - t0 < budgetMs) {
      const i = bakeQueue.shift(), r = rects[i];
      bakeMat.uniforms.uStpL.value = STEPS[i]; bakeMat.uniforms.uNL.value = terrainU.uN.value[i];
      atlas.viewport.set(r[0], r[1], r[2], r[3]); atlas.scissor.set(r[0], r[1], r[2], r[3]); atlas.scissorTest = true;
      renderer.setRenderTarget(atlas); renderer.render(quadScene, quadCam);
    }
    renderer.setRenderTarget(null); renderer.autoClear = keepClear;
    if (!bakeQueue.length) terrainU.uShadowOn.value = 1;
    return !bakeQueue.length;
  }

  /* ---------------- loading ---------------- */
  let ready = false, loading = null, lmReady = null;
  function mips(h, n, off) {   // CPU mip chain (avoids needing float render targets for generateMipmap)
    const out = [{ data: off ? h.map(v => v - off) : h, width: n, height: n }];
    let src = out[0].data, w = n;
    while (w > 8 && out.length < 7) {
      const m = w >> 1, d = new Float32Array(m * m);
      for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) { const i = 2 * y * w + 2 * x; d[y * m + x] = 0.25 * (src[i] + src[i + 1] + src[i + w] + src[i + w + 1]); }
      out.push({ data: d, width: m, height: m }); src = d; w = m;
    }
    return out;
  }
  async function image(url) {
    const r = await fetch(url); if (!r.ok) throw Error(url);
    return createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', imageOrientation: 'none' });
  }
  function bitmapTex(bmp, mip = true) {
    const t = new T.Texture(bmp); t.flipY = false; t.minFilter = mip ? T.LinearMipmapLinearFilter : T.LinearFilter; t.magFilter = T.LinearFilter;
    t.generateMipmaps = mip; t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); t.needsUpdate = true; return t;
  }
  async function albedo() {
    try {
      const box = terrainU.uColBox.value, bmp = await image('color_4k.jpg'), W = bmp.width, H = bmp.height;
      const x0 = Math.floor((box.z + 180) / 360 * W), x1 = Math.ceil((box.w + 180) / 360 * W), y0 = Math.floor((90 - box.y) / 180 * H), y1 = Math.ceil((90 - box.x) / 180 * H);
      const cv = document.createElement('canvas'); cv.width = x1 - x0; cv.height = y1 - y0; cv.getContext('2d').drawImage(bmp, x0, y0, cv.width, cv.height, 0, 0, cv.width, cv.height); bmp.close();
      box.set(90 - y1 / H * 180, 90 - y0 / H * 180, x0 / W * 360 - 180, x1 / W * 360 - 180);
      const ct = new T.CanvasTexture(cv); ct.flipY = false; ct.minFilter = T.LinearMipmapLinearFilter; ct.anisotropy = 8; terrainU.uCol.value = ct;
      let regs = []; try { regs = (await (await fetch('terrain/regions.json')).json()).regions; } catch (_) { }
      for (const [id, key, boxKey] of [['apollo17', 'uWac', 'uWacBox'], ['apollo17v', 'uNac', 'uNacBox']]) {
        const rg = regs.find(r => r.id === id); terrainU[key].value = blank;
        if (!rg?.img) continue;
        try { terrainU[key].value = bitmapTex(await image('terrain/' + rg.img.file)); terrainU[boxKey].value.set(rg.lat[0], rg.lat[1], rg.lon[0], rg.lon[1]); } catch (_) { }
      }
      terrainU.uAlbOn.value = 1;
    } catch (e) { terrainU.uAlbOn.value = 0; }
  }
  const blank = new T.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1); blank.needsUpdate = true;
  terrainU.uCol.value = terrainU.uWac.value = terrainU.uNac.value = blank;

  // NASA's Apollo Lunar Module (NASA 3D Resources), baked by tools/lm_model.py: scaled to true size, hatch to the west.
  // It replaces the home-made Challenger once loaded; if anything fails, the home-made one stays.
  let lmState = 'simple';
  async function loadLM() {
    try {
      // the bytes are the RGB pixels of a PNG (as the height grids are); the first four give the length of the rest
      const r = await fetch('expedition/lm.png'); if (!r.ok) throw Error('HTTP ' + r.status);
      const bm = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      const cv = document.createElement('canvas'); cv.width = bm.width; cv.height = bm.height;
      const c2 = cv.getContext('2d', { willReadFrequently: true }); c2.drawImage(bm, 0, 0); bm.close();
      const px = c2.getImageData(0, 0, cv.width, cv.height).data, rgb = new Uint8Array(px.length / 4 * 3);
      for (let i = 0, j = 0; i < px.length; i += 4, j += 3) { rgb[j] = px[i]; rgb[j + 1] = px[i + 1]; rgb[j + 2] = px[i + 2]; }
      const len = rgb[0] | rgb[1] << 8 | rgb[2] << 16 | rgb[3] << 24, raw = rgb.slice(4, 4 + len).buffer;
      const dv = new DataView(raw);
      if (String.fromCharCode(...new Uint8Array(raw, 0, 4)) !== 'LM01') throw Error('not an LM01 file');
      const nV = dv.getUint32(4, true), nI = dv.getUint32(8, true), nPng = dv.getUint32(12, true), q = dv.getFloat32(16, true);
      let o = 20;
      const take = (C, n) => { const a = new C(raw, o, n); o += Math.ceil(a.byteLength / 4) * 4; return a; };
      const p16 = take(Int16Array, nV * 3), nrm = take(Int8Array, nV * 3), cf = take(Uint8Array, nV * 4), uv = take(Uint16Array, nV * 2), idx = take(Uint16Array, nI);
      const png = new Uint8Array(raw, o, nPng), pos = new Float32Array(nV * 3);
      for (let i = 0; i < pos.length; i++) pos[i] = p16[i] * q;
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('nrm', new T.BufferAttribute(nrm, 3, true));
      g.setAttribute('cf', new T.BufferAttribute(cf, 4, true)); g.setAttribute('duv', new T.BufferAttribute(uv, 2, true));
      g.setIndex(new T.BufferAttribute(idx, 1));
      modelU.uDecal.value = bitmapTex(await createImageBitmap(new Blob([png], { type: 'image/png' }), { colorSpaceConversion: 'none' }));
      // the four footpads: the lowest 15 cm of the model, one cluster per leg
      const feet = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([ax, az]) => {
        let sx = 0, sz = 0, k = 0;
        for (let i = 0; i < nV; i++) { const x = pos[3 * i], y = pos[3 * i + 1], z = pos[3 * i + 2]; if (y < 0.15 && x * ax + z * az > 3) { sx += x; sz += z; k++; } }
        return [sx / k, sz / k];
      });
      let top = 0; for (let i = 1; i < pos.length; i += 3) top = Math.max(top, pos[i]);
      const lm = modelList[0];
      lm.geometry = shGroup.children[0].geometry = fineLM.geometry = g; lm.material = lmMat;
      lm.userData.feet = feet; lm.userData.h = top; lmState = 'nasa';
      renderer.compile(scene, camera);
    } catch (e) { lmState = 'simple'; console.warn('Expeditions: NASA lunar module not loaded, keeping the simple one.', e); }
  }

  function load(progress) {
    if (loading) return loading;
    return loading = (async () => {
      await cpu.load(progress);
      const L = cpu.layers;
      for (let i = 0; i < NL; i++) {
        const { h, n } = L[i]; let off = 0;
        if (!floatLinear) { let lo = Infinity, hi = -Infinity; for (let j = 0; j < h.length; j += 7) { lo = Math.min(lo, h[j]); hi = Math.max(hi, h[j]); } off = (lo + hi) / 2; }
        const mm = mips(h, n, off), t = new T.DataTexture(mm[0].data, n, n, T.RedFormat, T.FloatType);
        t.internalFormat = floatLinear ? 'R32F' : 'R16F'; t.mipmaps = mm; t.generateMipmaps = false;
        t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter; t.wrapS = t.wrapT = T.ClampToEdgeWrapping; t.needsUpdate = true;
        terrainU['hT' + i].value = t; terrainU.uN.value[i] = n; terrainU.uOff.value[i] = off; terrainU.uSpan.value[i] = (n / 2 - 2) * STEPS[i];
      }
      // shadow atlas: each level at half resolution, packed in rows
      const half = L.map(l => Math.ceil(l.n / 2)), order = [3, 2, 0, 4, 5, 1, 6];
      let x = 0, y = 0, rowH = 0, W = 2048; rects = [];
      for (const i of order) { const s = half[i]; if (x + s > W) { x = 0; y += rowH; rowH = 0; } rects[i] = [x, y, s, s]; x += s; rowH = Math.max(rowH, s); }
      const H = y + rowH;
      atlas = new T.WebGLRenderTarget(W, H, { format: T.RedFormat, type: T.UnsignedByteType, minFilter: T.LinearFilter, magFilter: T.LinearFilter, depthBuffer: false, stencilBuffer: false });
      rects.forEach((r, i) => terrainU.uSRect.value[i].set(r[0] / W, r[1] / H, r[2] / W, r[3] / H));
      terrainU.uShadow.value = atlas.texture;
      await albedo();
      startBake(); bakeStep(Infinity);
      // compile everything now, so a driver that cannot run these shaders is found before the first frame
      renderer.compile(scene, camera); renderer.compile(quadScene, quadCam);
      const bad = renderer.info.programs?.find(p => p.diagnostics && !p.diagnostics.runnable);
      if (bad) throw Error('shader failed to compile');
      ready = true;
      lmReady = loadLM();   // in the background: the flight starts with the simple model if this is slow
    })().catch(e => {
      if (!cpu.layers.length || cpu.layers.length < NL) { loading = null; throw e; }
      // the terrain is decoded but the GPU path failed: draw with valley.js on the spare canvas, keep this one for input
      console.warn('Expeditions: GPU renderer failed, using the CPU renderer.', e);
      mode = 'cpu'; canvas.before(spare); canvas.style.opacity = '0'; ready = true;
    });
  }

  /* ---------------- drawing ---------------- */
  let quality = 1, slow = 0, fast = 0, lastDraw = 0, size = [0, 0, 0];
  const QUALITY = [[384, 448, 0.55], [576, 640, 0.75], [768, 832, 1], [960, 1024, 1]];   // fan points across, out, pixel scale
  const v3 = new T.Vector3();
  function surfZ(x, y, h) { const r2 = x * x + y * y, dr = r2 / (R + Math.sqrt(Math.max(R * R - r2, 0))); return h * (1 - dr / R) - dr; }
  function draw(p, moving) {
    if (!ready) return;
    if (mode === 'cpu') return cpu.draw(p, moving);
    const now = performance.now();
    if (moving && lastDraw) {   // keep a steady pace: step the fan density and pixel count down or up
      const dt = now - lastDraw; slow = dt > 42 ? slow + 1 : 0; fast = dt < 22 ? fast + 1 : 0;
      if (slow >= 6 && quality > 0) { quality--; slow = 0; } else if (fast >= 90 && quality < 2) { quality++; fast = 0; }
    }
    lastDraw = moving ? now : 0;
    const q = moving ? QUALITY[quality] : QUALITY[Math.max(quality, 2) + (quality >= 2 ? 1 : 0)];
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5) * q[2], W = canvas.clientWidth || innerWidth, H = canvas.clientHeight || innerHeight;
    if (size[0] !== W || size[1] !== H || size[2] !== dpr) { renderer.setPixelRatio(dpr); renderer.setSize(W, H, false); size = [W, H, dpr]; }
    if (bakeQueue.length) bakeStep(Infinity);

    // camera: same framing as valley.js (focal length max(0.89 H, 0.55 W))
    const f = Math.max(H * 0.89, W * 0.55), ground = cpu.sample(p.x, p.y), eyeH = ground + p.alt;
    camera.fov = 2 * Math.atan(H / 2 / f) * 180 / Math.PI; camera.aspect = W / H;
    camera.near = Math.max(0.03, Math.min(20, p.alt * 0.02)); camera.far = 3e6; camera.updateProjectionMatrix();
    camera.position.set(0, 0, 0); camera.rotation.set(p.pitch, -p.yaw, 0); camera.updateMatrixWorld();
    const camZ = surfZ(p.x, p.y, eyeH);
    terrainU.uCam.value.set(p.x, p.y, camZ); terrainU.uCamH.value = eyeH; terrainU.uYaw.value = p.yaw;

    // fan extent: the azimuths and ground distances the view can reach
    let azMin = Infinity, azMax = -Infinity, dep = -Infinity, full = false;
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1]]) {
      v3.set(sx * Math.tan(camera.fov * Math.PI / 360) * camera.aspect, sy * Math.tan(camera.fov * Math.PI / 360), -1).applyQuaternion(camera.quaternion);
      const ex = v3.x, ey = v3.z, ez = v3.y, hz = Math.hypot(ex, ey);   // plane frame
      const a = Math.atan2(ex, -ey) - p.yaw, rel = Math.atan2(Math.sin(a), Math.cos(a));
      azMin = Math.min(azMin, rel); azMax = Math.max(azMax, rel); dep = Math.max(dep, Math.atan2(-ez, hz));
      if (hz < 0.02) full = true;
    }
    if (p.pitch - camera.fov * Math.PI / 360 < -Math.PI / 2 + 0.05) full = true;
    if (full) { azMin = -Math.PI; azMax = Math.PI; } else { azMin -= 0.06; azMax += 0.06; }
    const clearance = Math.max(p.alt, 0.3);
    const rMin = full || dep > 1.5 ? Math.max(0.02, clearance * 0.02) : Math.max(0.02, 0.4 * clearance / Math.tan(Math.max(dep, 0.02)));
    const rMax = Math.min(1.43e6, Math.sqrt(2 * R * (p.alt + 7100)) * 1.37);
    terrainU.uAz.value.set(azMin, azMax); terrainU.uR.value.set(Math.min(rMin, rMax * 0.5), rMax);
    const m = fan(q[0], q[1]);
    if (terrain.geometry !== m.g) terrain.geometry = m.g;
    terrainU.uFpK.value.set(Math.log(rMax / rMin) / (m.nr - 1), (azMax - azMin) / (m.na - 1));

    // models, placed relative to the camera; only drawn when near enough to matter
    const sun = light.sun, sunT = new T.Vector3(sun[0], sun[2], sun[1]);
    modelU.uSun.value.copy(sunT);
    // each model is drawn within 4 km of the camera (the crew go as far as South Massif, 7.4 km from the lander)
    let near = false;
    for (const m of modelList) {
      m.visible = m.userData.want !== false && Math.hypot(m.userData.at[0] - p.x, m.userData.at[1] - p.y) < 4000 && p.alt < 2500;
      if (m.visible) { placeModel(m, p, camZ); near = true; }
    }
    models.visible = near; terrainU.uModelShOn.value = terrainU.uFineOn.value = 0;
    if (near) {
      // coarse map centred on whatever model is closest to the camera
      const c = modelList.filter(m => m.visible).map(m => m.userData.at).sort((a, b) => Math.hypot(a[0] - p.x, a[1] - p.y) - Math.hypot(b[0] - p.x, b[1] - p.y))[0];
      const cz = surfZ(c[0], c[1], cpu.sample(c[0], c[1])) - camZ, cen = new T.Vector3(c[0] - p.x, cz, c[1] - p.y);
      shGroup.children.forEach((s, i) => { s.visible = modelList[i].visible; s.position.copy(modelList[i].position); s.quaternion.copy(modelList[i].quaternion); });
      terrainU.uModelMat.value.copy(shadowPass(shRT, shCam, shScene, cen, 45, 70, sunT));
      terrainU.uModelSh.value = shRT.depthTexture; terrainU.uModelShOn.value = 1;
      // fine map: around Challenger (and anyone beside it) while the camera is within 250 m of it; otherwise around the
      // crew when they stand within 80 m, so their shadows (and the ones they cast on themselves) are crisp too
      const lm = modelList[0], here = crew.filter(m => m.visible && Math.hypot(m.userData.at[0] - p.x, m.userData.at[1] - p.y) < 80);
      let mid = null, half = 6.5, range = 8;
      if (Math.hypot(p.x, p.y) < 250 && p.alt < 300) mid = new T.Vector3(0, lm.userData.h / 2, 0).applyQuaternion(lm.quaternion).add(lm.position);
      else if (here.length) {
        mid = new T.Vector3(); here.forEach(m => mid.add(m.position)); mid.divideScalar(here.length); mid.y += 1;
        half = 1.6 + Math.max(...here.map(m => Math.hypot(m.position.x - mid.x, m.position.z - mid.z))); range = half + 2;
      }
      if (mid) {
        fineLM.position.copy(lm.position); fineLM.quaternion.copy(lm.quaternion);
        fineCrew.forEach((s, i) => { s.visible = crew[i].visible; s.position.copy(crew[i].position); s.quaternion.copy(crew[i].quaternion); });
        terrainU.uFineMat.value.copy(shadowPass(fineRT, fineCam, fineScene, mid, half, range, sunT));
        terrainU.uFineSh.value = fineRT.depthTexture; terrainU.uFineOn.value = 1;
      }
      // texel sizes (for the normal offset) and depth biases: 0.17 m in the coarse map, 1.6 cm in the fine one
      terrainU.uShParm.value.set(90 / 1024, 2 * half / 1024, 0.17 / 140, 0.016 / (2 * range));
    }
    terrainU.uSun.value.set(sun[0], sun[1], sun[2]); sunMat.uniforms.uDir.value.copy(sunT);
    renderer.render(scene, camera);
  }

  // Rest a model on the ground: fit a plane through the terrain under its feet (footpads, wheels), tilt to it, and lower
  // it until no foot floats (the rest press a few centimetres into the soil, as the real footpads did).
  const yUp = new T.Vector3(0, 1, 0), nrm = new T.Vector3();
  function placeModel(mdl, p, camZ) {
    const [mx, my] = mdl.userData.at, feet = mdl.userData.feet;
    let z0 = cpu.sample(mx, my), bx = 0, by = 0, drop = 0;
    if (feet) {
      const hs = feet.map(([u, v]) => cpu.sample(mx + u, my + v)), k = feet.length;
      // least squares z = z0 + bx u + by v, on deviations from the means (heights here are about -2.6 km, so an
      // uncentred fit would turn a few centimetres of asymmetry in the feet into metres of tilt)
      let mu = 0, mv = 0, mh = 0; feet.forEach(([u, v], i) => { mu += u / k; mv += v / k; mh += hs[i] / k; });
      let suu = 0, svv = 0, suv = 0, suh = 0, svh = 0;
      feet.forEach(([u, v], i) => { const du = u - mu, dv = v - mv, dh = hs[i] - mh; suu += du * du; svv += dv * dv; suv += du * dv; suh += du * dh; svh += dv * dh; });
      const det = suu * svv - suv * suv || 1; bx = (suh * svv - svh * suv) / det; by = (svh * suu - suh * suv) / det; z0 = mh - bx * mu - by * mv;
      drop = Math.min(0, ...feet.map(([u, v], i) => hs[i] - (z0 + bx * u + by * v)));
    }
    if (mdl.userData.upright) mdl.quaternion.setFromAxisAngle(yUp, -mdl.userData.face);   // people stand plumb, turned to face
    else { nrm.set(-bx, 1, -by).normalize(); mdl.quaternion.setFromUnitVectors(yUp, nrm); }
    mdl.position.set(mx - p.x, surfZ(mx, my, z0 + drop) - camZ, my - p.y);
  }
  function setLight(id) {
    const l = LIGHTS.find(x => x.id === id); if (!l || l === light) return;
    light = l; startBake(); bakeStep(Infinity); applyCrew();
  }
  // where the crew stand: [{x, y, face}] in plane metres (face: 0 east, pi/2 south), one entry per astronaut
  // ([Cernan, Schmitt]); a missing entry hides that one. Nobody is outside in the landing light.
  let crewWant = [];
  function setCrew(list) { crewWant = list || []; applyCrew(); }
  function applyCrew() {
    const out = light.id !== 'landing';
    crew.forEach((m, i) => {
      const c = crewWant[i]; m.userData.want = !!c && out; if (!c) return;
      const f = c.face, cs = Math.cos(f), sn = Math.sin(f);
      m.userData.at = [c.x, c.y]; m.userData.face = f;
      m.userData.feet = [-0.13, 0.13].map(b => [0.06 * cs - b * sn, 0.06 * sn + b * cs]);   // boots: 6 cm forward, 13 cm either side
    });
  }
  // test hook (headless checks): uniforms, the shadow atlas and its layout
  window.LunaValleyDev = { u: terrainU, renderer, get atlas() { return atlas; }, get rects() { return rects; }, redraw: () => { lastDraw = 0; }, models: modelList, sample: cpu.sample, surfZ, get lm() { return lmState; }, get lmReady() { return lmReady; } };
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); ready = false; });
  canvas.addEventListener('webglcontextrestored', () => {
    for (const k in meshes) delete meshes[k];   // their arrays were freed after upload: build new ones
    terrain.geometry = fan(2, 2).g;
    for (let i = 0; i < NL; i++) if (terrainU['hT' + i].value) terrainU['hT' + i].value.needsUpdate = true;
    for (const k of ['uCol', 'uWac', 'uNac']) if (terrainU[k].value) terrainU[k].value.needsUpdate = true;
    if (modelU.uDecal.value) modelU.uDecal.value.needsUpdate = true;
    startBake(); ready = !!atlas;
  });
  return {
    get kind() { return mode; }, canvas, load, draw, path: cpu.path, sample: cpu.sample, get layers() { return cpu.layers; },
    get lights() { return mode === 'gpu' ? LIGHTS : null; }, get lander() { return mode === 'gpu' ? lmState : 'simple'; }, setCrew: list => { if (mode === 'gpu') setCrew(list); }, get light() { return light; }, setLight, setRelief: k => { terrainU.uRelief.value = k; }, get baking() { return bakeQueue.length > 0; },
  };
}
