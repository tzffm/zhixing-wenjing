import test from 'node:test';
import assert from 'node:assert/strict';
import {buildTreeMesh,projectTreePoint,treeDragDelta,treeTopicColor} from '../dist/tree-mesh.mjs';

const roots=[{node:{id:'a',query:'硕士毕业后怎么申博',tags:['博士申请']},leafSize:.92}];
const rows=[...roots,{node:{id:'b',query:'需要几封推荐信',tags:['博士申请']},leafSize:1.3,parent:roots[0]}];
const view={width:720,height:480,yaw:.46,pitch:.23,zoom:1,panX:0,panY:0};
test('the seed and actual questions determine a repeatable sculpture and a new profile has no data points',()=>{
  const first=buildTreeMesh({rows},'profile-alice'),same=buildTreeMesh({rows},'profile-alice'),other=buildTreeMesh({rows},'profile-bao');
  assert.deepEqual(first.anchors,same.anchors);assert.notDeepEqual(first.anchors,other.anchors);
  assert.deepEqual([...first.anchors.keys()],['a','b']);
  const young=buildTreeMesh({rows:[]},'profile-alice'),otherYoung=buildTreeMesh({rows:[]},'profile-bao');
  assert.deepEqual([...young.anchors.keys()],[]);
  assert.equal(young.vertices.length,0);
  assert.equal(otherYoung.vertices.length,0);
  assert.ok(young.height<first.height);
  assert.ok(first.vertices.every(Number.isFinite));
  assert.equal(first.vertices.length%33,0);
  assert.notEqual(first.anchors.get('a')[2],first.anchors.get('b')[2]);
});
test('drawing and dragging use the same perspective as sphere centres at different viewing angles',()=>{
  const model=buildTreeMesh({rows},'profile-alice'),point=model.anchors.get('b');
  for(const angle of [0,.7,1.7,3.14]) {
    const camera={...view,yaw:angle};
    const p=projectTreePoint(model,camera,point);
    const d=treeDragDelta(model,camera,'b',39,-27);
    const moved=buildTreeMesh({rows},'profile-alice',new Map([['b',d]]));
    assert.deepEqual(moved.center,model.center);
    const after=projectTreePoint(moved,camera,moved.anchors.get('b'));
    assert.ok(Math.abs(after.x-p.x-39)<1e-7 && Math.abs(after.y-p.y+27)<1e-7);
  }
  assert.notEqual(projectTreePoint(model,view,point).depth,projectTreePoint(model,{...view,yaw:view.yaw+1},point).depth);
});
test('the first search is one draggable dot for both renderers',()=>{
  const tree=buildTreeMesh({rows:roots},'alice');
  assert.equal(tree.stations.length,1);
  assert.equal(tree.routes.length,0);
  assert.equal(tree.junctions.length,0);
  for(let i=9;i<tree.vertices.length;i+=11)assert.equal(tree.vertices[i],2);
  const offset={x:.5,y:-.3,z:.1};
  const moved=buildTreeMesh({rows:roots},'alice',new Map([['a',offset]]));
  assert.deepEqual(moved.center,tree.center);
  assert.deepEqual(moved.anchors.get('a'),tree.anchors.get('a').map((x,i)=>x+[.5,-.3,.1][i]));
});
test('every visible branch ends at a real question or another branch',()=>{
  const independent={node:{id:'c',query:'跑步什么时候出门',tags:['跑步']}};
  const sibling={node:{id:'d',query:'博士什么时候报名',tags:['博士申请']}};
  const key=p=>p.map(x=>x.toFixed(7)).join(',');
  for(const group of [rows,[...roots,sibling],[...roots,independent],[...rows,sibling,independent]]){
    const tree=buildTreeMesh({rows:group},'alice'),degree=new Map();
    for(const edge of tree.routes)for(const p of [edge.from,edge.to]){
      const k=key(p);degree.set(k,(degree.get(k)||0)+1);
    }
    const stations=new Set([...tree.anchors.values()].map(key));
    for(const station of stations)assert.ok(degree.has(station));
    for(const [p,n] of degree)assert.ok(n>=2 || stations.has(p));
  }
});
test('every question owns one physical sphere and repeated searches enlarge its radius at the same anchor',()=>{
  const model=buildTreeMesh({rows},'profile-alice');
  const idsByOwner=new Map([...model.owners].map(([id,owner])=>[owner,id]));
  const visible=new Set(),v=model.vertices;
  for(let p=0;p<v.length;p+=11){
    if(v[p+9]!==2)continue;
    const id=idsByOwner.get(v[p+10]),center=model.anchors.get(id);
    const dist=Math.hypot(v[p]-center[0],v[p+1]-center[1],v[p+2]-center[2]);
    assert.ok(Math.abs(dist-model.nodeRadii.get(id))<1e-5);
    visible.add(id);
  }
  assert.deepEqual(visible,new Set(['a','b']));
  const warmer=buildTreeMesh({rows:[{...rows[0],leafSize:1.4},rows[1]]},'profile-alice');
  assert.deepEqual(warmer.anchors,model.anchors);
  assert.ok(warmer.nodeRadii.get('a')>model.nodeRadii.get('a'));
  const empty=buildTreeMesh({rows:[]},'profile-alice');
  for(let p=9;p<empty.vertices.length;p+=11)assert.notEqual(empty.vertices[p],2);
});
test('the shared junction has a rounded rear surface without adding a question',()=>{
  const independent={node:{id:'c',query:'如何安排跑步训练',tags:['跑步']}};
  const model=buildTreeMesh({rows:[...rows,independent]},'profile-alice');
  const {from,to,r0}=model.routes[0];
  const delta=to.map((v,i)=>v-from[i]),length=Math.hypot(...delta);
  const along=delta.map(v=>v/length),verts=model.vertices;
  let cap=false;
  for(let i=0;i<verts.length;i+=11){
    if(verts[i+9]!==1 || verts[i+10]!==0)continue;
    const offset=[0,1,2].map(axis=>verts[i+axis]-from[axis]);
    const behind=offset.reduce((sum,v,axis)=>sum+v*along[axis],0);
    if(behind < -.98*r0 && Math.abs(Math.hypot(...offset)-r0)<1e-5){cap=true;break;}
  }
  assert.ok(cap);assert.equal(model.stations.length,3);assert.equal(model.anchors.size,3);
});
test('the map index and each descendant use the stable pigment of their topic',()=>{
  const exampleSeed='zhixing-example-8',topic='博士申请';
  const model=buildTreeMesh({rows},exampleSeed),hex=treeTopicColor(exampleSeed,topic);
  assert.equal(model.topicColors.get(topic),hex);
  const rgb=[1,3,5].map(start=>parseInt(hex.slice(start,start+2),16)/255);
  assert.deepEqual(model.stations.map(p=>p.color),[rgb,rgb]);
  assert.deepEqual(model.stations.map(p=>p.center),[...model.anchors.values()]);
  const indexTopics=['阅读方法','职业转型','博士申请','跑步训练'];
  assert.equal(new Set(indexTopics.map(key=>treeTopicColor(exampleSeed,key))).size,indexTopics.length);
});
