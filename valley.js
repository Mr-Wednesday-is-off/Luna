/* Luna, Expeditions: the Taurus-Littrow terrain renderer used by expeditions.js.
   A CPU height-field ray caster over seven nested grids around Challenger (expedition/range0-6.png): 2.2 km, 320 m,
   46 m and 12.5 m per pixel from the lab's LOLA/SLDEM and LROC NAC terrain, 5 m straight from the NAC stereo model
   (it matches terrain/r5/apollo17c.png to within a metre), and 0.5 m and 6 cm layers of invented fine detail. The
   blue channel holds pre-shaded brightness, so the lighting is fixed. The flight path is cinematic: it starts at the
   command module's ~111 km orbit and dives far more steeply than Challenger's real powered descent from ~15 km. */
// South-positive, east-positive tangent-plane coordinates in metres at Challenger.
// Eight-bit blue is shaded radiance. The other two channels store a signed elevation.
window.Valley=function(canvas){
 const ctx=canvas.getContext('2d',{alpha:false}),layers=[],steps=[2200,320,46,12.5,5,.5,.06],
 unit=[.5,.25,.125,.0625,.0625,.01,.005],base=[0,0,0,-1700,-2500,-2633,-2627],R=1737400;
 const clamp=(v,a=0,b=1)=>Math.min(b,Math.max(a,v)),smooth=v=>{v=clamp(v);return v*v*(3-2*v)};
 let fine5=1,fine6=1;
 let img,scale=.68,slow=0,fast=0,light=0,loading,visible=0;
 async function load(progress){
  if(loading)return loading;
  return loading=(async()=>{
   let count=0;
   const queue=steps.map((_,i)=>i);
   async function read(){
    while(queue.length){
     const i=queue.shift();if(!layers[i]){
      const res=await fetch('expedition/range'+i+'.png');
      if(!res.ok)throw Error('Missing elevation grid');
      const bm=await createImageBitmap(await res.blob(),{colorSpaceConversion:'none'}),n=bm.width,
      cv=document.createElement('canvas');cv.height=cv.width=n;
      const c=cv.getContext('2d');c.drawImage(bm,0,0);bm.close();
      const d=c.getImageData(0,0,n,n).data,h=new Float32Array(n*n),b=new Uint8Array(n*n);
      for(let j=0;j<n*n;j++){h[j]=base[i]+(256*d[j*4]+d[j*4+1]-32768)*unit[i];b[j]=d[j*4+2]}
      layers[i]={h,b,n,k:1/steps[i],span:(n/2-2)*steps[i]};cv.height=cv.width=1;
     }
     progress(++count);
    }
   }
   await Promise.all([read(),read()]);harmonize(5);harmonize(6);visible=layers.length;
  })().catch(e=>{loading=null;throw e});
 }
 // The 0.5 m and 6 cm layers are invented detail. Keep only their small features (under about two cells of the layer
 // below) and rest them on that layer, so they cannot contradict the measured 5 m NAC terrain. Raw, the 0.5 m layer put
 // Challenger in a crater about 100 m wide and 14 m deep that the 5 m data does not show; its edge was a 7 m step.
 function harmonize(i){
  const g=layers[i],c=layers[i-1],n=g.n,st=steps[i],r=Math.max(2,Math.round(steps[i-1]/st)),h=g.h,tmp=new Float32Array(n);
  const blur=a=>{const out=Float32Array.from(a),run=(get,set)=>{for(let line=0;line<n;line++)for(let pass=0;pass<2;pass++){let s=0;for(let k=-r;k<=r;k++)s+=get(line,Math.min(n-1,Math.max(0,k)));
     for(let j=0;j<n;j++){tmp[j]=s/(2*r+1);s+=get(line,Math.min(n-1,j+r+1))-get(line,Math.max(0,j-r))}for(let j=0;j<n;j++)set(line,j,tmp[j])}};
    run((l,j)=>out[l*n+j],(l,j,v)=>out[l*n+j]=v);run((l,j)=>out[j*n+l],(l,j,v)=>out[j*n+l]=v);return out};
  // The blue channel is shading baked from these heights: 2x vertical exaggeration, Sun in the east 35 degrees up,
  // b = 8.5 + 211 x hillshade (fitted, r 0.91-0.92), plus a remainder that darkens hollows. Rebuilt below to match.
  const S=[.819,0,.574],shade=a=>{const o=new Float32Array(n*n);for(let v=1;v<n-1;v++)for(let u=1;u<n-1;u++){const t=v*n+u,gx=(a[t+1]-a[t-1])/st,gy=(a[t+n]-a[t-n])/st;o[t]=Math.max(0,(S[2]-gx*S[0]-gy*S[1])/Math.sqrt(gx*gx+gy*gy+1))}return o};
  const hs0=shade(h),low=blur(h);
  for(let v=0;v<n;v++)for(let u=0;u<n;u++){
   const X=(u-n/2)*st*c.k+c.n/2,Y=(v-n/2)*st*c.k+c.n/2,a=X|0,b=Y|0,fx=X-a,fy=Y-b,t=a+b*c.n,
   base=(c.h[t]*(1-fx)+c.h[t+1]*fx)*(1-fy)+(c.h[t+c.n]*(1-fx)+c.h[t+c.n+1]*fx)*fy;
   // the descent engine's exhaust swept the ground under Challenger: no invented relief within 6 m, full by 12 m
   const rr=Math.hypot(u-n/2,v-n/2)*st,q=Math.min(1,Math.max(0,(rr-6)/6)),keep=q*q*(3-2*q);
   h[v*n+u]=base+keep*(h[v*n+u]-low[v*n+u]);
  }
  // shading: hillshade of the corrected heights, plus only the small-scale part of the old remainder (its grain)
  const hs1=shade(h),rest=new Float32Array(n*n);for(let t=0;t<n*n;t++)rest[t]=g.b[t]-(8.5+211*hs0[t]);
  const restLow=blur(rest);
  for(let t=0;t<n*n;t++)g.b[t]=Math.max(0,Math.min(255,Math.round(8.5+211*hs1[t]+rest[t]-restLow[t])));
 }
 function sample(x,y,limit=6){
  const radius=Math.max(Math.abs(x),Math.abs(y));let l=0,w=1;
  for(let i=Math.min(limit,visible-1);i>0;i--)if(radius<layers[i].span){l=i;break}
  let h=0;light=0;
  for(let z=l;z>=0;z--){
   const g=layers[z],n=g.n,X=x*g.k+n/2,Y=y*g.k+n/2;
   if(X<0||Y<0||X>=n-1||Y>=n-1){light=5;return -9000}
   const u=X|0,v=Y|0,t=u+v*n,fx=X-u,fy=Y-v,
   mix=z===0?1:smooth((g.span-radius)*(z>=5?2.6:8)/g.span)*(z===6?fine6:z===5?fine5:1),
   a=(1-fx)*(1-fy)*mix*w,b=fx*(1-fy)*mix*w,c=(1-fx)*fy*mix*w,d=fx*fy*mix*w;
   h+=a*g.h[t]+b*g.h[t+1]+c*g.h[t+n]+d*g.h[t+n+1];
   light+=a*g.b[t]+b*g.b[t+1]+c*g.b[t+n]+d*g.b[t+n+1];
   if(mix===1)break;w*=1-mix;
  }
  return h;
 }
 // Cubic Hermite interpolation of log altitude and horizontal range.
 const keys=[[0,111000,244000,-36,270],[.17,62000,124000,-37,274],[.32,32300,43000,-30,275],[.46,6600,12100,-24,269],[.60,1650,4050,-16,264],[.71,470,1510,-12,265],[.81,116,362,-11,270],[.91,25,71,-13,274],[.97,4,24,-3,272],[1,1.7,19,3,270]];
 function path(t){
  let k=0;while(k<keys.length-2&&keys[k+1][0]<t)k++;
  const a=keys[k],b=keys[k+1],span=b[0]-a[0],u=clamp((t-a[0])/span),m=u*u*(3-2*u);
  const at=j=>{
   const f=i=>j<=2?Math.log(keys[i][j]):keys[i][j];
   const slope=i=>i===keys.length-1?0:(f(i+1)-f(Math.max(0,i-1)))/(keys[i+1][0]-keys[Math.max(0,i-1)][0]);
   const v=f(k)*(1-m)+f(k+1)*m+span*u*(1-u)*((1-u)*slope(k)-u*slope(k+1));
   return j<=2?Math.exp(v):v;
  };
  const d=at(2),yaw=at(4)*Math.PI/180;
  return {x:-d*Math.sin(yaw),y:d*Math.cos(yaw),alt:at(1),yaw,pitch:at(3)*Math.PI/180};
 }
 function draw(p,moving){
  const start=performance.now(),q=Math.min(moving?scale:1.35, (moving?920:1750)/Math.max(innerWidth,innerHeight)),W=Math.max(1,Math.round(innerWidth*q)),H=Math.max(1,Math.round(innerHeight*q));
  if(!img||W!==canvas.width||H!==canvas.height){canvas.width=W;canvas.height=H;img=ctx.createImageData(W,H)}
  const pixels=new Uint32Array(img.data.buffer);pixels.fill(0xff000000);
  const {x,y,alt,yaw,pitch}=p;
  fine5=smooth((650-alt)/490);fine6=smooth((95-alt)/71);
  const eye=sample(x,y)+alt;
  const f=Math.max(H*.89,W*.55),horizon=H*.5+f*Math.tan(pitch),cs=Math.cos(yaw),sn=Math.sin(yaw);
  // March the height field outward. Front-to-back columns clip distant terrain at the actual skyline.
  const maxD=Math.min(1430000,Math.sqrt(2*R*(alt+7100))*1.37),startD=Math.max(.3,alt*.36);
  const quality=moving?1.85:1.05,delta=quality/f,minStep=alt>60000?450:alt>5000?35:alt>600?6:alt>50?1:.045;
  for(let i=0;i<W;i++){
   const sx=(i-W*.5)/f,ux=sn+cs*sx,uy=-cs+sn*sx,vv=1+sx*sx;
   let top=H,prev=0;
   for(let d=startD;d<maxD;d+=Math.max(minStep,d*delta,Math.min(d*(moving?.025:.012),d*d/(f*(alt+8))*quality))){
    const xx=x+ux*d,yy=y+uy*d,rr=d*d*vv;
    if(rr>=R*R*.995)break;
    const drop=rr/(R+Math.sqrt(R*R-rr));
    const ht=sample(xx,yy),row=Math.max(0,Math.min(H,Math.floor(horizon+(eye-ht+drop)*f/d)));
    if(row<top){
     const br=Math.min(246,light),span=top-row;
     for(let j=top-1;j>=row;j--){
      const col=span>1&&prev?br+(prev-br)*(j-row)/span:br;
      const grain=alt<70&&d<160 ? ((((i*137+j*451)^(i*j*13))&31)-15)*.20*(1-alt/70) : 0;
      const v=Math.max(0,(col+grain+.45)|0);
      pixels[i+W*j]=0xff000000|((v*.968|0)<<16)|((v*.994|0)<<8)|v;
     }
     if(row===0)break;top=row;
    }
    prev=light;
   }
  }
  ctx.putImageData(img,0,0);
  // Simplified life-size equipment. Project the feet, struts, foil panels and antenna in the same camera.
  function project(X,Y,Z){
   const a=X-x,b=Y-y,d=a*sn-b*cs;
   if(d<.4)return null;
   return [W/2+(a*cs+b*sn)*f/d,horizon+(eye-Z+(a*a+b*b)/(2*R))*f/d,d];
  }
  function model(X,Y,kind){
   const z=sample(X,Y),o=project(X,Y,z);
   if(!o||o[2]>1000||o[0]<-W||o[0]>2*W)return;
   // points within a metre of the ground follow it, so footpads and wheels rest on the local surface
   // sg = -1 turns the model round (the lunar module is drawn with its hatch toward +x, and Challenger's faced west)
   let sg=1;const P=(u,v,h)=>(u*=sg,v*=sg,project(X+u,Y+v,(h<1&&(u||v)?z+(sample(X+u,Y+v)-z)*(1-h):z)+h));
   function poly(c,...vs){
    if(vs.some(v=>!v))return;ctx.fillStyle=c;ctx.beginPath();vs.forEach(([a,b])=>ctx.lineTo(a,b));ctx.closePath();ctx.fill()
   }
   function rod(a,b,w,c){if(!a||!b)return;ctx.strokeStyle=c;ctx.lineWidth=Math.max(.65,w*f/o[2]);ctx.beginPath();ctx.moveTo(...a.slice(0,2));ctx.lineTo(...b.slice(0,2));ctx.stroke()}
   function drum(u,v,z0,z1,r1,r2,n,colors){
    const ring=(i,r,z)=>P(u+r*Math.cos(i*2*Math.PI/n),v+r*Math.sin(i*2*Math.PI/n),z);
    const faces=Array.from({length:n},(_,i)=>[ring(i,r1,z0),ring(i+1,r1,z0),ring(i+1,r2,z1),ring(i,r2,z1)]);
    faces.map((vs,i)=>({vs,c:colors[i%colors.length],d:vs.reduce((s,v)=>s+(v?v[2]:0),0)})).sort((a,b)=>b.d-a.d).forEach(a=>poly(a.c,...a.vs));
    if(eye>z+z1)poly(colors[0],...faces.map(v=>v[3]));
   }
   const gold=['#cea04f','#ffda76','#9d581a','#573510','#815016','#f1ba57','#b86d18','#fff0c6'],metal=['#bcb9b0','#f1eee5','#83807a','#373635','#181818','#676865'];
   if(kind===0){
    poly('#0009',P(-2,-2,0),P(1,-2,0),P(-5,2,0),P(-16,3,0),P(-18,0,0));
    sg=-1;
    // windows, hatch and ladder face +x in the model (west once turned): drawn last when that side faces the camera,
    // first otherwise, so the stages cover them (this renderer paints in order, without a depth buffer)
    const front=sg*(x-X)>0,hatchSide=()=>{
     for(let s of [-1,1]){
      poly('#10141a',P(1.62,s*.2,5.08),P(1.54,s*1.12,5.02),P(1.68,s*.19,4.36));
      rod(P(1.51,s*.2,6),P(1.47,s*.82,6.84),.04,'#ddd');
     }
     poly('#4b4b47',P(1.69,-.43,3.32),P(1.69,.43,3.32),P(1.73,.45,4.27),P(1.73,-.45,4.27));
     poly('#b8b6ab',P(1.72,-.37,3.4),P(1.72,.37,3.4),P(1.75,.4,4.2),P(1.75,-.4,4.2));
     for(let j=0;j<3;j++)rod(P(1.76,-.28,3.55+j*.1),P(1.76,.28,3.55+j*.1),.026,'#3e4444');
     for(let v of [-.3,.3])rod(P(4.3,v,.28),P(2.15,v,3.2),.055,'#aea9a0');
     for(let j=0;j<9;j++)rod(P(4.15-j*.22,-.27,.42+j*.27),P(4.15-j*.22,.27,.42+j*.27),.045,'#fff');
    };
    if(!front)hatchSide();
    drum(0,0,.35,1.4,.74,.36,10,metal);drum(0,0,1.2,2.94,2.17,2.14,8,gold);
    for(let i=0;i<4;i++){const u=Math.cos(i*1.5708),v=Math.sin(i*1.5708);
     const end=P(u*4.3,v*4.3,.13);rod(P(1.9*u,1.9*v,2.7),end,.16,'#efcc84');
     for(const a of [-1,1])rod(P(1.7*u+a*v,1.7*v-a*u,1.1),P(3.67*u,3.67*v,.84),.07,'#fff2c5');
     drum(4.3*u,4.3*v,0,.16,.49,.38,8,gold);
    }
    // Foil seams, equipment bays, cabin doors and ladder
    if(o[2]<170){
     for(let i=0;i<8;i++){
      const a=i*Math.PI/4,b=a+Math.PI/4;
      if(sg*((x-X)*Math.cos(a+.39)+(y-Y)*Math.sin(a+.39))<2)continue;
      const face=(t,h)=>P(2.16*(Math.cos(a)*(1-t)+Math.cos(b)*t),2.16*(Math.sin(a)*(1-t)+Math.sin(b)*t),h);
      for(let j=0;j<8;j++)for(let k=0;k<6;k++){
       let t=j/8,h=1.25+k*.27;
       poly((j*17+k*23+i)%3?'#fff4b538':'#4b160b50',face(t,h),face(t+.125,h+.08),face(t+.0625,h+.31));
      }
      poly('#191810',face(.09,2.68),face(.92,2.68),face(.94,2.92),face(.08,2.92));
      rod(face(.02,1.22),face(.02,2.91),.04,'#5b3f2b');
     }
    }
    drum(0,0,2.95,3.3,1.67,1.44,8,metal);
    drum(0,0,3.3,5.04,1.52,1.71,8,metal);drum(0,0,5.04,6.1,1.71,.85,8,metal);
    if(front)hatchSide();
    for(let s of [-1,1]){
       drum(.06,s*1.44,3.54,4.86,.62,.54,7,metal);
       rod(P(.2,s*1.15,4.9),P(.15,s*1.65,5.6),.062,'#efe7d1');
    }
    rod(P(-.65,0,6),P(-.65,0,7.1),.055,'#999');drum(-.65,0,6.72,7.13,.13,.56,9,metal);
   }else if(kind===1){
    drum(0,0,.35,.73,1.4,1.38,4,gold);
    for(const u of [-1,1])for(const v of [-.85,.85])drum(u,v,.04,.66,.31,.31,8,['#272827','#545454']);
    rod(P(.9,0,.62),P(.9,0,2),.06,'#fff');drum(.9,0,1.72,2,.1,.43,8,metal);
   }else{drum(0,0,0,.55,.47,.43,4,metal);rod(P(0,0,0),P(0,0,1.65),.05,'#bbb')}
  }
  model(-192,-36,2);model(132,43,1);model(0,0,0);
  // Flag and surface electrical properties transmitter
  for(const [ex,ey,type] of [[-5.4,-18.2,1],[129,-26.7,0]]){
   let z=sample(ex,ey),foot=project(ex,ey,z),peak=project(ex,ey,z+2.3);
   if(!peak||!foot||peak[2]>300)continue;
   ctx.strokeStyle='#d3d2ce';ctx.lineWidth=Math.max(1,f*.033/peak[2]);
   ctx.beginPath();ctx.moveTo(foot[0],foot[1]);ctx.lineTo(peak[0],peak[1]);ctx.stroke();
   if(type){
    const len=f*1.48/peak[2];
    for(let i=0;i<13;i++){ctx.fillStyle=i%2?'#eee':'#9e3931';ctx.fillRect(peak[0],peak[1]+i*len/21,len,len/21+.3)}
    ctx.fillStyle='#172c4c';ctx.fillRect(peak[0],peak[1],len*.43,len/3)
   }else{ctx.fillStyle='#ddd';ctx.fillRect(foot[0]-f*.35/peak[2],foot[1]-f*.39/peak[2],f*.7/peak[2],f*.39/peak[2])}
  }
  if(moving){
   const dt=performance.now()-start;slow=dt>34?slow+1:0;fast=dt<19?fast+1:0;
   if(slow>=4||fast>=30){scale=clamp(scale*(slow>=4?.84:1.08),.30,1.1);slow=fast=0}
  }
 }
 return {load,draw,path,sample,layers};
};

