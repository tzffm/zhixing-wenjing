// Estimate a screen-space density for each topic. A single isolated question
// cannot cross the lowest threshold. A group of neighbouring questions can.
function stamp(field, strongest, grid, point, neighbour) {
  const dx=neighbour.x-point.x,dy=neighbour.y-point.y;
  const distance=Math.hypot(dx,dy);
  const coincident=distance<.5;
  const ux=coincident?1:dx/distance,uy=coincident?0:dy/distance;
  const along=Math.min(grid.reach,Math.max(grid.reach*.64,distance*1.4));
  const across=coincident?along:along*.65;
  const x0=Math.max(0,Math.floor((point.x-along)/grid.step));
  const x1=Math.min(grid.cols-1,Math.ceil((point.x+along)/grid.step));
  const y0=Math.max(0,Math.floor((point.y-along)/grid.step));
  const y1=Math.min(grid.rows-1,Math.ceil((point.y+along)/grid.step));
  for(let iy=y0;iy<=y1;iy++)for(let ix=x0;ix<=x1;ix++){
    const x=ix*grid.step-point.x,y=iy*grid.step-point.y;
    const u=(x*ux+y*uy)/along,v=(y*ux-x*uy)/across;
    const r=1-u*u-v*v;
    if(r<=0)continue;
    const weight=r*r,at=iy*grid.cols+ix;
    field[at]+=weight;
    strongest[at]=Math.max(strongest[at],weight);
  }
}

// Marching squares with an interpolated crossing for each shared cell edge.
// Trace connected crossings so a coloured wash and its line stay registered.
function contour(ctx,grid,field,level,color,rank){
  const positions=new Map(),links=new Map();
  function cross(key,x,y,a,b,side){
    if(!positions.has(key)){
      const t=(level-a)/(b-a);
      positions.set(key,[(x+(side==='x'?t:0))*grid.step,(y+(side==='y'?t:0))*grid.step]);
    }
    return key;
  }
  function join(a,b) {
    if(!links.has(a))links.set(a,[]);
    if(!links.has(b))links.set(b,[]);
    links.get(a).push(b);links.get(b).push(a);
  }
  const {cols,rows}=grid;
  for(let y=0;y<rows-1;y++)for(let x=0;x<cols-1;x++){
    const i=y*cols+x;
    const a=field[i],b=field[i+1],c=field[i+cols+1],d=field[i+cols];
    const aa=a>=level,bb=b>=level,cc=c>=level,dd=d>=level;
    if(aa===bb && aa===cc && aa===dd)continue;
    const edges=[];
    if(aa!==bb)edges.push(cross(i*2,x,y,a,b,'x'));
    if(bb!==cc)edges.push(cross((i+1)*2+1,x+1,y,b,c,'y'));
    if(cc!==dd)edges.push(cross((i+cols)*2,x,y+1,d,c,'x'));
    if(dd!==aa)edges.push(cross(i*2+1,x,y,a,d,'y'));
    if(edges.length===4 && aa===((a+b+c+d)*.25>=level)){
      join(edges[0],edges[1]);join(edges[2],edges[3]);
    }else if(edges.length===4){
      join(edges[0],edges[3]);join(edges[1],edges[2]);
    }else if(edges.length===2)join(edges[0],edges[1]);
  }
  ctx.strokeStyle=ctx.fillStyle=color;
  ctx.lineWidth=rank===0?.9:.75;
  const visited=new Set();
  function trace(start){
    if(visited.has(start))return;
    const chain=[];let current=start,previous=null;
    while(current!=null && !visited.has(current)){
      chain.push(positions.get(current));visited.add(current);
      const next=links.get(current).find(edge=>edge!==previous);
      previous=current;current=next;
    }
    if(chain.length<4)return;
    const closed=current===start;
    if(closed)chain.push(chain[0]);
    ctx.beginPath();
    ctx.moveTo((chain[0][0]+chain[1][0])/2,(chain[0][1]+chain[1][1])/2);
    for(let i=1;i<chain.length-1;i++){
      const [x,y]=chain[i],next=chain[i+1];
      ctx.quadraticCurveTo(x,y,(x+next[0])/2,(y+next[1])/2);
    }
    if(closed){
      const last=chain.at(-1);
      ctx.quadraticCurveTo(...last,(last[0]+chain[1][0])/2,(last[1]+chain[1][1])/2);
      ctx.closePath();ctx.globalAlpha=.026;ctx.fill();
    }else ctx.lineTo(...chain.at(-1));
    ctx.globalAlpha=.28+Math.min(.14,rank*.032);ctx.stroke();
  }
  for(const [key,neighbours] of links)if(neighbours.length===1)trace(key);
  for(const key of links.keys())trace(key);
}

function clusterField(points,grid){
  const field=new Float32Array(grid.cols*grid.rows),strongest=new Float32Array(field.length);
  // The search radius also bounds the kernel, so disjoint regions can be
  // processed independently even for a long history.
  const cells=new Map();
  function cell(x,y){return Math.floor(x/grid.reach)+','+Math.floor(y/grid.reach);}
  for(const p of points){
    const key=cell(p.x,p.y);
    if(!cells.has(key))cells.set(key,[]);
    cells.get(key).push(p);
  }
  for(const p of points){
    let nearest=null,distance=grid.reach*grid.reach*2.3;
    for(let y=-1;y<=1;y++)for(let x=-1;x<=1;x++){
      const nearby=cells.get(cell(p.x+x*grid.reach,p.y+y*grid.reach));
      if(!nearby)continue;
      for(const q of nearby){
        if(q===p)continue;
        const d=(p.x-q.x)**2+(p.y-q.y)**2;
        if(d<distance){distance=d;nearest=q;}
      }
    }
    if(nearest)stamp(field,strongest,grid,p,nearest);
  }
  for(let i=0;i<field.length;i++){
    const neighbours=field[i]-strongest[i];
    field[i]*=.34+.66*Math.min(1,neighbours*2.25);
  }
  return field;
}

export function drawTopicDensity(ctx,groups,projections,model,view,matches) {
  if(!ctx)return;
  const {width,height,dpr}=view,canvas=ctx.canvas;
  const w=Math.round(width*dpr),h=Math.round(height*dpr);
  if(canvas.width!==w || canvas.height!==h){canvas.width=w;canvas.height=h;}
  ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.clearRect(0,0,width,height);
  const step=Math.max(5,Math.min(10,Math.round(Math.max(width,height)/105)));
  const reach=Math.min(135,Math.max(45,width*.19))*Math.min(1.35,Math.max(.78,Math.sqrt(view.zoom)*.92));
  const grid={step,reach,cols:Math.ceil(width/step)+1,rows:Math.ceil(height/step)+1};
  const topics=groups.map(group=>{
    const points=group.ids.filter(id=>!matches || matches.has(id)).map(id=>projections.get(id))
      .filter(p=>p && p.depth>.05 && p.x>-reach && p.x<width+reach && p.y>-reach && p.y<height+reach);
    return {name:group.name,points};
  }).filter(group=>group.points.length>1).sort((a,b)=>b.points.length-a.points.length);
  for(const {name,points} of topics){
    const field=clusterField(points,grid);
    const color=model.topicColors?.get(name) || '#3b665c';
    // The thresholds are shared across topics. Isolated points and sparse
    // stretches therefore retain the paper instead of getting a generic halo.
    for(const [rank,level] of [.46,.72,1.00,1.38,1.85,2.50,3.50].entries()){
      if(!field.some(value=>value>=level))break;
      contour(ctx,grid,field,level,color,rank);
    }
  }
  ctx.globalAlpha=1;
}
