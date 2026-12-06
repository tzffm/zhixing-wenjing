// A question has a fixed place in the crown in three dimensions. The camera
// projects the crown onto the map; labels remain upright at the end of a stem.
const TAU = Math.PI * 2;
const limit = (value, low, high) => Math.min(high, Math.max(low, value));
const mix = (a, b, t) => a + (b - a) * t;

function hash(value) {
  let n = 2166136261;
  for (const c of String(value)) n = Math.imul(n ^ c.charCodeAt(0), 16777619);
  return (n >>> 0) / 4294967296;
}

function project(x, lift, z, camera) {
  const horizontal = x * camera.cos - z * camera.sin;
  const depth = x * camera.sin + z * camera.cos;
  const scale = camera.focal / (camera.focal - depth * .45);
  return {x:horizontal * scale, y:(-lift + depth * .19) * scale, depth, scale};
}

function reserve(x, y, row, placed, bounds) {
  const w = row.leafWidth, h = row.leafHeight;
  const gap = 7;
  function candidate(dx, dy) {
    let cx = x + dx, cy = y + dy;
    if (bounds) {
      cx = limit(cx, bounds.left + w/2, bounds.right - w/2);
      cy = limit(cy, bounds.top + h + 7, bounds.bottom);
    }
    return {x:cx,y:cy,l:cx-w/2-gap/2,r:cx+w/2+gap/2,t:cy-h-7-gap/2,b:cy-7+gap/2};
  }
  const clear = rect => placed.every(other => rect.r <= other.l || rect.l >= other.r || rect.b <= other.t || rect.t >= other.b);
  const preferred = candidate(0,0);
  if (clear(preferred)) {placed.push(preferred);return preferred;}
  const options = [];
  for (const other of placed) {
    // The closest clear position usually touches an already placed label.
    const xs = [other.l-w/2-gap/2, other.r+w/2+gap/2];
    const ys = [other.t+7-gap/2, other.b+h+7+gap/2];
    for (const px of xs) options.push(candidate(px-x,0));
    for (const py of ys) options.push(candidate(0,py-y));
  }
  if (bounds) for (const px of [bounds.left+w/2,bounds.right-w/2]) {
    for(const other of placed) for(const py of [other.t+7-gap/2,other.b+h+7+gap/2]) options.push(candidate(px-x,py-y));
  }
  options.sort((a,b) => (a.x-x)**2 + ((a.y-y)*1.2)**2 - (b.x-x)**2 - ((b.y-y)*1.2)**2);
  for (const item of options) if (clear(item)) {placed.push(item);return item;}
  // A crowded portrait view can use the surrounding pannable canopy.
  if (bounds) return reserve(x,y,row,placed,null);
  let high = preferred.t;
  for (const other of placed) high=Math.min(high,other.t);
  const item=candidate(0,high-preferred.b-1);
  placed.push(item);return item;
}

// If perspective brings several labels behind one another on a small screen,
// find the least-displaced arrangement that fits the entire young tree. With
// at most five leaves there are only 541 ordered partitions to consider.
function fitYoungTree(rows,bounds) {
  const w=bounds.right-bounds.left, gap=7;
  const byId=new Map(rows.map((row,i)=>[row,i]));
  const maskAll=(1<<rows.length)-1;
  const shelves=new Map();
  for(let mask=1;mask<=maskAll;mask++) {
    const items=rows.filter((_,i)=>mask&(1<<i)).sort((a,b)=>a.projectionX-b.projectionX);
    if(items.reduce((sum,r)=>sum+r.leafWidth,0)+gap*(items.length-1)>w)continue;
    const x=[];
    let left=bounds.left;
    for(const r of items) {const center=Math.max(r.projectionX,left+r.leafWidth/2);x.push(center);left=center+r.leafWidth/2+gap;}
    let right=bounds.right;
    for(let i=items.length-1;i>=0;i--){x[i]=Math.min(x[i],right-items[i].leafWidth/2);right=x[i]-items[i].leafWidth/2-gap;}
    const depth=items.reduce((sum,r)=>sum+r.projectionY,0)/items.length;
    shelves.set(mask,{items,x,depth,h:Math.max(...items.map(r=>r.leafHeight))});
  }
  let best,score=Infinity;
  function tryOrder(order) {
    const y=[];
    let top=bounds.top+7;
    for(const shelf of order){const bottom=Math.max(shelf.depth,top+shelf.h);y.push(bottom);top=bottom+gap;}
    let bottom=bounds.bottom;
    for(let i=order.length-1;i>=0;i--){y[i]=Math.min(y[i],bottom);bottom=y[i]-order[i].h-gap;}
    if(y[0]-order[0].h-7<bounds.top-.01)return;
    const xy=new Array(rows.length);
    let cost=0;
    order.forEach((shelf,i)=>shelf.items.forEach((row,j)=>{
      xy[byId.get(row)]=[shelf.x[j],y[i]];
      cost+=(shelf.x[j]-row.projectionX)**2+1.6*(y[i]-row.projectionY)**2;
    }));
    for(let i=0;i<rows.length;i++)if(rows[i].parent){
      const parent=xy[byId.get(rows[i].parent)];
      if(parent) {
        if(xy[i][1]>=parent[1])cost+=250000;
        const opposing=xy[i][0]*parent[0]<0;
        cost+=(opposing?.85:.21)*(xy[i][0]-parent[0])**2;
      }
    }
    if(cost<score){score=cost;best=xy;}
  }
  function build(order,remaining,used) {
    if(!remaining){tryOrder(order);return;}
    for(let mask=remaining;mask;mask=(mask-1)&remaining) {
      const shelf=shelves.get(mask);
      if(!shelf)continue;
      const height=used+shelf.h+(order.length?gap:0);
      if(height+7>bounds.bottom-bounds.top)continue;
      build([...order,shelf],remaining^mask,height);
    }
  }
  build([],maskAll,0);
  if(best)rows.forEach((row,i)=>{[row.baseX,row.baseY]=best[i];});
}

export function layoutLivingTree(tree, width, height, positions, angle=0) {
  const phone=width<540, count=tree.rows.length;
  const tips=tree.roots.reduce((sum,r)=>sum+(r.leaves||1),0) || 1;
  const bands=tips<=5 ? 1 : Math.max(1,Math.round(Math.sqrt(tips/2.4)));
  const columns=Math.ceil(tips/bands);
  const baseWidth=phone ? 119 : 158;
  const radius=columns===1 ? (phone?48:91) :
    Math.max((phone ? 43 : 87)*(columns-1), Math.min(width*(phone?.32:.355),320));
  const floor=phone?49:54;
  const levelStep=phone?102:118;
  const budget=height-floor-(phone?98:109)-18;
  const firstLift=Math.max(phone?116:147, Math.min(budget-8, budget-Math.min(tree.maxDepth-1,3)*levelStep));
  const maxWorldRadius=Math.max(radius,138);
  const camera={cos:Math.cos(angle),sin:Math.sin(angle),focal:Math.max(850,maxWorldRadius*3.7)};
  const span=new Map();
  let slot=0;
  const roots=tree.roots;
  // 'roots' is already grouped by topic. Siblings inherit contiguous territory.
  for(const root of roots) {
    const stack=[[root,slot]];
    while(stack.length) {
      const [row,start]=stack.pop();
      const leaves=row.leaves || 1;
      span.set(row,start+(leaves-1)/2);
      let end=start+leaves;
      for(let i=row.children.length-1;i>=0;i--) {
        const child=row.children[i];end-=child.leaves||1;stack.push([child,end]);
      }
    }
    slot+=root.leaves||1;
  }
  const placed=[];
  const bounds=count<=5 && height>=310 ? {left:-width/2+9,right:width/2-9,top:-height+floor+8,bottom:-(phone?43:69)} : null;
  let minX=-width/2,maxX=width/2,minY=floor-height,maxY=floor;
  let nearestLift=Infinity;
  for(const row of tree.rows) {
    const seed=hash(row.node.id), rank=span.get(row) || 0;
    const tier=Math.floor(rank/columns);
    const cell=rank-tier*columns;
    const occupied=Math.min(columns,tips-tier*columns);
    const u=occupied===1 ? 0 : (cell-(occupied-1)/2)/Math.max(1,(columns-1)/2)*(tier%2?-1:1);
    const single=columns===1;
    const x=single ? radius*Math.sin(1.05+row.depth*1.76) : u*radius;
    const z=(Math.sin(rank*2.19 + row.depth*1.42 + .3)*.68 + .32*(seed-.5)) *
      Math.min(210,phone?radius*.48+16:radius*.65+14);
    const arch=single?0:(1-Math.abs(u))*(phone?19:38);
    const lift=firstLift+(row.depth-1)*levelStep+tier*(phone?99:113)+arch+(seed-.5)*17;
    const p=project(x,lift,z,camera);
    row.depthFactor=limit(.5+p.depth/(maxWorldRadius*2.1),0,1);
    const power=limit(Number(row.leafSize)||1,.80,1.46);
    row.leafWidth=Math.round(baseWidth*power*(.965+.07*row.depthFactor));
    row.leafHeight=Math.round((phone?78:85)*(.48+.52*power)*(.975+.05*row.depthFactor));
    row.side=p.x < -2 ? -1 : 1;
    row.seed=seed;
    row.world={x,y:lift,z};
    row.projectionX=p.x;row.projectionY=p.y;
    const rect=reserve(p.x,p.y,row,placed,bounds);
    row.baseX=rect.x;row.baseY=rect.y;
  }
  if(bounds && tree.rows.some(r=>r.baseX-r.leafWidth/2<bounds.left-.1 || r.baseX+r.leafWidth/2>bounds.right+.1 ||
    r.baseY-r.leafHeight-7<bounds.top-.1 || r.baseY>bounds.bottom+.1 || (phone && r.parent && r.baseY>=r.parent.baseY-18)))fitYoungTree(tree.rows,bounds);
  for(const row of tree.rows) {
    row.side=row.baseX<-2?-1:1;
    if (!row.parent) nearestLift=Math.min(nearestLift,-row.baseY);
    minX=Math.min(minX,row.baseX-row.leafWidth/2);
    maxX=Math.max(maxX,row.baseX+row.leafWidth/2);
    minY=Math.min(minY,row.baseY-row.leafHeight-12);
    maxY=Math.max(maxY,row.baseY+12);
  }
  const padX=Math.max(100,Math.round(width*.52)),padY=Math.max(95,Math.round(height*.55));
  const origin={x:Math.ceil(padX-minX),y:Math.ceil(padY-minY)};
  const geo={origin,homeX:origin.x-width/2,homeY:origin.y-height+floor,
    width:Math.ceil(origin.x+maxX+padX),height:Math.ceil(origin.y+maxY+padY),
    cardWidth:baseWidth,camera,phone,angle,groups:[],trunkHeight:limit((Number.isFinite(nearestLift)?nearestLift:firstLift)*.71,54,phone?143:181)};
  for(const row of tree.rows) {
    row.baseX+=origin.x;row.baseY+=origin.y;
    const off=positions?.read(row.node.id)||{dx:0,dy:0};
    row.x=Math.max(row.leafWidth/2+8,row.baseX+off.dx);
    row.y=Math.max(row.leafHeight+14,row.baseY+off.dy);
    geo.width=Math.max(geo.width,Math.ceil(row.x+row.leafWidth/2+40));
    geo.height=Math.max(geo.height,Math.ceil(row.y+40));
  }
  const topics=[];
  for(const root of roots) {
    const tag=root.node.tags?.[0];
    const last=topics.at(-1);
    if(last && tag && tag===last.tag) last.items.push(root);
    else topics.push({tag,items:[root]});
  }
  // A shared subject also shares a structural bough. Many small subjects
  // can fork off the same lower limb in a very broad crown.
  const chunk=Math.max(1,Math.ceil(roots.length/7));
  for(const topic of topics) {
    const last=geo.groups.at(-1);
    if(last && topic.items.length===1 && last.length<chunk) last.push(topic.items[0]);
    else geo.groups.push(topic.items.slice());
  }
  return geo;
}

const routeColors=['#488475','#62835c','#677f9c','#8a7762','#737e61'];
const routeColor=row=>routeColors[Math.floor(hash(row.node.tags?.[0] || row.node.id)*routeColors.length)];

function linkPoints(ctx,from,to,stroke,width) {
  const dx=to.x-from.x,dy=to.y-from.y;
  ctx.beginPath();
  ctx.moveTo(from.x,from.y);
  ctx.bezierCurveTo(from.x+dx*.38,from.y+dy*.1,to.x-dx*.23,to.y-dy*.51,to.x,to.y);
  ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();
}

export function paintLivingTree(ctx,tree,geo,selected,view) {
  const {left,top,width,height}=view;
  const background=ctx.createLinearGradient(0,0,width,height);
  background.addColorStop(0,'#fbfbf5');
  background.addColorStop(1,'#f0f4ec');
  ctx.save();
  ctx.fillStyle=background;ctx.fillRect(0,0,width,height);
  ctx.translate(-left,-top);ctx.lineCap='round';ctx.lineJoin='round';
  const path=new Set();
  for(let row=selected;row && !path.has(row);row=row.parent)path.add(row);

  // Only questions receive a dot. Independent topics share an unmarked starting point.
  const origin={x:geo.origin.x,y:geo.origin.y-6};
  for(const group of geo.groups){
    const flow=group.some(row=>path.has(row));
    let joint=origin;
    if(group.length>1){
      const mean=group.reduce((sum,row)=>({x:sum.x+row.x/group.length,y:sum.y+row.y/group.length}),{x:0,y:0});
      joint={x:mix(origin.x,mean.x,.44),y:mix(origin.y,mean.y,.48)};
      linkPoints(ctx,origin,joint,flow?'#93b4a9':'#b8c9bf',flow?1.8:1.35);
    }
    for(const row of group)linkPoints(ctx,joint,row,path.has(row)?'#82a99d':'#b7c9bd',path.has(row)?1.8:1.35);
  }
  for(const row of tree.rows){
    if(row.parent)linkPoints(ctx,row.parent,row,path.has(row)?'#77a596':'#b7c9bd',path.has(row)?1.8:1.35);
  }
  for(const row of tree.rows){
    if(row.x<left-20 || row.x>left+width+20 || row.y<top-20 || row.y>top+height+20)continue;
    const radius=4+limit((row.leafSize || 1)-.87,0,.6)*13;
    if(row===selected) {
      ctx.beginPath();ctx.arc(row.x,row.y,radius+4.5,0,TAU);
      ctx.fillStyle='#f6f8ef';ctx.fill();ctx.strokeStyle='#427e70';ctx.lineWidth=1.2;ctx.stroke();
    }
    ctx.beginPath();ctx.arc(row.x,row.y,radius,0,TAU);
    ctx.fillStyle=row===selected?'#235e51':routeColor(row);ctx.fill();
    ctx.strokeStyle='#fbfbf5';ctx.lineWidth=1.4;ctx.stroke();
  }
  ctx.restore();
}
