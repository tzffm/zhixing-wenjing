import { buildTreeMesh, createTreeRenderer, projectTreePoint, treeDragDelta } from './tree-mesh.mjs';
import { drawTopicDensity } from './atlas-density.mjs';

const TAU=Math.PI*2;
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
const zero=()=>({x:0,y:0,z:0});
const defaults=()=>({yaw:0,pitch:.13,zoom:1,panX:0,panY:0});
const keyView='zhixing.map.orbit.v1.view';
const keyLeaf='zhixing.map.orbit.v1.leaf:';
const finite=(v,range)=>Number.isFinite(v) && Math.abs(v)<=range;

function load(storage,key) {
  try{return JSON.parse(storage?.getItem(key) || 'null');}catch{return null;}
}
function save(storage,key,value) {
  try{storage?.setItem(key,JSON.stringify(value));}catch{}
}
function create(tag,cls,text) {
  const el=document.createElement(tag);
  el.className=cls;
  if(text!==undefined)el.textContent=text;
  return el;
}
function control(cls,text,label) {
  const el=create('button',cls,text);
  el.type='button';el.title=label;el.setAttribute('aria-label',label);
  return el;
}

const svgNamespace='http://www.w3.org/2000/svg';
function vector(viewBox) {
  const svg=document.createElementNS(svgNamespace,'svg');
  svg.setAttribute('viewBox',viewBox);svg.setAttribute('aria-hidden','true');
  return svg;
}
function path(svg,d,attributes={}) {
  const shape=document.createElementNS(svgNamespace,'path');
  shape.setAttribute('d',d);
  for(const [key,value] of Object.entries(attributes))shape.setAttribute(key,value);
  svg.append(shape);
  return shape;
}
function icon(button,d) {
  const svg=vector('0 0 20 20');
  path(svg,d,{fill:'none',stroke:'currentColor','stroke-width':'1.45','stroke-linecap':'round','stroke-linejoin':'round'});
  button.prepend(svg);
}
function compass() {
  const face=vector('0 0 48 48');
  face.classList.add('orbit-compass');
  path(face,'M24 6v3m0 30v3M6 24h3m30 0h3',{stroke:'currentColor','stroke-width':'.8'});
  path(face,'M24 10a14 14 0 1 1-.01 0',{fill:'none',stroke:'currentColor','stroke-width':'.7'});
  const needle=document.createElementNS(svgNamespace,'g');
  path(needle,'M24 7 28 24 24 22 20 24Z',{fill:'currentColor'});
  path(needle,'M24 41 20 24 24 26 28 24Z',{fill:'none',stroke:'currentColor','stroke-width':'.8'});
  face.append(needle);
  return {face,needle};
}
function topicLabels(tree,layer) {
  const groups=new Map(), ancestry=new Map();
  for(const row of tree.rows) {
    const tag=row.parent?ancestry.get(row.parent):row.node.tags?.[0];
    if(!tag)continue;
    ancestry.set(row,tag);
    if(!groups.has(tag))groups.set(tag,{name:tag,ids:[],depths:[]});
    groups.get(tag).ids.push(String(row.node.id));
    groups.get(tag).depths.push(row.depth);
  }
  return [...groups.values()].map(group=>{
    const label=create('span','orbit-place',group.name),leader=create('i','orbit-leader');
    label.hidden=leader.hidden=true;
    layer.append(leader,label);
    return {...group,label,leader};
  });
}

function overlaps(a,b,margin=0) {
  return a.x < b.x+b.w+margin && b.x < a.x+a.w+margin &&
    a.y < b.y+b.h+margin && b.y < a.y+a.h+margin;
}

function captionPlacement(target,w,h,stage,blocked,points,curveSamples) {
  const gap=target.radius+13, diagonal=gap*.72;
  const placements=[
    [gap,-h/2],[-w-gap,-h/2],[-w/2,gap],[-w/2,-h-gap],
    [diagonal,-h-diagonal],[-w-diagonal,-h-diagonal],
    [diagonal,diagonal],[-w-diagonal,diagonal]
  ];
  let best;
  for(const [dx,dy] of placements){
    const x=clamp(target.x+dx,8,stage.width-w-8),y=clamp(target.y+dy,8,stage.height-h-8);
    const box={x,y,w,h};
    const endX=clamp(target.x,x,x+w),endY=clamp(target.y,y,y+h);
    const length=Math.hypot(endX-target.x,endY-target.y);
    let score=length*.12+(Math.abs(x-target.x-dx)+Math.abs(y-target.y-dy))*.2;
    for(const rect of blocked)if(overlaps(rect,box,4))score+=180;
    for(const p of points) {
      const distance=Math.hypot(clamp(p.x,x,x+w)-p.x,clamp(p.y,y,y+h)-p.y);
      if(distance<p.radius+3)score+=p===target ? 280 : 90;
    }
    for(const p of curveSamples)if(p.x>=x-2 && p.x<=x+w+2 && p.y>=y-2 && p.y<=y+h+2)score+=6;
    if(!best || score<best.score)best={box,endX,endY,length,score};
  }
  return best;
}

function positionLeader(leader,p,endX,endY,start) {
  const dx=endX-p.x,dy=endY-p.y,length=Math.hypot(dx,dy);
  leader.hidden=length<=start+1;
  if(leader.hidden)return;
  leader.style.left=(p.x+dx/length*start)+'px';leader.style.top=(p.y+dy/length*start)+'px';
  leader.style.width=(length-start)+'px';
  leader.style.transform='rotate('+Math.atan2(dy,dx)+'rad)';
}

function placeTopics(groups,positions,blocked,width,height,active,matches,model,curveSamples) {
  const limit=width<480?2:4;
  const margin=width<480?10:22;
  const ordered=[...groups].sort((a,b)=>
    Number(b.ids.includes(active))-Number(a.ids.includes(active)) || b.ids.length-a.ids.length);
  let placed=0;
  const points=[...positions.values()].filter(p=>p.visible);
  for(const group of ordered) {
    const {label,leader}=group;
    label.hidden=leader.hidden=true;
    if(placed===limit || matches && !group.ids.some(id=>matches.has(id)))continue;
    label.style.setProperty('--place-color',model.topicColors?.get(group.name)||'#3b665c');
    label.hidden=false;
    const w=label.offsetWidth,h=label.offsetHeight;
    const candidates=group.ids.map((id,i)=>({p:positions.get(id),depth:group.depths[i]}))
      .filter(({p})=>p?.visible)
      .sort((a,b)=>b.depth-a.depth);
    let best=null;
    for(const {p,depth} of candidates.slice(0,14)){
      for(const side of [-1,1])for(const dy of [-19,19,-39,39,0]){
        const endX=p.x+side*(width<480?14:22), endY=p.y+dy;
        const x=side===1?endX+4:endX-w-4,y=endY-h/2;
        const box={x,y,w,h};
        if(x<margin || y<margin || x+w>width-margin || y+h>height-48)continue;
        if(blocked.some(rect=>overlaps(rect,box,4)))continue;
        if(points.some(q=>overlaps({x:q.x-q.radius,y:q.y-q.radius,w:2*q.radius,h:2*q.radius},box,2)))continue;
        const outward=(p.x-width/2)*side/width;
        const lineUnderText=curveSamples.some(q=>q.x>=x-2 && q.x<=x+w+2 && q.y>=y-2 && q.y<=y+h+2);
        const score=depth*.35+outward*8-Math.abs(dy)*.015-(lineUnderText?14:0);
        if(!best || best.score<score)best={box,score,p,endX,endY};
      }
    }
    if(!best){label.hidden=true;continue;}
    const {box,p,endX,endY}=best;
    label.style.left=box.x+'px';label.style.top=box.y+'px';
    positionLeader(leader,p,endX,endY,p.radius+1);
    blocked.push(box);placed++;
  }
}

export function mountOrbitTree(host,{tree,seed,selectedId=null,storage,onSelect}) {
  const records=tree.rows;
  const saved=storage;
  const camera=defaults(), last=load(saved,keyView);
  const hasSavedView=last && [last.yaw,last.pitch,last.zoom,last.panX,last.panY].every(v=>finite(v,100000));
  if(hasSavedView) {
    camera.yaw=last.yaw%TAU;camera.pitch=clamp(last.pitch,-.64,1.24);
    camera.zoom=clamp(last.zoom,.48,3.6);camera.panX=last.panX;camera.panY=last.panY;
  }
  const screen=create('div','orbit-scene');
  const stage=create('div','orbit-stage');
  stage.tabIndex=0;stage.setAttribute('role','group');
  stage.setAttribute('aria-label','三维问径树，可用方向键转动，加减键缩放，Home 键复位');
  let canvas=create('canvas','orbit-canvas');
  canvas.setAttribute('aria-hidden','true');
  const anchors=create('div','orbit-anchors');
  anchors.setAttribute('role','group');anchors.setAttribute('aria-label','树上的问题');
  const caption=create('span','orbit-leaf-caption');
  caption.setAttribute('aria-hidden','true');caption.hidden=true;
  const captionLeader=create('i','orbit-caption-leader');
  captionLeader.setAttribute('aria-hidden','true');captionLeader.hidden=true;
  const labels=create('div','orbit-place-layer');
  labels.setAttribute('aria-hidden','true');
  const themes=topicLabels(tree,labels);
  const density=create('canvas','orbit-density');
  density.setAttribute('aria-hidden','true');
  const densityContext=density.getContext('2d');
  stage.append(canvas,density,labels,anchors,captionLeader,caption);
  const modes=create('div','orbit-modes');
  modes.setAttribute('role','group');modes.setAttribute('aria-label','拖动方式');
  const orbit=control('orbit-mode','环绕','环绕树冠'),pan=control('orbit-mode','平移','平移视角');
  icon(orbit,'M15 5c2.5 0 3.4 1.5 2.4 3.3-1.8 3.1-8.6 7-12.5 7.3-3 .2-3-1.6-1.2-3.8M5.8 7.2a4.8 4.8 0 1 1 .2 6.4');
  icon(pan,'M10 2v16M2 10h16M7.6 4.5 10 2l2.4 2.5m0 11L10 18l-2.4-2.5M4.5 7.6 2 10l2.5 2.4m11 0L18 10l-2.5-2.4');
  modes.append(orbit,pan);
  const zooms=create('div','orbit-zooms');
  zooms.setAttribute('role','group');zooms.setAttribute('aria-label','三维视角');
  const less=control('orbit-zoom','','缩小三维树'),more=control('orbit-zoom','','放大三维树'),home=control('orbit-reset','','复位三维视角');
  icon(less,'M4 10h12');icon(more,'M4 10h12m-6-6v12');
  icon(home,'M4.1 9A6 6 0 1 1 5.2 14.4M3.2 4.7 4 9.8l5-.7');
  zooms.append(less,more,home);
  const hint=create('span','orbit-hint');
  const orientation=compass();
  screen.append(stage,modes,zooms,hint,orientation.face);
  const legend=create('div','orbit-legend');
  legend.append(create('span','orbit-key-points','近期或常搜的问题更大'));
  if(themes.some(theme=>theme.ids.length>1))legend.append(create('span','orbit-key-density','同主题问题聚集区'));
  if(records.length)screen.append(legend);
  host.replaceChildren(screen);

  const offsets=new Map(), pins=new Map(), nodes=new Map(), projected=new Map();
  const parents=new Map(records.filter(row=>row.parent).map(row=>[String(row.node.id),String(row.parent.node.id)]));
  function predecessors(id) {
    const result=new Set();
    for(let p=parents.get(id);p && !result.has(p);p=parents.get(p))result.add(p);
    return result;
  }
  let active=selectedId==null?null:String(selectedId), hovered=null, matches=null;
  let ancestors=predecessors(active);
  let mode='orbit', frame=0, wheelTimer=0, disposed=false, modelDirty=false, width=0,height=0;
  const events=new AbortController();
  function listen(target,event,fn,options={}) {
    target.addEventListener(event,fn,{...options,signal:events.signal});
  }
  for(const {node} of records) {
    const id=String(node.id);
    nodes.set(id,node);
    const offset=load(saved,keyLeaf+encodeURIComponent(id));
    if(offset && [offset.x,offset.y,offset.z].every(v=>finite(v,10000)))offsets.set(id,offset);
    const pin=control('orbit-node','',node.query+'，搜索 '+(node.searchCount||1)+' 次');
    pin.dataset.nodeId=id;pin.dataset.searchCount=String(node.searchCount||1);
    pin.setAttribute('aria-description','选择以查看问题。拖动移动节点，按住 Shift 并按方向键可微调位置。');
    pin.setAttribute('aria-keyshortcuts','Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown');
    anchors.append(pin);pins.set(id,pin);
    listen(pin,'focus',()=>{hovered=id;schedule();});
    listen(pin,'blur',()=>{if(hovered===id)hovered=null;schedule();});
    listen(pin,'click',e=>{
      if(e.detail===0)pick(id); // Keyboard and assistive technology synthesize click.
    });
  }
  let model=buildTreeMesh(tree,seed,offsets), automatic=!hasSavedView;
  let lastDensityModel,lastDensityView,lastDensityMatches;
  let renderer;
  function softwareCanvas() {
    const next=create('canvas','orbit-canvas');
    next.setAttribute('aria-hidden','true');
    canvas.replaceWith(next);canvas=next;
    renderer=createTreeRenderer(canvas,true);
  }
  function openRenderer(){
    try {
      try{renderer=createTreeRenderer(canvas);}
      catch{softwareCanvas();}
      screen.dataset.renderer=renderer.mode;
    }catch{
      screen.dataset.renderer='unavailable';
      hint.textContent='当前设备无法绘制三维场景，可切换到平面图。';
    }
  }
  openRenderer();
  function view(){return {...camera,width,height,dpr:Math.min(window.devicePixelRatio || 1,2)};}
  function saveView(){automatic=false;save(saved,keyView,camera);}
  function fitCamera() {
    Object.assign(camera,defaults());
    if(!model.anchors.size)return;
    const mobile=width<560, left=mobile?16:30, top=mobile?53:48, bottom=height-(mobile?77:51);
    const innerW=width-2*left,innerH=bottom-top;
    if(innerW<=0 || innerH<=0)return;
    const all=[...model.anchors].map(([id,p])=>({id,p,r:model.nodeRadii.get(id)}));
    if(all.length===1){
      const point=projectTreePoint(model,view(),all[0].p);
      camera.panX=width/2-point.x;
      camera.panY=(top+bottom)/2-point.y;
      return;
    }
    for(const p of model.junctions)all.push({p,r:.04});
    const step=Math.max(1,Math.ceil(all.length/68));
    const sample=all.filter((_,i)=>i%step===0 || i===all.length-1);
    const sampleIndex=new Map(sample.filter(item=>item.id!=null).map(({id},i)=>[id,i]));
    const links=[...parents].filter(([a,b])=>sampleIndex.has(a) && sampleIndex.has(b))
      .map(([a,b])=>[sampleIndex.get(a),sampleIndex.get(b)]);
    const maxZoom=2.15;
    const v={...view(),panX:0,panY:0};
    function bounds(items) {
      let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity,near=Infinity,far=0;
      const points=[];
      for(const {p,r,id} of items){
        const q=projectTreePoint(model,v,p), radius=r*q.scale+2;
        if(q.depth<=.05)return null;
        near=Math.min(near,q.depth);far=Math.max(far,q.depth);
        minX=Math.min(minX,q.x-radius);maxX=Math.max(maxX,q.x+radius);
        minY=Math.min(minY,q.y-radius);maxY=Math.max(maxY,q.y+radius);
        if(id!=null)points.push(q);
      }
      return {minX,maxX,minY,maxY,w:maxX-minX,h:maxY-minY,depthRatio:far/near,points};
    }
    const fits=box=>box && box.w<=innerW && box.h<=innerH && box.depthRatio<=2.15;
    let best=-Infinity;
    for(const pitch of [.09,.31,.54])for(let i=0;i<18;i++) {
      v.pitch=pitch;v.yaw=i*TAU/18;
      // Zoom moves the eye. Score the actual fitted perspective, including
      // its foreshortening, rather than scaling a distant projection.
      let lo=.48,hi=maxZoom;
      for(let pass=0;pass<5;pass++){
        v.zoom=(lo+hi)/2;
        const trial=bounds(sample);
        if(fits(trial))lo=v.zoom;else hi=v.zoom;
      }
      v.zoom=lo;
      const box=bounds(sample);if(!box)continue;
      let spacing=0,tightest=1;
      for(let j=0;j<box.points.length;j++){
        const a=box.points[j];let nearest=Infinity;
        for(let k=0;k<box.points.length;k++)if(k!==j){
          const b=box.points[k];nearest=Math.min(nearest,(a.x-b.x)**2+(a.y-b.y)**2);
        }
        const clearance=Math.min(1,Math.sqrt(nearest)/(mobile?48:42));
        spacing+=clearance;tightest=Math.min(tightest,clearance);
      }
      // Reject views where an unrelated waypoint appears to sit on a follow-up path.
      let occlusions=0,downward=0;
      for(const [i,j] of links){
        const a=box.points[i],b=box.points[j],dx=b.x-a.x,dy=b.y-a.y;
        if(dy<0)downward+=-dy/Math.max(1,Math.hypot(dx,dy));
        for(const [k,p] of box.points.entries()){
          if(k===i || k===j)continue;
          const t=((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1);
          if(t>0 && t<1 && Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy)<14)occlusions++;
        }
      }
      const score=spacing/box.points.length+.48*tightest-(.40*occlusions+.46*downward)/Math.max(1,links.length)
        +.38*box.h/innerH+.23*box.w/innerW;
      if(score>best){best=score;camera.yaw=v.yaw;camera.pitch=v.pitch;}
    }
    v.yaw=camera.yaw;v.pitch=camera.pitch;
    let lo=.48,hi=maxZoom;
    for(let i=0;i<11;i++){
      v.zoom=(lo+hi)/2;const box=bounds(all);
      if(fits(box))lo=v.zoom;else hi=v.zoom;
    }
    camera.zoom=v.zoom=lo;
    const box=bounds(all);
    if(box){
      camera.panX=(width-box.minX-box.maxX)/2;
      camera.panY=(top+bottom-box.minY-box.maxY)/2;
    }
  }
  function setMode(next) {
    mode=next;stage.dataset.mode=mode;
    orbit.setAttribute('aria-pressed',String(mode==='orbit'));pan.setAttribute('aria-pressed',String(mode==='pan'));
    const touch=window.matchMedia('(pointer: coarse)').matches;
    if(renderer)hint.textContent=(mode==='orbit'?'拖动环绕':'拖动平移')+(touch?' · 双指缩放':' · 滚轮缩放');
  }
  setMode('orbit');
  function size() {
    const w=stage.clientWidth,h=stage.clientHeight;
    if(!w || !h)return;
    const changed=w!==width || h!==height;
    width=w;height=h;
    if(automatic && changed)fitCamera();
    camera.panX=clamp(camera.panX,-w*1.8,w*1.8);camera.panY=clamp(camera.panY,-h*1.8,h*1.8);
    render();
  }
  function render() {
    if(disposed || !width || !height)return;
    if(modelDirty){model=buildTreeMesh(tree,seed,offsets);modelDirty=false;}
    const v=view();
    screen.dataset.yaw=String(camera.yaw);
    screen.dataset.pitch=String(camera.pitch);
    screen.dataset.zoom=String(camera.zoom);
    orientation.needle.setAttribute('transform','rotate('+(camera.yaw*180/Math.PI)+' 24 24)');
    renderer?.draw(model,v,{selectedId:active,ancestorIds:ancestors,highlightIds:matches});
    let near=Infinity,far=0;
    projected.clear();
    for(const [id,point] of model.anchors){
      const p=projectTreePoint(model,v,point);
      p.radius=Math.max(4,(model.nodeRadii.get(id)||0)*p.scale+2);
      projected.set(String(id),p);
      if(p.visible){near=Math.min(near,p.depth);far=Math.max(far,p.depth);}
    }
    const densityView=[v.width,v.height,v.dpr,v.yaw,v.pitch,v.zoom,v.panX,v.panY].join('|');
    if(lastDensityView!==densityView || lastDensityModel!==model || lastDensityMatches!==matches){
      drawTopicDensity(densityContext,themes,projected,model,v,matches);
      lastDensityView=densityView;lastDensityModel=model;lastDensityMatches=matches;
    }
    for(const [id,pin] of pins) {
      const p=projected.get(id);
      const visible=!!p && p.visible && p.x>=0 && p.y>=0 && p.x<=width && p.y<=height;
      pin.hidden=!visible;
      pin.setAttribute('aria-pressed',String(active===id));
      pin.classList.toggle('is-ancestor',ancestors.has(id));
      pin.classList.toggle('is-match',!!matches?.has(id));
      pin.classList.toggle('is-muted',!!matches && !matches.has(id));
      if(!visible)continue;
      pin.style.left=p.x+'px';pin.style.top=p.y+'px';
      const radius=model.nodeRadii?.get(id);
      const diameter=Number.isFinite(radius)?2*radius*p.scale:10;
      pin.style.setProperty('--orb-diameter',clamp(diameter+7,13,78)+'px');
      pin.style.zIndex=String(Math.round(100*(far-p.depth)/Math.max(.0001,far-near))+1);
    }
    const label=hovered || active;
    const target=projected.get(label);
    const showLabel=!!target && !pins.get(label)?.hidden && nodes.has(label) && !screen.classList.contains('orbit-moving');
    caption.hidden=captionLeader.hidden=!showLabel;
    const stageBox=stage.getBoundingClientRect();
    const blocked=[modes,zooms,orientation.face,legend,hint].map(el=>{
      const rect=el.getBoundingClientRect();
      return {x:rect.left-stageBox.left,y:rect.top-stageBox.top,w:rect.width,h:rect.height};
    });
    const stride=Math.max(3,Math.ceil(model.routes.length/160));
    const curveSamples=[];
    for(let i=0;i<model.routes.length;i+=stride)curveSamples.push(projectTreePoint(model,v,model.routes[i].to));
    if(showLabel){
      const name=nodes.get(label).query;
      if(caption.textContent!==name)caption.textContent=name;
      const nearPoints=[...projected.values()].filter(p=>p.visible);
      const {box,endX,endY}=captionPlacement(target,caption.offsetWidth,caption.offsetHeight,v,blocked,nearPoints,curveSamples);
      caption.style.left=(box.x+box.w/2)+'px';
      caption.style.top=box.y+'px';
      positionLeader(captionLeader,target,endX,endY,target.radius+2);
      blocked.push(box);
    }
    placeTopics(themes,projected,blocked,width,height,label,matches,model,curveSamples);
    less.disabled=camera.zoom<=.481;more.disabled=camera.zoom>=3.599;
  }
  function schedule() {
    if(!frame && !disposed)frame=requestAnimationFrame(()=>{frame=0;render();});
  }
  function select(id,focus=false) {
    active=id==null?null:String(id);
    ancestors=predecessors(active);
    hovered=null;
    if(focus && model.anchors.has(active) && width && height) {
      const point=model.anchors.get(active), [cx,,cz]=model.center;
      camera.yaw=Math.atan2(point[0]-cx,point[2]-cz);
      camera.panX=0;camera.panY=0;
      const p=projectTreePoint(model,view(),point);
      camera.panX=clamp(width/2-p.x,-width,width);
      camera.panY=clamp(height*.45-p.y,-height,height);
      saveView();
      render();
      pins.get(active)?.focus({preventScroll:true});
    } else schedule();
  }
  function pick(id) {
    if(!nodes.has(id))return;
    select(id);onSelect?.(id);
  }
  function zoom(factor) {camera.zoom=clamp(camera.zoom*factor,.48,3.6);schedule();}
  function reset() {
    automatic=true;try{saved?.removeItem(keyView);}catch{}
    fitCamera();schedule();
  }
  listen(orbit,'click',()=>setMode('orbit'));
  listen(pan,'click',()=>setMode('pan'));
  listen(home,'click',reset);
  listen(less,'click',()=>{zoom(1/1.22);saveView();});
  listen(more,'click',()=>{zoom(1.22);saveView();});
  listen(stage,'wheel',e=>{
    e.preventDefault();
    zoom(Math.exp(-clamp(e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?height:1),-250,250)*.0017));
    clearTimeout(wheelTimer);wheelTimer=setTimeout(()=>{wheelTimer=0;saveView();},120);
  },{passive:false});

  function leafOffset(id,from,dx,dy) {
    const delta=treeDragDelta(model,view(),id,dx,dy);
    if(!delta)return;
    const lim=Math.max(.2,model.radius)*2;
    offsets.set(id,{x:clamp(from.x+delta.x,-lim,lim),y:clamp(from.y+delta.y,-lim,lim),z:clamp(from.z+delta.z,-lim,lim)});
    modelDirty=true;schedule();
  }
  function persistLeaf(id){if(offsets.has(id))save(saved,keyLeaf+encodeURIComponent(id),offsets.get(id));}
  const points=new Map();
  let drag=null;
  function nearbyNode(e) {
    if(!e.target.closest('.orbit-node'))return null;
    // Neighbouring hit areas can overlap in perspective. Choose the closest
    // actual centre, with the nearer 3D point breaking a depth tie.
    const rect=stage.getBoundingClientRect();
    const x=e.clientX-rect.left,y=e.clientY-rect.top;
    let nearest=null,distance=Infinity,depth=Infinity;
    for(const [id,p] of projected){
      if(!p.visible)continue;
      const d=Math.hypot(p.x-x,p.y-y);
      const radius=Math.max(e.pointerType==='touch'?24:17,p.radius+3);
      if(d>radius || d>distance || (d===distance && p.depth>=depth))continue;
      nearest=id;distance=d;depth=p.depth;
    }
    return nearest;
  }
  function begin(forceBackground=false) {
    const group=[...points.values()];
    if(!group.length){drag=null;return;}
    const [a,b]=group;
    const id=!b && !forceBackground && a.id;
    drag={type:b?'pinch':id?'leaf':a.pan?'pan':mode,id,x:a.x,y:a.y,
      from:{...camera},offset:id?(offsets.get(id)||zero()):null,moved:forceBackground};
    if(b){
      drag.x=(a.x+b.x)/2;drag.y=(a.y+b.y)/2;
      drag.distance=Math.max(2,Math.hypot(a.x-b.x,a.y-b.y));
      drag.moved=true;
    }
  }
  listen(stage,'pointerdown',e=>{
    if((e.button!==0 && e.button!==1 && e.button!==2) || points.size>=2)return;
    const id=nearbyNode(e);
    if(drag?.type==='leaf' && drag.moved)persistLeaf(drag.id);
    points.set(e.pointerId,{x:e.clientX,y:e.clientY,id,pan:e.shiftKey || e.button!==0,touch:e.pointerType==='touch'});
    e.preventDefault();stage.setPointerCapture(e.pointerId);
    begin();
  });
  listen(stage,'contextmenu',e=>e.preventDefault());
  listen(stage,'pointermove',e=>{
    const pt=points.get(e.pointerId);
    if(!pt){
      if(!points.size && e.pointerType!=='touch'){
        const id=nearbyNode(e);
        if(hovered!==id){hovered=id;schedule();}
      }
      return;
    }
    pt.x=e.clientX;pt.y=e.clientY;
    if(!drag)return;
    const [a,b]=points.values();
    const x=b?(a.x+b.x)/2:a.x,y=b?(a.y+b.y)/2:a.y;
    const dx=x-drag.x,dy=y-drag.y;
    if(!drag.moved && Math.hypot(dx,dy)<(a.touch?8:4))return;
    e.preventDefault();
    drag.moved=true;screen.classList.add('orbit-moving');
    if(drag.type==='pinch' || drag.type==='pan'){
      camera.panX=clamp(drag.from.panX+dx,-width*1.8,width*1.8);
      camera.panY=clamp(drag.from.panY+dy,-height*1.8,height*1.8);
      if(b)camera.zoom=clamp(drag.from.zoom*Math.hypot(a.x-b.x,a.y-b.y)/drag.distance,.48,3.6);
    }else if(drag.type==='leaf'){
      leafOffset(drag.id,drag.offset,dx,dy);
    }else{
      camera.yaw=(drag.from.yaw-dx*.009)%TAU;
      camera.pitch=clamp(drag.from.pitch+dy*.007,-.64,1.24);
    }
    schedule();
  });
  listen(stage,'pointerleave',()=>{if(!points.size){hovered=null;schedule();}});
  function finish(e,cancelled) {
    if(!points.has(e.pointerId))return;
    const g=drag;
    points.delete(e.pointerId);
    if(stage.hasPointerCapture(e.pointerId))stage.releasePointerCapture(e.pointerId);
    if(cancelled && g){
      if(g.type==='leaf' && g.moved){offsets.set(g.id,g.offset);modelDirty=true;}
      else Object.assign(camera,g.from);
    }else if(g?.type==='leaf'){
      if(g.moved)persistLeaf(g.id);
      pick(g.id);
    }else if(g?.moved)saveView();
    begin(true);
    if(!points.size)screen.classList.remove('orbit-moving');
    schedule();
  }
  listen(stage,'pointerup',e=>finish(e,false));
  listen(stage,'pointercancel',e=>finish(e,true));
  listen(stage,'lostpointercapture',e=>finish(e,true));
  listen(stage,'keydown',e=>{
    const steps={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
    const step=steps[e.key];
    const id=e.target.closest('.orbit-node')?.dataset.nodeId;
    if(step){
      if(e.shiftKey && id){
        leafOffset(id,offsets.get(id)||zero(),step[0]*8,step[1]*8);persistLeaf(id);
      }else if(e.shiftKey || mode==='pan'){
        camera.panX=clamp(camera.panX+step[0]*18,-width*1.8,width*1.8);
        camera.panY=clamp(camera.panY+step[1]*18,-height*1.8,height*1.8);
      }else{camera.yaw=(camera.yaw+step[0]*.22)%TAU;camera.pitch=clamp(camera.pitch-step[1]*.13,-.64,1.24);}
    }else if(e.key==='+' || e.key==='=')zoom(1.22);
    else if(e.key==='-')zoom(1/1.22);
    else if(e.key==='Home')reset();
    else return;
    e.preventDefault();saveView();schedule();
  });
  listen(canvas,'webglcontextlost',e=>{
    e.preventDefault();renderer?.dispose();softwareCanvas();screen.dataset.renderer=renderer.mode;schedule();
  });
  const observer=typeof ResizeObserver==='function'?new ResizeObserver(size):null;
  if(observer)observer.observe(stage);else listen(window,'resize',size);
  size();
  return {select,resize:size,
    highlight(ids){matches=ids?new Set([...ids].map(String)):null;schedule();},
    destroy(){
      disposed=true;events.abort();observer?.disconnect();cancelAnimationFrame(frame);
      clearTimeout(wheelTimer);
      if(wheelTimer)saveView();
      renderer?.dispose();screen.remove();
    }
  };
}
