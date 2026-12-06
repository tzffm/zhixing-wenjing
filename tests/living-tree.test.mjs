import assert from 'node:assert/strict';
import test from 'node:test';
import {layoutLivingTree} from '../dist/living-tree.mjs';

function treeFor(parents) {
  const rows=[],roots=[];
  parents.forEach((parentIndex,index)=>{
    const parent=rows[parentIndex],row={parent,children:[],depth:(parent?.depth || 0)+1,
      leaves:1,leafSize:.88+index%5*.12,node:{id:'q'+index,tags:['主题'+Math.floor(index/3)]}};
    rows.push(row);
    if(parent)parent.children.push(row);else roots.push(row);
  });
  for(const row of rows.slice().reverse())row.leaves=row.children.reduce((n,r)=>n+r.leaves,0)||1;
  return {roots,rows,maxDepth:Math.max(1,...rows.map(r=>r.depth))};
}

function assertSpaced(rows) {
  for(let i=0;i<rows.length;i++) {
    const a=rows[i];
    for(let j=0;j<i;j++) {
      const b=rows[j];
      assert.ok(Math.abs(a.x-b.x)>=(a.leafWidth+b.leafWidth)/2 || a.y-a.leafHeight>=b.y || b.y-b.leafHeight>=a.y,
        a.node.id+' intersects '+b.node.id);
    }
  }
}

test('rotating a canopy changes projected depth and keeps its labels separate',()=>{
  for(const size of [[856,480],[358,390]]) {
    const tree=treeFor([-1,0,0,-1]);
    const a=layoutLivingTree(tree,...size,null,0);
    const before=tree.rows.map(row=>[row.x,row.y,row.depthFactor]);
    assertSpaced(tree.rows);
    for(const row of tree.rows) {
      assert.ok(row.x-row.leafWidth/2>=a.homeX && row.x+row.leafWidth/2<=a.homeX+size[0]);
      assert.ok(row.y-row.leafHeight-7>=a.homeY && row.y<=a.homeY+size[1]);
    }
    for(const angle of [Math.PI/4,Math.PI/2,Math.PI,Math.PI*1.8]){
      layoutLivingTree(tree,...size,null,angle);
      assert.ok(tree.rows.some((row,i)=>Math.abs(row.depthFactor-before[i][2])>.04));
      assertSpaced(tree.rows);
    }
    layoutLivingTree(tree,...size,{read:id=>id==='q0'?{dx:21,dy:-14}:{dx:0,dy:0}});
    assert.equal(tree.rows[0].x,before[0][0]+21);
    assert.equal(tree.rows[0].y,before[0][1]-14);
  }
});

test('dense, long, and empty trees have bounded projections and non-overlapping labels',()=>{
  for(const parents of [[],[-1],Array(180).fill(-1),
    Array.from({length:160},(_,i)=>i?Math.floor((i-1)/3):-1),
    Array.from({length:130},(_,i)=>i-1)]) {
    const tree=treeFor(parents);
    const geo=layoutLivingTree(tree,390,420,null,1.46);
    assert.ok(Number.isFinite(geo.width) && Number.isFinite(geo.height));
    assertSpaced(tree.rows);
    assert.ok(tree.rows.every(r=>r.x>=r.leafWidth/2 && r.y>=r.leafHeight+7));
  }
});

test('all five leaves of a two-topic preview fit in the portrait opening view',()=>{
  const tree=treeFor([-1,0,0,-1,3]);
  const weights=[1.20,1.31,.91,1.02,.97];
  const ids=['read','notes','use','career','try'];
  tree.rows.forEach((r,i)=>{r.leafSize=weights[i];r.node.id=ids[i];});
  for(const angle of [0,.52,1.2,2.65]){
    const geo=layoutLivingTree(tree,358,390,null,angle);
    for(const r of tree.rows){
      assert.ok(r.x-r.leafWidth/2>=geo.homeX && r.x+r.leafWidth/2<=geo.homeX+358);
      assert.ok(r.y-r.leafHeight-7>=geo.homeY && r.y<=geo.homeY+390);
    }
    if(angle===0) {
      assert.ok(tree.rows.every(r=>!r.parent || r.y<r.parent.y));
      assert.ok(tree.rows[4].x>geo.origin.x && tree.rows[3].x>geo.origin.x);
    }
    assertSpaced(tree.rows);
  }
});
