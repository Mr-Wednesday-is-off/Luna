/* Luna, Expeditions: Apollo 17 flight and traverses, south-pole light and shadow, and a terrain profile tool.
   Opened from the header button or the Apollo 17 card. Talks to the atlas through window.lunarBridge (index.html):
   freeze() pauses the globe while this is open, observe() hands over to the surface view.
   Station positions follow Haase et al. 2019 (Earth and Space Science, doi:10.1029/2018EA000408). */
(()=>{
'use strict';
// the GPU renderer (valleygl.js) when WebGL 2 works, else the CPU one; a failed GPU start swaps in a fresh #view17
const $=s=>document.querySelector(s), pane=$('#missions'),valley=(window.ValleyGL&&!/[?&]valley=cpu/.test(location.search)&&ValleyGL($('#view17')))||Valley($('#view17')),canvas=$('#view17'),
 D=Math.PI/180,R=1737400,clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),pad=v=>String(v).padStart(2,'0'),
 distance=x=>x<1000?Math.round(x)+' m':(x/1000).toFixed(x>1e5?0:2)+' km',
 coords=(a,b)=>Math.abs(a).toFixed(3)+'°'+(a>=0?'N':'S')+'  '+Math.abs(b).toFixed(3)+'°'+(b>=0?'E':'W'),
 facts=arr=>arr.map(([k,v])=>'<div><small>'+k+'</small><b>'+v+'</b></div>').join(''),
 pos=(el,e)=>{let r=el.getBoundingClientRect();return [(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height]},
 app=window.lunarBridge;
const stops=[
 ['Challenger',20.19091,30.77168,'Cernan and Schmitt landed here on 11 December 1972. The valley floor is made of basalt from ancient lava flows.','140-21369'],
 ['Steno',20.15690,30.78653,'The astronauts raked up samples beside a small crater northwest of Steno.','134-20425'],
 ['South Massif',20.09916,30.53033,'Near Nansen, 7.4 km from the lander, the crew sampled three boulders that came down from the massif.','137-20954'],
 ['Lara',20.17402,30.56556,'A double core sampled the pale mantle of debris near the Lee–Lincoln scarp.','138-21168'],
 ['Shorty',20.21532,30.62427,'Schmitt spotted orange soil on the crater rim. Sample 74220 contains tiny beads of volcanic glass.','137-21011'],
 ['Camelot',20.18572,30.72611,'The crew collected rocks in the boulder field on the southwest rim of Camelot.','145-22180'],
 ['North Massif',20.28993,30.79997,'A boulder rolled about a kilometer down the slope and broke into five pieces. The astronauts sampled the blocks.','146-22294'],
 ['North Massif east',20.29104,30.81714,'About 490 m east of Station 6, the crew collected more rocks on the lower slope.','146-22354'],
 ['Sculptured Hills',20.27663,30.87753,'The astronauts dug a trench, sampled a boulder and rolled it downhill.','146-22390'],
 ['Van Serg',20.23141,30.83264,'The final geology stop exposed pale material beneath the rocky ejecta. The crew collected a double core.','142-21805'],
 ['ALSEP',20.19209,30.76492,'A suite of instruments monitored the Moon after the crew returned home.','147-22576'],
 ['SEP transmitter',20.19179,30.77620,'The surface electrical properties experiment sent radio waves into the ground. A receiver rode on the rover.','134-20445'],
 ['Rover parking',20.18948,30.77634,'Cernan parked the rover east of Challenger so its television camera could follow liftoff.','140-21369'],
 ['Flag',20.19151,30.77149,'The crew raised the flag a short walk north of the lunar module.','140-21366']
];
// The story on each stop's card (sources in VALIDATION.md)
const stories=[
 'They stayed three days and spent 22 hours outside, longer than any other Apollo crew. Cernan was the last one back up the ladder. No one has walked on the Moon since.',
 'Before setting off, Cernan caught a hammer from his pocket on the rover\'s fender and tore it off. His tape repair failed on this first trip, and the wheel showered them with dust. The next morning they made a new fender from four taped-together maps.',
 'This was the farthest they went from the lander. The boulder in front of you stands for the first one they sampled: about 2 m across, 1 m high, and made of layers. Another boulder gave them dunite, a rare rock that formed deep inside the young Moon.',
 'Schmitt lost his balance here and tumbled into the dust. Mission Control joked that the Houston ballet had called for him, so the spot is known as Ballet Crater. The bottom half of the core was sealed on the Moon and kept shut until March 2022, when scientists had better tools to study it.',
 'Walking toward the big boulder, Schmitt saw that his boots had turned up orange soil. He lifted his gold visor to be sure the color was real. The patch was about 1 m wide and 4 m long, so he dug a trench across it. The color comes from tiny beads of glass, sprayed out by a fountain of lava about 3.6 billion years ago. Much later, the impact that made Shorty dug them up again.',
 'Camelot is the largest crater they visited. The impact threw these blocks of old lava up from under the valley floor. The crew chipped pieces off the boulders and scooped soil from the top of one.',
 'Before it broke, this rock was about 18 m long, bigger than a city bus. The gap between the two halves is about 1 m wide. Cernan later wished he had written his daughter\'s name in the dust on it. Astronaut Alan Bean painted it with her name there, and people now call it Tracy\'s Rock.',
 'A quick stop. The boulder in front of you is about 3 m across. It holds chunks of very old rock, caught inside younger rock that was melted by a giant impact.',
 'On the way back down to the rover, Schmitt hopped from side to side and pretended to ski, making the swooshing sounds himself. "Little hard to get a good hip rotation," he said.',
 'Schmitt named this crater after the pen name of a Harvard professor who wrote joke science papers. They expected the impact to have dug up lava from below. Instead they found crumbly rock made of soil that impacts had squeezed together.',
 'These instruments measured heat leaking out of the Moon, its very thin gases, and shaking in the ground. NASA switched the station off in 1977.',
 'Moon soil is so dry that radio waves pass a long way through it. Tests like this one helped show how little water the ground here holds.',
 'A controller in Houston tilted this camera by remote control to follow the lander up. He had to send each command early, because radio signals take over a second to reach the Moon. Near here, Cernan wrote his daughter Tracy\'s initials in the dust.',
 'This flag had hung in Mission Control since Apollo 11, the first Moon landing. The crew carried it here for the last one.'
];
const routes=[[0,1,0],[0,2,3,4,5,0],[0,6,7,8,9,0],[0,10,11,12,13]];
// Rockier ground round some stops, going by what the crew met there (see the stories above): [stop, radius m, extra rocks]
const ROCKY=[[2,160,2],[4,110,.6],[5,130,4],[6,190,2.5],[7,150,1.5],[8,120,.5],[9,110,2.5]];
const lat0=stops[0][1],lon0=stops[0][2],sx=R*D*Math.cos(lat0*D),sy=R*D;
function xy(lat,lon){const a=lat*D,l=(lon-lon0)*D,b=lat0*D;return [R*Math.cos(a)*Math.sin(l),R*(Math.sin(b)*Math.cos(a)*Math.cos(l)-Math.cos(b)*Math.sin(a))]}
function ll(x,y){let z=Math.sqrt(Math.max(0,R*R-x*x-y*y)),b=lat0*D;return [Math.asin((z*Math.sin(b)-y*Math.cos(b))/R)/D,lon0+Math.atan2(x,z*Math.cos(b)+y*Math.sin(b))/D]}
let current,ready=false,play=false,u=0,last=0,rover=null,drive=false,dirty=true,drag=null,auto=false,raf=0;
let route=1,stop=3,epoch=0;
function busy(t){$('#expToast').textContent=t}
function size(){pane.style.setProperty('--exp-top',$('.expHead').offsetHeight+'px');dirty=true}
function go(id){
 if(!pane.hidden&&current===id&&ready&&id==='flight17')return;
 current=id;epoch++;play=false;drive=false;auto=false;dirty=true;busy('');pane.hidden=false;
 document.querySelectorAll('[data-exp]').forEach(b=>{const active=b.dataset.exp===id;$('#'+b.dataset.exp).hidden=!active;b.setAttribute('aria-pressed',active)});
 size();if(app)app.freeze(true);
 if(id==='flight17'||id==='rover17'){
   if(!ready)busy('Loading the valley…');
   valley.load(n=>{if(['flight17','rover17'].includes(current))busy('Preparing terrain · '+n+' / 7')}).then(()=>{
    ready=true;sunUI();if(!['flight17','rover17'].includes(current))return;busy('');
    if(current==='rover17')journal();else{if(auto)play=true;dirty=true}
   }).catch(()=>busy('Could not load the valley. Select Apollo 17 to retry.'));
 }
 if(id==='polar17')polarInit().catch(()=>busy('Unable to load polar terrain. Reopen South pole to retry.'));
 if(id==='measure17')measure();
 cancelAnimationFrame(raf);raf=requestAnimationFrame(tick);
}
function close(){
 play=drive=false;current=null;epoch++;cancelAnimationFrame(raf);pane.hidden=true;
 if(app){app.freeze(false);$('#missionsButton').focus()}
}
async function observe(lat,lon,name,ms,yaw){
 if(!app)return;
 play=drive=false;busy('Opening the surface observer…');
 const ticket=epoch;
 const ok=await app.observe(lat,lon,name,ms,yaw);
 if(ticket!==epoch){if(window.LunaObs?.active)LunaObs.exit();return}
 if(ok){close();history.replaceState(null,'','#stand')}else busy('Could not start the surface observer.');
}
$('#leaveExp').onclick=close;
if(!app){$('#leaveExp').hidden=true;$('#sky17').hidden=$('#poleVisit').hidden=true}
$('#missionsButton').onclick=()=>go('flight17');
document.querySelectorAll('[data-exp]').forEach(b=>b.onclick=()=>go(b.dataset.exp));
addEventListener('resize',()=>{if(!pane.hidden)size()});
addEventListener('keydown',e=>{
 if(pane.hidden)return;
 e.stopImmediatePropagation();
 if(e.key==='Escape'){e.preventDefault();close()}
 if(e.code==='KeyD'&&e.shiftKey)speedOn=!speedOn,$('#speed17').hidden=!speedOn;   // speed readout
 if(e.code==='Space'&&current==='flight17'&&!rover&&e.target===document.body){e.preventDefault();$('#expGo').click()}
},true);
document.addEventListener('visibilitychange',()=>{last=0;drive=false});
const duration=44;
let speedOn=/[?&]debug=1\b/.test(location.search),pace=0,lastMove=0;
{const d=document.createElement('div');d.id='speed17';d.hidden=!speedOn;d.style.cssText='position:absolute;left:50%;bottom:10px;transform:translateX(-50%);font:12px/1.4 ui-monospace,monospace;color:#cfe6ff;background:#000a;padding:3px 8px;border-radius:6px;pointer-events:none;z-index:5';d.textContent='Fly or drive to measure speed';$('#flight17').append(d)}
function speed(now,moving){
 if(moving&&lastMove){const dt=now-lastMove;pace=pace?pace+(dt-pace)*.06:dt}lastMove=moving?now:0;if(!speedOn||!pace)return;
 const s=valley.stats;$('#speed17').textContent=Math.round(1000/pace)+' frames per second'+(s?' · detail '+(s.quality+1)+' of 3 · '+s.rocks.toLocaleString('en-US')+' rocks':' · simple renderer');
}
// The crew at each stop (3D renderer only; illustrative figures and poses). At the geology stops Schmitt works a few
// metres ahead and Cernan stands farther off; at the equipment stops one of them stands beside it (the other is taking
// the picture); at Challenger they are at the foot of the ladder and by the equipment bay. The renderer hides them in
// the landing light: nobody went outside until about four hours after touchdown.
let atStop=0,stopCam=null;
// Stops with something particular to see. Offsets are metres east and south of the station. The camera and crew are
// placed round it; its size follows the record, its exact spot and shape are approximate.
// Shorty: the strip runs along the crest of the south rim, which here heads southeast (its trench ran SW-NE).
const SCENES={
 2:{blocks:[[2,-7,1,.8,.4,1,.3]],cam:[0,0],look:[2,-7],crew:[[4.6,-8.6],[.1,-6.4]]},
 4:{orange:[5,-17,.49],blocks:[[-3.4,-21.4,2,.8,.5,1.9,.6]],cam:[8.2,-10.6],look:[4.2,-18],crew:[[-.4,-18.4],[4.6,-19.2]]},
 6:{blocks:[[-3.4,-20,4.7,.72,.15,5,.8],[-2.4,-14.1,4.1,.68,.1,4.2,.55],[5.4,-21.5,2.6,.8,.9,3,.8],[7,-7.6,1.7,.8,2,1.7,.3]],cam:[15,-13.6],look:[-1,-18.4],crew:[[4.6,-10.6],[3.6,-17.6]]},
 7:{blocks:[[1.5,-8,1.55,.85,.7,1.7,.8]],cam:[0,0],look:[1.5,-8],crew:[[4.8,-9.4],[-1.3,-7]]}
};
const at=(i,d)=>{const [x,y]=xy(stops[i][1],stops[i][2]);return[x+d[0],y+d[1]]};
function crewFor(i,r){
 const S=SCENES[i];if(S)return S.crew.map(c=>{const [x,y]=at(i,c),[lx,ly]=at(i,S.orange||S.blocks[0]);return{x,y,face:Math.atan2(ly-y,lx-x)}});
 const fx=Math.sin(r.yaw),fy=-Math.cos(r.yaw),rx=-fy,ry=fx,s=i%2?-1:1,face=(dx,dy)=>Math.atan2(dy,dx);
 if(i===0)return[{x:-5.3,y:.9,face:face(-6.7,9.1)},{x:-3.3,y:-3.6,face:face(3.3,3.6)}];
 if(i===13){const [x,y]=xy(stops[i][1],stops[i][2]);return[null,{x:x-.75,y:y+.25,face:face(.3,1)}]}
 if(i>=10){const [x,y]=xy(stops[i][1],stops[i][2]);return[null,{x:x+.7,y:y+(i===12?2.1:1.3),face:face(1,-.25)}]}
 return[{x:r.x+fx*10+rx*2.2*s,y:r.y+fy*10+ry*2.2*s,face:face(-fx*.85-rx*.5*s,-fy*.85-ry*.5*s)},
  {x:r.x+fx*7-rx*1.6*s,y:r.y+fy*7-ry*1.6*s,face:face(rx*.8*s-fx*.4,ry*.8*s-fy*.4)}];
}
function crewUpdate(){
 const g=!!valley.lights,nasa=valley.lander==='nasa',landing=g&&atStop===0&&valley.light.id==='landing';
 valley.setCrew?.(crewFor(atStop,stopCam),stopCam);
 // kept to four short lines: the stop card scrolls beyond that
 $('#gearNote').textContent=!g?'Illustrative equipment and ground detail below 5 m. The rover shows the final parking location.'
  :(landing?'No one is outside yet: choose a moonwalk under Sunlight to see the crew. ':'')+(nasa?'Lander: NASA\'s model at true size. ':'')
  +(landing?'Other equipment':'The astronauts'+(nasa?', other':',')+' equipment')+', rocks and small craters are illustrative'+(landing?'.':SCENES[atStop]?.orange?'. The orange patch is true to size; its exact spot is approximate.':SCENES[atStop]?'. The named boulder is true to size, not to shape.':'; the rover is where it was finally parked.');
}
function station(i=0){
 play=auto=false;u=1;const [name,lat,lon]=stops[i],[x,y]=xy(lat,lon);
 const gear=i>=10;
 // at the lander: stand 16 m to the southwest, where the ladder (on the west leg, as Challenger's was) and the sunlit side both show
 // equipment: stand 10 m east, looking west; the flag's cloth runs east-west, so look at it from the south instead
 rover=i===13?{x:x+.75,y:y+9,alt:1.7,yaw:0,pitch:.06}:i?{x:gear?x+10:x,y,alt:1.7,yaw:gear?Math.PI*1.5:Math.atan2(-x,y),pitch:.045}:{x:-12,y:y+10,alt:1.7,yaw:Math.atan2(12,10),pitch:.06};
 const S=SCENES[i];if(S){const [cx,cy]=at(i,S.cam),[lx,ly]=at(i,S.look);Object.assign(rover,{x:cx,y:cy,yaw:Math.atan2(lx-cx,cy-ly)})}
 // look at the crew: on a slope they stand higher or lower than the camera
 if(i&&i<10&&valley.ground){const c=crewFor(i,rover)[1],g=valley.ground(c.x,c.y),e=valley.ground(rover.x,rover.y);if(g!=null)rover.pitch=clamp((g-e-.7)/Math.hypot(c.x-rover.x,c.y-rover.y)+(S?.orange?.02:.13),-.3,.3);
  if(innerWidth<innerHeight)rover.pitch-=S?.orange?.22:.12}   // a phone's card covers the lower part of the view
 atStop=i;stopCam={...rover};crewUpdate();
 $('#stop17').textContent=name;$('#lead17').textContent=stops[i][3];$('#lead17').hidden=$('#story17').hidden=false;$('#story17 p').textContent=stories[i];$('#story17').open=innerWidth>760&&innerHeight>620;$('.journey').scrollTop=0;$('.journey').hidden=false;$('#flight17 .deck').hidden=true;$('#flight17').classList.add('stop');dirty=true;
}
valley.setPatches?.(ROCKY.map(([i,r,m])=>{const [x,y]=xy(stops[i][1],stops[i][2]);return{x,y,r,m}}));
{const all=Object.entries(SCENES),o=SCENES[4].orange,[ox,oy]=at(4,o);
 valley.setFeatures?.({orange:{x:ox,y:oy,a:o[2]},blocks:all.flatMap(([i,S])=>S.blocks.map(b=>{const [x,y]=at(+i,b);return{x,y,a:b[2],e:b[3],th:b[4],h:b[5],v:b[6],alb:.5}}))})}
window.LunaExpDev={pose:p=>{if(!rover)station();Object.assign(rover,p);dirty=true},station:i=>station(i)};   // test hook (headless checks): place the surface camera
function reset(){u=0;rover=null;valley.setCrew?.([]);$('.journey').hidden=true;$('#flight17 .deck').hidden=false;$('#flight17').classList.remove('stop');dirty=true}
$('#expGo').onclick=()=>{if(!ready){auto=!auto;$('#expGo').textContent=auto?'Pause':'Begin descent';return}play=!play;dirty=true};
$('#expLand').onclick=()=>{station();auto=false};
$('#expCue').oninput=e=>{u=e.target.value/1000;play=auto=false;dirty=true;if(u>=1)station()};
$('#again17').onclick=()=>{reset();play=true};
$('#routes17').onclick=()=>go('rover17');
$('#return17').onclick=()=>station();
$('#sky17').onclick=()=>observe(...ll(rover.x,rover.y),'Taurus–Littrow',valley.lights?valley.light.ms:Date.UTC(1972,11,12,8),rover.yaw);
// Sunlight: the GPU renderer lights the valley as it was at landing or during each moonwalk
function sunUI(){const L=valley.lights,s=$('#sun17');$('#sunPick').hidden=!L;if(!L)return;
 if(!s.options.length)s.innerHTML=L.map(l=>'<option value="'+l.id+'">'+l.label+' · Sun '+Math.round(l.el)+'° up</option>').join('');
 s.value=valley.light.id;s.title=valley.light.when}
$('#sun17').onchange=e=>{valley.setLight(e.target.value);sunUI();if(rover)crewUpdate();dirty=true};
// Relief x2: slopes lit as if twice as steep (lighting only), like the earlier renderer's baked shading
$('#relief17').onclick=e=>{const on=e.currentTarget.getAttribute('aria-pressed')!=='true';e.currentTarget.setAttribute('aria-pressed',on);valley.setRelief?.(on?2:1);dirty=true};
$('#drive17').onpointerdown=e=>{e.currentTarget.setPointerCapture(e.pointerId);drive=true};
$('#drive17').onkeydown=e=>{if(e.code==='Space'||e.code==='Enter')drive=true};
$('#drive17').onkeyup=$('#drive17').onlostpointercapture=()=>{drive=false;dirty=true};
canvas.onpointerdown=e=>{if(!rover)return;drag=[e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId)};
canvas.onpointermove=e=>{if(!drag||!rover)return;rover.yaw-=(e.clientX-drag[0])*.004;rover.pitch=clamp(rover.pitch+(e.clientY-drag[1])*.003,-.64,.53);drag=[e.clientX,e.clientY];dirty=true};
canvas.onlostpointercapture=()=>{drag=null;dirty=true};
function tick(now){
 if(!current)return;
 const dt=last?Math.max(0,Math.min(.3,(now-last)/1000)):0;last=now;
 if(current==='flight17'&&ready&&(play||dirty||drive)){
  if(play){u+=dt/duration;if(u>=1)station()}
  if(drive&&rover){
   rover.x=clamp(rover.x+dt*16*Math.sin(rover.yaw),-11500,11500);rover.y=clamp(rover.y-dt*16*Math.cos(rover.yaw),-11500,11500);
   if(valley.skirt)[rover.x,rover.y]=valley.skirt(rover.x,rover.y);   // steer round boulders
   $('#stop17').textContent='Valley drive';$('#lead17').hidden=$('#story17').hidden=true;
  }
  const p=rover||valley.path(u);
  valley.draw(p,play||drive||!!drag);dirty=false;speed(now,play||drive);
  $('#alt17').textContent=rover?distance(Math.hypot(p.x,p.y)):distance(p.alt);
  $('#leg17').textContent=rover?'From Challenger':'Above terrain';
  if(rover){$('#loc17').textContent=coords(...ll(p.x,p.y))+' · '+Math.round((p.yaw/D%360+360)%360)+'°'}
  else{
   const state=u===0?['Taurus–Littrow','Fly between the massifs to the last Apollo landing site.']:u<.27?['Leaving orbit','From the command module\'s orbit, 111 km up. The real descent was far gentler.']:u<.48?['Eastern approach','The landing valley opens between the mountain ranges.']:u<.70?['Between the massifs','LROC stereo measurements reveal the ridges and valley floor.']:u<.88?['Valley floor','The landing area comes into focus on a 5 m elevation grid.']:['Challenger','Settling beside the lunar module. Fine ground detail is simulated.'];
   $('#expTitle').textContent=state[0];$('#flightText').textContent=state[1];$('#expGo').textContent=play?'Pause':u?'Resume':'Begin descent';
   $('#expCue').value=Math.round(u*1000);$('#expClock').textContent='0:'+pad(Math.floor(u*duration))+' / 0:'+duration;
  }
 }
 raf=requestAnimationFrame(tick)
}
let hits=[];
function journal(){
 if(!ready)return;
 const map=$('#evaMap'),ctx=map.getContext('2d'),n=map.width,seq=routes[route],id=seq[stop],s=stops[id],gear=route===3;
 document.querySelectorAll('#evas button').forEach((b,i)=>b.setAttribute('aria-pressed',i===route));
 $('#stops17').innerHTML=seq.map((k,j)=>'<option value="'+j+'">'+(gear?'':k?'Station '+k+' · ':j?'Return · ':'Start · ')+stops[k][0]+'</option>').join('');
 $('#stops17').value=stop;$('#stopName').textContent=s[0];$('#stopStory').textContent=s[3];
 $('#next17').textContent=stop===seq.length-1?'Start over':'Next stop';
 const img=$('#expPhoto'),url='https://apollojournals.org/alsj/a17/AS17-'+s[4]+'.jpg';
 $('#source17').href=url;$('#source17').textContent='NASA photo (online)';$('#expImage').hidden=true;
 // online, show the crew's own photo of the stop; offline (or if it fails) the link is enough
 img.onload=()=>{if(img.src===url)$('#expImage').hidden=false};img.onerror=()=>{$('#expImage').hidden=true};img.src=url;
 img.alt='Apollo 17 · '+s[0];
 $('#expCredit').textContent='NASA · AS17-'+s[4]+' · '+(id===12?'Rover during the mission':s[0]);
 const span=gear?565:route===1?11900:route===2?8000:4100,ox=gear?-32:route===1?-3300:route===2?1100:0,oy=gear?0:route===2?-1190:240;
 const loc=i=>{let [x,y]=xy(stops[i][1],stops[i][2]);return [n*(.5+(x-ox)/span),n*(.5+(y-oy)/span)]};
 const data=ctx.createImageData(n,n),src=valley.layers[gear?4:3];
 for(let j=0;j<n;j++)for(let i=0;i<n;i++){
   let x=Math.round((ox+(i/n-.5)*span)*src.k+src.n/2),y=Math.round((oy+(j/n-.5)*span)*src.k+src.n/2),v=src.b[y*src.n+x]*.79,m=4*(j*n+i);
   data.data.set([v,v*1.03,v*1.07,255],m);
 }
 ctx.putImageData(data,0,0);ctx.lineWidth=5;ctx.shadowColor='#000';ctx.shadowBlur=8;
 if(!gear){ctx.setLineDash([12,7]);ctx.strokeStyle='#f9d18a';ctx.beginPath();seq.forEach(i=>ctx.lineTo(...loc(i)));ctx.stroke();ctx.setLineDash([])}
 hits=[];ctx.font=gear?'600 18px system-ui':'600 25px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';
 [...new Set(seq)].forEach(k=>{let [x,y]=loc(k);if(gear&&k===13)y-=13;if(gear&&k===0)y+=10;hits.push([x/n,y/n,k]);
  ctx.beginPath();ctx.arc(x,y,gear?(k===id?17:14):k===id?28:23,0,Math.PI*2);ctx.fillStyle=k===id?'#ffe6ae':'#101b27';ctx.strokeStyle=k===id?'white':'#bcdaff';ctx.lineWidth=3;ctx.fill();ctx.stroke();ctx.fillStyle=k===id?'#111':'white';ctx.fillText(k===0?'LM':gear?['A','S','R','F'][k-10]:k,x,y);
 });
 ctx.textAlign='left';ctx.fillStyle='white';ctx.fillText('N',32,44);ctx.fillText(gear?'100 m':'1 km',34,n-66);ctx.fillRect(34,n-40,(gear?100:1000)*n/span,5)
}
$('#evaMap').onclick=e=>{const [x,y]=pos(e.target,e);let h=hits.slice().sort((a,b)=>Math.hypot(x-a[0],y-a[1])-Math.hypot(x-b[0],y-b[1])).find(([u,v])=>Math.hypot(x-u,y-v)<.055);if(h){stop=routes[route].indexOf(h[2]);journal()}};
document.querySelectorAll('#evas button').forEach((b,i)=>b.onclick=()=>{route=i;stop=0;journal()});
$('#next17').onclick=()=>{stop=(stop+1)%routes[route].length;journal()};
$('#stops17').onchange=e=>{stop=+e.target.value;journal()};
$('#visit17').onclick=()=>{if(valley.lights&&route<3){valley.setLight(['eva1','eva2','eva3'][route]);sunUI()}station(routes[route][stop]);go('flight17')};
function tnEphem(ms){const d=(ms-Date.UTC(2000,0,1,12))/864e5,s=Math.sin,c=Math.cos;
  const g=(357.529+0.98560028*d)*DEG,q=280.459+0.98564736*d,sunLam=q+1.915*s(g)+0.020*s(2*g),sunR=1.00014-0.01671*c(g)-0.00014*c(2*g);
  const L=218.3164477+13.17639648*d,M=(134.9633964+13.06499295*d)*DEG,F=93.2720950+13.22935024*d,Fr=F*DEG,Ms=(357.5291092+0.98560028*d)*DEG,D=(297.8501921+12.19074912*d)*DEG;
  const lam=L+6.288774*s(M)+1.274027*s(2*D-M)+0.658314*s(2*D)+0.213618*s(2*M)-0.185116*s(Ms)-0.114332*s(2*Fr)+0.058793*s(2*D-2*M)+0.057066*s(2*D-Ms-M)+0.053322*s(2*D+M)+0.045758*s(2*D-Ms)-0.040923*s(Ms-M)-0.034720*s(D)-0.030383*s(Ms+M);
  const beta=5.128122*s(Fr)+0.280602*s(M+Fr)+0.277693*s(M-Fr)+0.173237*s(2*D-Fr)+0.055413*s(2*D-M+Fr)+0.046271*s(2*D-M-Fr)+0.032573*s(2*D+Fr)+0.017198*s(2*M+Fr);
  const dist=385000.56-20905.355*c(M)-3699.111*c(2*D-M)-2955.968*c(2*D)-569.925*c(2*M)+48.888*c(Ms)+246.158*c(2*D-2*M)-152.138*c(2*D-Ms-M)-170.733*c(2*D+M)-204.586*c(2*D-Ms)-129.620*c(Ms-M)+108.743*c(D)+104.755*c(Ms+M);
  return{d,sunLam,sunR,lam,beta,dist,F,node:125.0445-0.0529539*d}}
const w180=a=>((a%360)+540)%360-180;
function tnSeleno(lamDeg,betaDeg,node,F){const I=1.54242*DEG,W=(lamDeg-node)*DEG,b=betaDeg*DEG;
  const A=Math.atan2(Math.sin(W)*Math.cos(b)*Math.cos(I)-Math.sin(b)*Math.sin(I),Math.cos(W)*Math.cos(b));
  return{lon:w180(A/DEG-F),lat:Math.asin(-Math.sin(W)*Math.cos(b)*Math.sin(I)-Math.sin(b)*Math.cos(I))/DEG}}
const DEG=D, grids=new Map();
function grid(src){
 if(!grids.has(src))grids.set(src,(async()=>{
  const res=await fetch(src);if(!res.ok)throw Error(src);
  const img=await createImageBitmap(await res.blob(),{colorSpaceConversion:'none'}),cv=document.createElement('canvas');
  const w=cv.width=img.width,h=cv.height=img.height,c=cv.getContext('2d');c.drawImage(img,0,0);img.close();
  const p=c.getImageData(0,0,w,h).data,v=new Int16Array(w*h),b=new Uint8Array(w*h);
  for(let j=0;j<v.length;j++){v[j]=p[j*4]*256+p[j*4+1]-32768;b[j]=p[4*j+2]}
  cv.width=cv.height=1;
  function at(x,y){
   x=clamp(x,0,w-1.001);y=clamp(y,0,h-1.001);
   const a=x|0,d=y|0,i=d*w+a,l=x-a,k=y-d;
   return (1-k)*(v[i]*(1-l)+v[i+1]*l)+k*(v[i+w]*(1-l)+v[i+w+1]*l)
  }
  return {w,h,at,v,b};
 })().catch(e=>{grids.delete(src);throw e}));
 return grids.get(src)
}
let pole,px=6,py=4.5,origin=Date.now(),readings=[],polarFrame;
const polar=$('#polarMap'),clock=$('#poleTime'),polePresets=[[6,4.5,'Shackleton floor'],[0,-3,'Rim near the pole'],[-37.5,-15,'High ground']];
function polarLL(x,y){return [-90+Math.hypot(x,y)*1000/sy,w180(Math.atan2(x,-y)/D)]}
function polarXY(a,b){let d=(90+a)*sy/1000;return [d*Math.sin(b*D),-d*Math.cos(b*D)]}
function skyline(x,y,angle,z){
 const dx=2*Math.sin(angle),dy=-2*Math.cos(angle);
 let m=-1e6;
 for(let d=1;d<=145;d+=Math.max(1,d*.037)){
  const h=pole.at(x+dx*d,y+dy*d);
  m=Math.max(m,(h-z)/(d*1000)-d*500/R)
 }
 return m
}
function polarHour(hour){
 const ms=origin+hour*36e5,e=tnEphem(ms),earth=tnSeleno(e.lam,e.beta,e.node,e.F),f=e.dist/(e.sunR*149597870.7),
 sun=tnSeleno(e.sunLam+180+f/D*Math.cos(e.beta*D)*Math.sin((e.sunLam-e.lam)*D),f*e.beta,e.node,e.F);
 const elev=pole.at(512+px*2,512+py*2);
 const clear=(body,offset)=>{
  const a=body.lon*D,h=-body.lat*D-offset+(px*Math.sin(a)-py*Math.cos(a))*1000/R;
  return h>skyline(512+px*2,512+py*2,a,elev+1.7)
 };
 return {ms,sun,lit:clear(sun,0),link:clear(earth,1737.4/e.dist),elev}
}
async function polarInit(){
 if(!pole){busy('Reading polar relief…');pole=await grid('expedition/pole.png')}
 if(current==='polar17'){busy('');probe(px,py)}
}
function probe(x,y){
 if(!pole)return;px=x;py=y;
 const idx=polePresets.findIndex(q=>q[0]===x&&q[1]===y);
 $('#poleName').textContent=idx<0?'Survey point':polePresets[idx][2];
 document.querySelectorAll('#poleSites button').forEach((b,i)=>b.setAttribute('aria-pressed',i===idx));
 readings=Array.from({length:710},(_,i)=>polarHour(i));paintPole()
}
function paintPole(){
 const h=+clock.value,t=readings[h];if(!t)return;
 const c=polar.getContext('2d'),a=t.sun.lon*D,s=Math.sin(a),k=Math.cos(a),n=350,cv=document.createElement('canvas');cv.width=cv.height=n;
 const ctx=cv.getContext('2d'),img=ctx.createImageData(n,n);
 // Parallel solar rays in polar coordinates, with a spherical curvature correction along each ray.
 for(let j=0;j<n;j++)for(let i=0;i<n;i++){
  const x=(i-n/2)*190/n,y=(j-n/2)*190/n,X=512+x*2,Y=512+y*2,z=pole.at(X,Y);
  const slope=-t.sun.lat*D+(x*s-y*k)*1000/R;
  let lit=true;
  for(let d=1;d<145;d+=Math.max(1,d*.074)){
   if(pole.at(X+2*s*d,Y-2*k*d)>z+d*1000*(slope+d*500/R)){lit=false;break}
  }
  const v=pole.b[Math.round(Y)*1024+Math.round(X)]*.71+clamp(53+z/60,10,94),m=(j*n+i)*4;
  img.data[m]=lit?v*1.43:v*.31;img.data[m+1]=lit?v*1.17:v*.46;img.data[m+2]=lit?v*.79:v*.64;img.data[m+3]=255;
 }
 ctx.putImageData(img,0,0);c.drawImage(cv,0,0,700,700);
 c.fillStyle='white';c.font='500 21px system-ui';c.textAlign='center';c.shadowBlur=5;c.shadowColor='#000';c.fillText('0°',350,34);c.fillText('90° E',651,358);c.fillText('South pole',350,315);
 c.strokeStyle='white';c.lineWidth=2;c.beginPath();c.moveTo(339,350);c.lineTo(361,350);c.moveTo(350,339);c.lineTo(350,361);c.stroke();
 const u=350+px*700/190,v=350+py*700/190;c.beginPath();c.arc(u,v,11,0,Math.PI*2);c.lineWidth=4;c.stroke();c.beginPath();c.arc(u,v,4,0,Math.PI*2);c.fill();
 c.fillText('20 km',75,644);c.fillRect(38,658,74,4);
 $('#poleDate').textContent=new Date(t.ms).toISOString().slice(0,16).replace('T',' ')+' UTC';
 $('#poleResults').innerHTML=facts([['Sun center',t.lit?'In view':'In shadow'],['Direct view of Earth',t.link?'Center visible':'Center hidden'],['Sunlit hours',Math.round(readings.filter(o=>o.lit).length/7.1)+'%'],['Elevation',Math.round(t.elev)+' m']]);
 $('#poleHint').textContent=coords(...polarLL(px,py))+' · Line of sight from 1.7 m above the surface. The chart covers one lunar day.';
 const g=$('#poleChart').getContext('2d');g.clearRect(0,0,710,108);g.font='22px system-ui';
 ['Sun','Earth'].forEach((label,j)=>{g.fillStyle='#eee';g.fillText(label,0,31+j*50);readings.forEach((o,i)=>{g.fillStyle=(j?o.link:o.lit)?j?'#9cd7ff':'#ffd293':'#253041';g.fillRect(77+i*.88,8+50*j,1.4,33)})});g.fillStyle='#fff';g.fillRect(77+h*.88,1,3,99)
}
clock.oninput=()=>{cancelAnimationFrame(polarFrame);polarFrame=requestAnimationFrame(paintPole)};
$('#poleNow').onclick=()=>{origin=Date.now();clock.value=0;probe(px,py)};
document.querySelectorAll('#poleSites button').forEach((b,i)=>b.onclick=()=>probe(...polePresets[i]));
polar.onclick=e=>{const [x,y]=pos(polar,e);probe((x-.5)*190,(y-.5)*190)};
$('#poleVisit').onclick=()=>{if(readings.length)observe(...polarLL(px,py),$('#poleName').textContent,readings[+clock.value].ms)};
$('#poleMeasure').onclick=()=>{view='pole';points=[polarLL(px,py),polarLL(0,-3)];next=1;go('measure17')};
let view='valley',points=[[20.09916,30.53033],[20.28993,30.79997]],next=0,serial=0,config,world;
const mMap=$('#measureMap'),profile=$('#reliefProfile'),box={world:[-180,90,360,180],valley:[30.45,20.4,.62,.31],crater:[-14.9,-41.3,7.5,3.75]};
function place(a,b){if(view==='pole'){let [x,y]=polarXY(a,b);return [.5+x/190,.5+y/190]}const [x,y,w,h]=box[view];return [(b-x)/w,(y-a)/h]}
function inverse(x,y){if(view==='pole')return polarLL((x-.5)*190,(y-.5)*190);let [l,t,w,h]=box[view];return [t-y*h,l+x*w]}
const presets={world:[[20.19091,30.77168],[.674,23.473]],valley:[[20.09916,30.53033],[20.28993,30.79997]],crater:[[-43.31,-13.2],[-43.31,-9.26]],pole:[polarLL(6,4.5),polarLL(0,-3)]};
for(const [id,v] of Object.entries({worldM:'world',valleyM:'valley',craterM:'crater',poleM:'pole'})){
 $('#'+id).onclick=()=>{view=v;points=presets[v].map(p=>p.slice());next=0;measure()}
}
function selectPoint(i){next=i;$('#ma').setAttribute('aria-pressed',i===0);$('#mb').setAttribute('aria-pressed',i===1)}
$('#ma').onclick=()=>selectPoint(0);$('#mb').onclick=()=>selectPoint(1);
mMap.onclick=e=>{points[next]=inverse(...pos(mMap,e));next=1-next;measure()};
['maLat','maLon','mbLat','mbLon'].forEach((id,i)=>$('#'+id).onchange=e=>{
 if(!e.target.value||!e.target.checkValidity()){e.target.reportValidity();e.target.value=points[i>>1][i%2];return}
 points[i>>1][i%2]=+e.target.value;
 if(place(...points[i>>1]).some(v=>v<0||v>1))view='world';measure()
});
function pathAB(a,b){
 const to=([la,lo])=>[Math.cos(la*D)*Math.cos(lo*D),Math.cos(la*D)*Math.sin(lo*D),Math.sin(la*D)],u=to(a),v=to(b),dot=clamp(u.reduce((s,z,i)=>s+z*v[i],0),-1,1),angle=Math.acos(dot);
 let w=v.map((q,i)=>q-dot*u[i]);if(Math.hypot(...w)<1e-9)w=[-Math.sin(a[1]*D),Math.cos(a[1]*D),0];
 const length=Math.hypot(...w);return {angle,at:f=>{let p=u.map((z,i)=>z*Math.cos(f*angle)+w[i]/length*Math.sin(f*angle));return [Math.asin(clamp(p[2],-1,1))/D,Math.atan2(p[1],p[0])/D]}}
}
async function measure(){
 const job=++serial;
 selectPoint(next);['maLat','maLon','mbLat','mbLon'].forEach((id,i)=>$('#'+id).value=+points[i>>1][i%2].toFixed(5));
 ['world','valley','crater','pole'].forEach(v=>$('#'+v+'M').setAttribute('aria-pressed',v===view));
 $('#measureInfo').textContent='Reading terrain…';$('#measurement').replaceChildren();
 try{
 if(!config)config=await fetch('terrain/regions.json').then(r=>r.ok?r.json():{regions:[]}).then(j=>j.regions.reverse()).catch(()=>[]);
 const {angle,at}=pathAB(...points),dist=R*angle,n=clamp(Math.ceil(dist/4),400,4096),path=Array.from({length:n+1},(_,i)=>at(i/n));
 const inside=(r,a,b)=>a>r.lat[0]&&a<r.lat[1]&&b>r.lon[0]&&b<r.lon[1];
 const surfaces=config.filter(r=>path.some(p=>inside(r,...p))||(['valley','crater'].includes(view)&&inside(r,...inverse(.5,.5))));
 const urls=surfaces.map(r=>'terrain/'+r.file);
 if(path.some(p=>p[0]<-84)||view==='pole')urls.push('expedition/pole.png');
 const [coarse,...fine]=await Promise.all(['height_1440.png',...urls].map(grid));if(job!==serial)return;
 if(view==='world'){if(!world){world=new Image();world.src=window.LUNA_ASSETS?.['color_4k.jpg']||'color_4k.jpg'}await world.decode();if(job!==serial)return}
 const data=new Map(urls.map((s,i)=>[s,fine[i]]));
 let min=1e9,max=0;
 function sample(a,b,log=false){
  let h,step;
  if(a< -84&&data.has('expedition/pole.png')){const [x,y]=polarXY(a,b);h=data.get('expedition/pole.png').at(512+x*2,512+y*2);step=1900}
  else{
   for(const r of surfaces){if(!inside(r,a,b))continue;
    const g=data.get('terrain/'+r.file);
    h=g.at((b-r.lon[0])*g.w/(r.lon[1]-r.lon[0])-.5,(r.lat[1]-a)*g.h/(r.lat[1]-r.lat[0])-.5)*(r.scale||1)+(r.base||0);step=r.m_per_px||474;break
   }
   if(h==null){h=coarse.at((b+180)*4-.5,(90-a)*4-.5);step=7600}
  }
  if(log){min=Math.min(min,step);max=Math.max(max,step)}return h
 }
 const h=path.map(p=>sample(...p,true)),low=Math.min(...h),high=Math.max(...h),delta=h[n]-h[0];
 const c=mMap.getContext('2d');mMap.height=view==='pole'?1040:520;const W=mMap.width,H=mMap.height;
 if(view==='world')c.drawImage(world,0,0,W,H);
 else{
 const img=c.createImageData(W,H),raw=new Float32Array(W*H);
 for(let j=0;j<H;j++)for(let i=0;i<W;i++)raw[j*W+i]=sample(...inverse(i/W,j/H));
 for(let i=0;i<raw.length;i++){
  let relief=(raw[i]-(i>=W?raw[i-W]:raw[i]))-(raw[i]-(i%W?raw[i-1]:raw[i])),v=clamp(111+relief*(view==='valley'?14:1.6)+(raw[i]+1300)/48,13,234);
  img.data[4*i]=v;img.data[4*i+1]=v+7;img.data[4*i+2]=v+14;img.data[4*i+3]=255
 }
 c.putImageData(img,0,0)}
 c.strokeStyle='#ffe1a1';c.shadowColor='#000';c.shadowBlur=6;c.lineWidth=4;c.beginPath();let prev;
 for(const p of path){const [x,y]=place(...p);if(prev==null||Math.abs(x-prev)>.5)c.moveTo(x*W,y*H);else c.lineTo(x*W,y*H);prev=x}c.stroke();
 points.forEach((p,i)=>{let [x,y]=place(...p);x*=W;y*=H;c.fillStyle=i?'#ffd292':'#a3e0ff';c.beginPath();c.arc(x,y,12,0,Math.PI*2);c.fill();c.font='bold 30px system-ui';c.fillText(i?'B':'A',clamp(x+16,8,W-30),clamp(y-9,32,H-12))});
 const a=R+h[0]+1.7,b=R+h[n]+1.7;
 const clear=angle<1e-7||angle<.5&&h.every((z,i)=>a*b*Math.sin(angle)/(b*Math.sin(angle*(1-i/n))+a*Math.sin(angle*i/n))>R+z);
 const slope=dist<1?'—':(Math.atan2(delta,dist)/D).toFixed(1)+'°';
 $('#measurement').innerHTML=facts([['Distance',distance(dist)],['Elevation change',Math.round(delta)+' m'],['Mean slope',slope],['Line of sight',dist<max?'Unresolved':clear?'Clear':'Blocked'],['Rim to floor',distance((h[0]+h[n])/2-low)],['Lowest point',Math.round(low)+' m']]);
 $('#measureInfo').textContent='Grid spacing '+distance(min)+(min!==max?' to '+distance(max):'')+'. '+(dist<max*3?'Short paths may be below the resolution of the data.':'Approximate elevations relative to a 1,737.4 km sphere.');
 const g=profile.getContext('2d'),Y=z=>185-146*(z-low)/Math.max(1,high-low);profile.width=Math.max(540,profile.clientWidth*2);profile.height=310;const pw=profile.width;g.clearRect(0,0,pw,310);g.beginPath();h.forEach((z,i)=>g.lineTo(134+(pw-165)*i/n,Y(z)*1.32));g.strokeStyle='#a1d9ff';g.lineWidth=3;g.stroke();g.lineTo(pw-31,251);g.lineTo(134,251);g.closePath();g.fillStyle='#6fbef532';g.fill();g.fillStyle='#d7e2ee';g.font='25px monospace';g.fillText(Math.round(high)+' m',4,54);g.fillText(Math.round(low)+' m',4,245);g.fillText('A',130,290);g.fillText('B',pw-41,290);
 }catch(e){if(job===serial)$('#measureInfo').textContent='Could not load this profile. Choose another location to retry.'}
}
window.launch17=()=>{reset();go('flight17');auto=true;if(ready)play=true};
if(location.hash==='#apollo17')go('flight17');
else if(location.hash==='#south-pole')go('polar17');
else if(location.hash==='#measure')go('measure17');else if(!app)go('flight17');
})();
