// Offsets are relative to each node's automatic position, so resizing the map
// or adding a sibling retains the user's adjustment to the underlying layout.
const positionPrefix='zhixing.map.position.v1:';
const memories=new Map();
export function mapPositions(storage,profileKey) {
  if(!memories.has(profileKey))memories.set(profileKey,new Map());
  const memory=memories.get(profileKey);
  function valid(point) {
    return point && Number.isFinite(point.dx) && Number.isFinite(point.dy)
      && Math.abs(point.dx)<1000000 && Math.abs(point.dy)<1000000;
  }
  return {
    read(id) {
      if (memory.has(id)) return memory.get(id);
      try {
        const point=JSON.parse(storage?.getItem(positionPrefix+id) ?? 'null');
        if (valid(point)) return point;
      } catch { /* Private browsing or a damaged position. */ }
      return {dx:0,dy:0};
    },
    write(id,dx,dy) {
      const point={dx:Math.round(dx),dy:Math.round(dy)};
      if (!valid(point)) return;
      memory.set(id,point);
      if (storage) {
        try { storage.setItem(positionPrefix+id,JSON.stringify(point));memory.delete(id); }
        catch { /* Keep this session's map usable when storage is unavailable. */ }
      }
    }
  };
}

export function dragMap(viewport, {nodeAt, select, move, save, reveal}) {
  const events=new AbortController();
  const listen=(event,handler,capture=false)=>viewport.addEventListener(event,handler,{signal:events.signal,capture});
  let gesture=null, suppressClick=false;
  listen('pointerdown',event=>{
    if (!event.isPrimary || event.button!==0) return;
    // Leave the native scrollbar available when a browser reserves a gutter for it.
    const rect=viewport.getBoundingClientRect();
    if (event.clientX-rect.left>=viewport.clientWidth || event.clientY-rect.top>=viewport.clientHeight) return;
    const row=nodeAt(event.target.closest('.wt-node')?.dataset.nodeId);
    gesture={id:event.pointerId,row,x:event.clientX,y:event.clientY,
      left:viewport.scrollLeft,top:viewport.scrollTop,nodeX:row?.x,nodeY:row?.y,moved:false};
    suppressClick=false;
  });
  listen('pointermove',event=>{
    const g=gesture;
    if (!g || g.id!==event.pointerId) return;
    const dx=event.clientX-g.x, dy=event.clientY-g.y;
    if (!g.moved) {
      if (Math.hypot(dx,dy)<5) return;
      g.moved=true;
      viewport.setPointerCapture(event.pointerId);
      viewport.classList.add('wt-dragging');
      if (g.row) select(g.row);
    }
    event.preventDefault();
    if (g.row) move(g.row,g.nodeX+dx+viewport.scrollLeft-g.left,g.nodeY+dy+viewport.scrollTop-g.top);
    else viewport.scrollTo(g.left-dx,g.top-dy);
  });
  function finish(cancelled) {
    const g=gesture;
    if (!g) return;
    gesture=null;
    suppressClick=g.moved;
    if (g.row && g.moved) {
      if (cancelled) move(g.row,g.nodeX,g.nodeY);
      else save(g.row);
    }
    if (viewport.hasPointerCapture(g.id)) viewport.releasePointerCapture(g.id);
    viewport.classList.remove('wt-dragging');
  }
  listen('pointerup',event=>{if(event.pointerId===gesture?.id) finish(false);});
  listen('pointercancel',event=>{if(event.pointerId===gesture?.id) finish(true);});
  listen('lostpointercapture',event=>{
    if (gesture?.moved && !viewport.hasPointerCapture(event.pointerId) && event.pointerId===gesture.id) finish(false);
  });
  listen('pointerleave',()=>{if (gesture && !gesture.moved) gesture=null;});
  listen('click',event=>{
    if (!suppressClick || event.detail===0) return;
    suppressClick=false;event.preventDefault();event.stopImmediatePropagation();
  },true);
  const arrows={ArrowLeft:[-12,0],ArrowRight:[12,0],ArrowUp:[0,-12],ArrowDown:[0,12]};
  listen('keydown',event=>{
    const row=nodeAt(event.target.closest('.wt-node')?.dataset.nodeId);
    const step=arrows[event.key];
    if (!row || !event.shiftKey || !step) return;
    event.preventDefault();select(row);move(row,row.x+step[0],row.y+step[1]);save(row);reveal();
  });
  return ()=>{finish(false);events.abort();};
}
