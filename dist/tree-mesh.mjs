// All geometry lives in the same right-handed world. Y is up; a zero-yaw camera
// looks from +Z. The CPU renderer and WebGL use the same perspective camera.
const turn=Math.PI*2;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const add=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const mul=(a,k)=>[a[0]*k,a[1]*k,a[2]*k];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit=a=>mul(a,1/(Math.hypot(...a)||1));
const mix=(a,b,t)=>add(mul(a,1-t),mul(b,t));
const polar=(r,h,a)=>[r*Math.cos(a),h,r*Math.sin(a)];
const up=[0,1,0];
const stride=11;

function hash(s) {
  let h=2166136261;
  for(const c of String(s))h=Math.imul(h^c.charCodeAt(0),16777619);
  return h>>>0;
}
function random(seed) {
  let h=hash(seed);
  return ()=>{
    h=(h+0x6d2b79f5)>>>0;
    let n=Math.imul(h^(h>>>15),1|h);
    n^=n+Math.imul(n^(n>>>7),61|n);
    return ((n^(n>>>14))>>>0)/4294967296;
  };
}
function cubic(p,t){
  const s=1-t;
  return add(add(mul(p[0],s*s*s),mul(p[1],3*s*s*t)),add(mul(p[2],3*s*t*t),mul(p[3],t*t*t)));
}
function rgb(hex){return [0,1,2].map(i=>parseInt(hex.slice(2*i,2*i+2),16)/255);}
const spine=rgb('344f50'),forkInk=rgb('56675d');
const palette=['#216c61','#685879','#766741','#ac523f','#8a681e','#45678e','#566d4d','#935f64'];
export function treeTopicColor(seed,topicKey) {
  return palette[(hash(topicKey)+hash('palette:'+seed))%palette.length];
}
const forms=[
  {name:'挺拔',height:1.18,spread:.85,rise:1.20,arch:.12},
  {name:'开展',height:.89,spread:1.27,rise:.81,arch:.22},
  {name:'垂枝',height:.97,spread:1.10,rise:.76,arch:.43},
  {name:'舒枝',height:1.02,spread:1.03,rise:1.00,arch:.26}
];
function habitOf(seed){return forms[hash('crown:'+seed)%forms.length];}
export function treeHabitName(seed='guest'){return habitOf(seed).name;}

function tangent(curve,t){
  return unit(sub(cubic(curve,Math.min(1,t+.001)),cubic(curve,Math.max(0,t-.001))));
}

// Each new curve starts along the preceding curve's tangent. The point where
// two rounded tubes meet has a continuous direction, including at high zoom.
function sweep(start,end,initial,az,arch,hand) {
  const d=sub(end,start),length=Math.hypot(...d),span=Math.hypot(d[0],d[2]);
  const out=unit(initial);
  const side=polar(1,0,az+Math.PI*.5);
  const tip=unit(add(polar(.72,.76-arch*1.15,az),mul(side,hand*.20)));
  return [start,add(start,mul(out,length*.37)),
    add(sub(end,mul(tip,length*.34)),mul(side,span*hand*(.16+arch*.15))),end];
}

export function buildTreeMesh(tree,seed='guest',offsets) {
  const rows=tree?.rows || [],count=rows.length,profile=random(seed);
  const habit=habitOf(seed),hand=profile()<.5?-1:1;
  const rotation=(profile()-.5)*.97,lean=(.27+.24*profile())*hand;
  const growth=Math.log2(1+Math.min(72,count));
  const trunkHeight=(count ? .97+growth*.22 : 1.14)*habit.height;
  const rootRadius=count ? .039+growth*.005 : .026;
  const anchorRadius=.075+Math.min(.013,growth*.003);
  const quality=count>120?0:count>45?1:2;
  const tubeSides=[8,10,12][quality],curveSteps=[11,16,24][quality];
  const geometry=[],anchors=new Map(),nodeRadii=new Map(),owners=new Map(),restPoints=[];
  const routes=[],stations=[],junctions=[],topicColors=new Map();
  const root=[0,.012,0];
  const stem=l=>[lean*Math.sin(l*2.52)*l,
    root[1]+trunkHeight*l,Math.sin(l*2.01+rotation)*l*trunkHeight*.24];
  const stemTip=stem(1);
  const trunk=[root,add(stem(.34),[lean*.92,0,-.14]),sub(stem(.77),[lean*.96,0,.09]),stemTip];

  function v(p,n,color,material=1,owner=0){return [...p,...n,...color,material,owner];}
  function quad(a,b,c,d){geometry.push(...a,...b,...c,...a,...c,...d);}
  function tube(path,r0,r1,c0,c1,sides=tubeSides,steps=curveSteps,owner=0,start=0) {
    let last,previous;
    for(let j=0;j<=steps;j++){
      const t=start+(1-start)*j/steps,p=cubic(path,t),along=tangent(path,t);
      // Parallel transport keeps the cross section from flipping at bends.
      let axis=previous ? sub(previous,mul(along,dot(previous,along))) : cross(along,Math.abs(along[1])<.85?up:[0,0,1]);
      if(Math.hypot(...axis)<.01)axis=cross(along,[1,0,0]);
      const a=unit(axis),b=unit(cross(along,a));previous=a;
      const radius=r1+(r0-r1)*Math.pow(1-t,1.06);
      const color=mix(c0,c1,t*t*(3-2*t)),ring=[];
      if(last)routes.push({from:last.center,to:p,r0:last.radius,r1:radius,color,owner});
      for(let i=0;i<sides;i++){
        const angle=turn*i/sides,n=add(mul(a,Math.cos(angle)),mul(b,Math.sin(angle)));
        ring.push(v(add(p,mul(n,radius)),n,color,1,owner));
      }
      if(j===0 && start>0) {
        // Close the exposed end of the shared junction with the same ink
        // and surface normals as the tube. This is not a question station.
        let cap=ring;
        for(let band=1;band<=4;band++){
          const angle=band*Math.PI/8;
          const next=ring.map(vertex=>{
            const n=add(mul(vertex.slice(3,6),Math.cos(angle)),mul(along,-Math.sin(angle)));
            return v(add(p,mul(n,radius)),n,color,1,owner);
          });
          for(let i=0;i<sides;i++)quad(cap[i],next[i],next[(i+1)%sides],cap[(i+1)%sides]);
          cap=next;
        }
      }
      if(last)for(let i=0;i<sides;i++)quad(last[i],last[(i+1)%sides],ring[(i+1)%sides],ring[i]);
      ring.center=p;ring.radius=radius;last=ring;
    }
  }
  function bead(center,radius,color,owner) {
    stations.push({center,radius,color,owner});
    const longitude=[12,18,24][quality],latitude=[8,10,14][quality];
    let last;
    for(let j=0;j<=latitude;j++){
      const t=j*Math.PI/latitude,ring=[];
      for(let i=0;i<longitude;i++){
        const n=[Math.sin(t)*Math.cos(i*turn/longitude),Math.cos(t),Math.sin(t)*Math.sin(i*turn/longitude)];
        ring.push(v(add(center,mul(n,radius)),n,color,2,owner));
      }
      if(last)for(let i=0;i<longitude;i++)quad(last[i],last[(i+1)%longitude],ring[(i+1)%longitude],ring[i]);
      last=ring;
    }
  }
  const tipRadius=rootRadius*.46;

  const rootsByTopic=new Map(),siblings=new Map();
  const keyOf=row=>row.node.tags?.[0] || row.node.query;
  for(const row of rows){
    const map=row.parent?siblings:rootsByTopic,key=row.parent?row.parent.node.id:keyOf(row);
    if(!map.has(key))map.set(key,[]);
    map.get(key).push(row);
  }
  // The old branching curves begin at the first junction that actually
  // connects topics. Leave out the decorative stem below the footprint map.
  const sharedSpine=rootsByTopic.size>1;
  if(sharedSpine)tube(trunk,rootRadius,tipRadius,spine,forkInk,16,36,0,.38);
  const subtree=new Map();
  for(let i=count-1;i>=0;i--) {
    const row=rows[i],mass=(subtree.get(row.node.id)||0)+1;
    subtree.set(row.node.id,mass);
    if(row.parent) {
      const id=row.parent.node.id;
      subtree.set(id,(subtree.get(id)||0)+mass);
    }
  }
  const bases=new Map(),lineage=new Map();
  let ordinal=0;
  for(const [topic,group] of rootsByTopic) {
    const index=ordinal++,r=random(seed+'|topic|'+topic),size=rootsByTopic.size;
    const az=Math.PI+index*2.39996+rotation+(r()-.5)*.32;
    const lvl=size===1 ? 1 : .38+.62*index/(size-1);
    const start=cubic(trunk,lvl),dir=tangent(trunk,lvl);
    if(sharedSpine)junctions.push(start);
    const hex=treeTopicColor(seed,topic),color=rgb(hex.slice(1));
    topicColors.set(topic,hex);
    const lift=.56*((index*.618+.15)%1)*Math.min(1,(size-1)/3);
    if(group.length===1){
      bases.set(topic,{pos:start,dir,az,color,index:0,lift,radius:lvl===1 ? tipRadius : rootRadius*.74,startColor:forkInk});continue;
    }
    const end=add(start,polar((.77+.24*r())*habit.spread,.63*habit.rise,az));
    const path=sweep(start,end,dir,az,habit.arch,hand);
    const forkColor=mix(forkInk,color,.76);
    if(sharedSpine)tube(path,lvl===1 ? tipRadius : rootRadius*(.78-.18*lvl),.025,forkInk,forkColor);
    junctions.push(end);
    bases.set(topic,{pos:end,dir:tangent(path,1),az,color,index:0,lift,radius:.025,startColor:forkColor});
  }
  for(let i=0;i<count;i++){
    const row=rows[i],node=row.node,id=node.id,owner=i+1;
    const parent=lineage.get(row.parent?.node.id),base=parent || bases.get(keyOf(row));
    const r=random(seed+'|question|'+node.query);
    const family=parent ? siblings.get(row.parent.node.id) : rootsByTopic.get(keyOf(row));
    const order=base.index++,n=family.length;
    const fan=n<2 ? (r()-.5)*.30 : n===2 ? (order===0?-1:1)*1.03 :
      ((order*2.39996+turn+Math.PI) % turn)-Math.PI;
    const az=base.az+fan+(parent && n===1 ? hand*(.29+r()*.40)*(base.parentLevel%3===0?-1:1) : 0);
    const span=parent ? .97+.51*r() : 1.15+.42*r()+.15*growth;
    const rise=(parent?.parentLevel>3 ? .65 : parent ? .84 : .97)+.57*r();
    const relative=polar(span*habit.spread,rise*habit.rise+(parent ? 0 : base.lift+.24*(order%3)),az);
    const rest=add(base.rest || base.pos,relative);
    const off=offsets?.get?.(id);
    const delta=off?[Number(off.x??off[0])||0,Number(off.y??off[1])||0,Number(off.z??off[2])||0]:[0,0,0];
    const pos=add(add(base.pos,relative),delta);
    const path=sweep(base.pos,pos,base.dir,az,habit.arch,hand*(order%2?-1:1));
    const mass=subtree.get(id),endRadius=.010+Math.min(.018,Math.log2(mass)*.005);
    const railColor=mix(base.color,forkInk,.21);
    if(parent || sharedSpine || family.length>1)
      tube(path,parent ? endRadius*1.40 : Math.max(base.radius,endRadius*1.25),endRadius,parent?railColor:base.startColor,base.color,tubeSides,curveSteps,owner);
    const radius=anchorRadius*Math.pow(clamp(row.leafSize||1,.75,1.6),1.55);
    bead(pos,radius,base.color,owner);
    anchors.set(id,pos);nodeRadii.set(id,radius);owners.set(id,owner);
    lineage.set(id,{pos,rest,dir:tangent(path,1),az,color:base.color,index:0,parentLevel:(base.parentLevel||0)+1});
    restPoints.push(rest);
  }
  const centerPoint=count===1 ? restPoints[0] : null;
  restPoints.push(...junctions);
  let maxY=1.18,radial=.65;
  for(const p of restPoints){maxY=Math.max(maxY,p[1]);radial=Math.max(radial,Math.hypot(p[0],p[2]));}
  const height=maxY+anchorRadius+.10,horizontal=radial+anchorRadius+.12;
  return {vertices:new Float32Array(geometry),anchors,nodeRadii,owners,routes,stations,junctions,topicColors,center:centerPoint || [0,height*.47,0],height,horizontal,
    radius:Math.max(height*.53,horizontal),count};
}

function cameraFor(model,view) {
  const w=Math.max(1,view.width),h=Math.max(1,view.height);
  const yaw=view.yaw||0,pitch=view.pitch??.13;
  const cy=Math.cos(yaw),sy=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);
  const right=[cy,0,-sy],upward=[-sp*sy,cp,-sp*cy],eye=[sy*cp,sp,cy*cp];
  const focal=h*1.68;
  const halfH=Math.max(1.32,model.height*.57);
  const halfW=Math.max(1.09,model.horizontal*.97);
  const distance=(Math.max(halfH*2*focal/h,halfW*2*focal/w)+model.radius*.54)/clamp(view.zoom||1,.25,4.0);
  return {right,upward,eye,focal,distance,w,h,center:model.center,
    ox:w*.5+(view.panX||0),oy:h*.53+(view.panY||0)};
}
function projected(cam,point) {
  const p=sub(point,cam.center),depth=cam.distance-dot(p,cam.eye);
  const scale=cam.focal/Math.max(.045,depth);
  const x=cam.ox+dot(p,cam.right)*scale,y=cam.oy-dot(p,cam.upward)*scale;
  return {x,y,depth,scale,visible:depth>.04 && x>=0 && x<=cam.w && y>=0 && y<=cam.h};
}
export function projectTreePoint(model,view,point) {
  return projected(cameraFor(model,view),point);
}
export function treeDragDelta(model,view,id,dx,dy) {
  const cam=cameraFor(model,view),anchor=model.anchors.get(id);
  if(!anchor)return {x:0,y:0,z:0};
  const scale=projected(cam,anchor).scale;
  const delta=add(mul(cam.right,dx/scale),mul(cam.upward,-dy/scale));
  return {x:delta[0],y:delta[1],z:delta[2]};
}

const vertexSource=`
attribute vec3 aPosition, aNormal, aColor;
attribute float aAlpha;
attribute vec2 aMark;
uniform vec3 uCenter, uRight, uUp;
uniform mediump vec3 uEye;
uniform vec2 uProjection, uOrigin;
uniform vec3 uStroke;
uniform float uDistance;
varying vec3 vNormal, vColor, vToEye;
varying float vStation, vDistanceTint;
void main() {
  vec3 p=aPosition-uCenter;
  float depth=uDistance-dot(p,uEye);
  // Maintain a readable printed mark when a large tree must fit a phone.
  float unitsPerPixel=max(.0,depth)/uStroke.x;
  float penRadius=uStroke.y*unitsPerPixel;
  float lineWeight=aMark.x>.7 ? .55 : .0;
  float extra=aAlpha>1.5 ? length(vec2(aMark.y,penRadius))-aMark.y : (uStroke.z+lineWeight)*unitsPerPixel;
  p+=aNormal*extra;
  depth=uDistance-dot(p,uEye);
  // Perspective divide and depth testing both use the same camera-space Z.
  gl_Position=vec4(dot(p,uRight)*uProjection.x+uOrigin.x*depth,
    dot(p,uUp)*uProjection.y+uOrigin.y*depth,depth-.10,depth);
  vNormal=aNormal;
  vToEye=uEye*uDistance-p;
  vec3 color=aColor;
  if(aMark.x<-.1)color=mix(color,vec3(.95,.93,.86),aMark.x<-.8 ? .73 : .20);
  if(aMark.x>.2 && aMark.x<.7)color*=.84;
  if(aMark.x>.7 && aMark.x<.8)color=mix(color,vec3(.63,.22,.15),.56);
  if(aMark.x>.8)color=mix(color,vec3(.63,.22,.15),.70);
  vColor=color;
  vStation=aAlpha-1.;
  vDistanceTint=clamp((depth/uDistance-.80)*.52,0.,.21);
}`;
const fragmentSource=`
precision mediump float;
varying vec3 vNormal,vColor,vToEye;
varying float vStation,vDistanceTint;
void main(){
  vec3 n=normalize(vNormal);
  vec3 paper=vec3(.965,.952,.894);
  vec3 ink=mix(vColor,paper,vDistanceTint);
  if(vStation>.5) {
    // A printed waypoint has a solid pigment core, a paper keyline and an ink rim.
    float facing=clamp(dot(n,normalize(vToEye)),0.,1.);
    float radius=sqrt(max(0.,1.-facing*facing));
    float band=smoothstep(.57,.67,radius)*(1.-smoothstep(.80,.91,radius));
    gl_FragColor=vec4(mix(ink,paper,band),1.);
  } else {
    float contour=(.5+.5*dot(n,normalize(vec3(-.42,.82,.35))));
    gl_FragColor=vec4(mix(ink,paper,.11*contour),1.);
  }
}`;
function shader(gl,type,code) {
  const result=gl.createShader(type);
  gl.shaderSource(result,code);gl.compileShader(result);
  if(!gl.getShaderParameter(result,gl.COMPILE_STATUS)) {
    const error=gl.getShaderInfoLog(result);gl.deleteShader(result);throw Error(error);
  }
  return result;
}
function markFor(owner,marks,station) {
  if(!owner)return 0;
  if(owner===marks.selected && (station || marks.ancestors.size))return 1;
  if(marks.highlighted && !marks.highlighted.has(owner))return -1;
  if(marks.ancestors.has(owner) && (station || owner!==marks.root))return .75;
  if(marks.highlighted)return .55;
  return marks.ancestors.size ? -.3 : 0;
}
function getMarks(model,state) {
  const selected=model.owners.get(state.selectedId);
  const ids=state.highlightIds;
  const highlighted=ids && new Set([...ids].map(id=>model.owners.get(id)).filter(Boolean));
  const ancestry=[...(state.ancestorIds||[])].map(id=>model.owners.get(id)).filter(Boolean);
  return {selected,highlighted,ancestors:new Set(ancestry),root:ancestry.at(-1),
    key:String(selected)+'|'+ancestry.join(',')+'|'+(highlighted?[...highlighted].join(','):'*')};
}
function screenInk(width) {
  return width<560 ? {point:4,line:.28} : {point:1.7,line:.10};
}
function gpuRenderer(canvas,gl) {
  let program,mesh,marks,loc={},cached=null,markKey=null,count=0;
  function initialize(){
    const vs=shader(gl,gl.VERTEX_SHADER,vertexSource),fs=shader(gl,gl.FRAGMENT_SHADER,fragmentSource);
    program=gl.createProgram();gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);
    gl.deleteShader(vs);gl.deleteShader(fs);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
    mesh=gl.createBuffer();marks=gl.createBuffer();
    for(const name of ['aPosition','aNormal','aColor','aAlpha','aMark'])loc[name]=gl.getAttribLocation(program,name);
    for(const name of ['uCenter','uRight','uUp','uEye','uDistance','uProjection','uOrigin','uStroke'])loc[name]=gl.getUniformLocation(program,name);
    cached=null;markKey=null;
  }
  initialize();
  function draw(model,view,state={}) {
    resize(canvas,view);
    if(gl.isContextLost())return;
    const c=cameraFor(model,view);
    gl.useProgram(program);gl.viewport(0,0,canvas.width,canvas.height);
    gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.bindBuffer(gl.ARRAY_BUFFER,mesh);
    if(cached!==model){
      gl.bufferData(gl.ARRAY_BUFFER,model.vertices,gl.STATIC_DRAW);
      count=model.vertices.length/stride;
      cached=model;markKey=null;
    }
    for(const [name,size,offset] of [['aPosition',3,0],['aNormal',3,3],['aColor',3,6],['aAlpha',1,9]]){
      gl.enableVertexAttribArray(loc[name]);gl.vertexAttribPointer(loc[name],size,gl.FLOAT,false,stride*4,offset*4);
    }
    const marked=getMarks(model,state);
    gl.bindBuffer(gl.ARRAY_BUFFER,marks);
    if(markKey!==marked.key) {
      const data=new Float32Array(count*2),source=model.vertices;
      const radiusByOwner=new Map(model.stations.map(p=>[p.owner,p.radius]));
      for(let i=0;i<count;i++) {
        const owner=source[i*stride+10];
        const station=source[i*stride+9]>1.5;
        data[i*2]=markFor(owner,marked,station);
        if(station)data[i*2+1]=radiusByOwner.get(owner);
      }
      gl.bufferData(gl.ARRAY_BUFFER,data,gl.DYNAMIC_DRAW);markKey=marked.key;
    }
    gl.enableVertexAttribArray(loc.aMark);gl.vertexAttribPointer(loc.aMark,2,gl.FLOAT,false,0,0);
    gl.uniform3fv(loc.uCenter,c.center);gl.uniform3fv(loc.uRight,c.right);gl.uniform3fv(loc.uUp,c.upward);
    gl.uniform3fv(loc.uEye,c.eye);gl.uniform1f(loc.uDistance,c.distance);
    gl.uniform2f(loc.uProjection,2*c.focal/c.w,2*c.focal/c.h);
    gl.uniform2f(loc.uOrigin,2*c.ox/c.w-1,1-2*c.oy/c.h);
    const pen=screenInk(c.w);
    gl.uniform3f(loc.uStroke,c.focal,pen.point,pen.line);
    gl.disable(gl.BLEND);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.drawArrays(gl.TRIANGLES,0,count);
  }
  let latest;
  const lost=event=>event.preventDefault();
  const restored=()=>{initialize();if(latest)draw(...latest);};
  canvas.addEventListener('webglcontextlost',lost);canvas.addEventListener('webglcontextrestored',restored);
  return {mode:'webgl',draw(model,view,state){latest=[model,{...view},state];draw(model,view,state);},
    dispose(){canvas.removeEventListener('webglcontextlost',lost);canvas.removeEventListener('webglcontextrestored',restored);
      gl.deleteBuffer(mesh);gl.deleteBuffer(marks);gl.deleteProgram(program);cached=null;latest=null;
      gl.getExtension('WEBGL_lose_context')?.loseContext();}};
}
function resize(canvas,view) {
  const ratio=clamp(view.dpr||1,1,2);
  const w=Math.max(1,Math.round(view.width*ratio)),h=Math.max(1,Math.round(view.height*ratio));
  if(canvas.width!==w)canvas.width=w;
  if(canvas.height!==h)canvas.height=h;
}
// Project the same sampled Bézier curves and station centres used in the mesh.
// Sorting the short curve sections also handles routes that pass behind each other.
function softwareRenderer(canvas) {
  const ctx=canvas.getContext('2d');
  const paper=[.965,.952,.894],signal=[.63,.22,.15];
  function draw(model,view,state={}) {
    if(!ctx)return;
    resize(canvas,view);
    const cam=cameraFor(model,view),ratio=canvas.width/cam.w;
    ctx.setTransform(ratio,0,0,ratio,0,0);
    ctx.clearRect(0,0,cam.w,cam.h);
    ctx.lineCap='round';
    const marks=getMarks(model,state),items=[],pen=screenInk(cam.w);
    function pigment(color,mark,depth,body) {
      let ink=color;
      if(mark===1)ink=mix(ink,signal,.70);
      else if(mark===.75)ink=mix(ink,signal,.56);
      else if(mark===.55)ink=mul(ink,.84);
      else if(mark<0)ink=mix(ink,paper,mark<-.8?.73:.20);
      ink=mix(ink,paper,clamp((depth/cam.distance-.80)*.52,0,.21));
      if(body)ink=mix(ink,paper,.055);
      return 'rgb('+ink.map(channel=>Math.round(channel*255)).join(',')+')';
    }
    for(const section of model.routes) {
      const a=projected(cam,section.from),b=projected(cam,section.to);
      if(Math.min(a.depth,b.depth)<.05)continue;
      const depth=(a.depth+b.depth)*.5;
      const mark=markFor(section.owner,marks,false);
      items.push({a,b,depth,width:section.r0*a.scale+section.r1*b.scale+pen.line*2+(mark>.7?1.1:0),
        ink:pigment(section.color,mark,depth,true)});
    }
    for(const station of model.stations) {
      const p=projected(cam,station.center);
      if(p.depth<.05)continue;
      items.push({p,depth:p.depth-station.radius,radius:Math.hypot(station.radius*p.scale,pen.point),
        ink:pigment(station.color,markFor(station.owner,marks,true),p.depth,false)});
    }
    items.sort((a,b)=>b.depth-a.depth);
    for(const item of items) {
      if(item.a) {
        ctx.strokeStyle=item.ink;ctx.lineWidth=item.width;
        ctx.beginPath();ctx.moveTo(item.a.x,item.a.y);ctx.lineTo(item.b.x,item.b.y);ctx.stroke();
      } else {
        const {p,radius,ink}=item;
        for(const [scale,fill] of [[1,ink],[.86,'#f6f3e4'],[.62,ink]]) {
          ctx.beginPath();ctx.arc(p.x,p.y,radius*scale,0,turn);
          ctx.fillStyle=fill;ctx.fill();
        }
      }
    }
  }
  return {mode:'software',draw,dispose(){}};
}
export function createTreeRenderer(canvas,forceSoftware=false) {
  let gl;
  if(!forceSoftware)try{gl=canvas.getContext('webgl',{alpha:true,antialias:true,depth:true,premultipliedAlpha:true});}catch{}
  return gl?gpuRenderer(canvas,gl):softwareRenderer(canvas);
}
