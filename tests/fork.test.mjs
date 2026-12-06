import test from 'node:test';
import assert from 'node:assert/strict';
import { readingFork } from '../dist/fork-view.mjs';
import { describeNode, newSearchNode } from '../dist/history.mjs';

test('adding the missing example to the same observation changes the recommended question', () => {
  const {branches,source} = readingFork();
  assert.match(source.evidenceUrl,/\/answer\/\d+$/);
  assert.match(branches[0].question,/隔天/);
  assert.match(branches[1].question,/概念、例子/);
});

test('accepted next question recalls the feedback used at the time', () => {
  const result = {hits:[],paths:[],experiment:{steps:[]}};
  const feedback = {kind:'personal',originId:'root',priorAction:'合上书复述',note:'记得术语，忘了例子'};
  const context = {result,query:'下次怎样核对？',turnKind:'next',feedback,
    refinement:{rootQuestion:'最初的问题',turns:[]}};
  const node = newSearchNode(context,'observation');
  const getOrigin = id => id === 'root' && {query:'这次行动所属的问题',actions:[{note:'后来另一次观察'}]};
  assert.deepEqual(describeNode(node,getOrigin).cause,{
    question:'这次行动所属的问题',action:feedback.priorAction,note:feedback.note});
  assert.equal(describeNode(node).cause.question,'最初的问题');
  assert.equal(describeNode(newSearchNode({...context,turnKind:'refine'})).cause,undefined);
  assert.equal(describeNode(newSearchNode({result,query:'旧记录'})).cause,undefined);
});
