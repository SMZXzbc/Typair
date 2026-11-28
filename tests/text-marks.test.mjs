import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeMarks,readMarks,textSelection,rebaseMarks,toggleMark,markedHTML} from '../web/text-marks.js';
import {nativeClient} from '../harmony/tests/native-runtime.mjs';
const json=value=>JSON.parse(JSON.stringify(value));
test('native and web marks preserve word anchors through insert, replace, delete and emoji edits',()=>{
 const native=nativeClient().loadSource('model/TextMarks');
 const examples=[['我想见你','今天我想见你',[{start:1,end:3,kind:'circle'}]],[ '我很想见你','我非常想见你',[{start:1,end:4,kind:'highlight',color:'purple'}]],['我想见你','我你',[{start:1,end:3,kind:'underline'}]],['我👩🏽‍💻想你','我想你',[{start:1,end:8,kind:'strike'}]],['一起看月亮','一起看看月亮',[{start:2,end:5,kind:'circle'}]]];
 for(const [before,after,marks]of examples){assert.deepEqual(json(native.rebaseMarks(before,after,marks)),json(rebaseMarks(before,after,marks)));}
 assert.deepEqual(rebaseMarks('我想见你','今天我想见你',[{start:1,end:3,kind:'circle'}]),[{start:3,end:5,kind:'circle'}]);
 assert.deepEqual(rebaseMarks('我想见你','我你',[{start:1,end:3,kind:'circle'}]),[]);
 assert.deepEqual(rebaseMarks('想你','想念你',[{start:0,end:1,kind:'underline'}]),[{start:0,end:1,kind:'underline'}]);
});
test('overlapping tools toggle independently, clearing a subrange splits marks, emoji selections snap safely',()=>{
 const native=nativeClient().loadSource('model/TextMarks');let marks=[];const text='今天一起看月亮👨‍👩‍👧‍👦';
 for(const [start,end,kind,color]of [[2,7,'highlight','yellow'],[4,7,'circle'],[4,7,'underline'],[2,4,'strike'],[5,6,'clear'],[2,4,'strike']]){
  const next=toggleMark(text,marks,start,end,kind,color);assert.deepEqual(json(native.toggleMark(text,marks,start,end,kind,color)),json(next));marks=next;
 }
 const selected={start:8,end:9,direction:'backward',focused:true};assert.deepEqual(textSelection(text,selected),json(native.textSelection(text,selected)));assert.equal(textSelection(text,selected).start,7);
 for(const value of [[{start:7,end:8,kind:'circle'}],[{start:-1,end:2,kind:'strike'}],[{start:0,end:3,kind:'html'}],[{start:0,end:1,kind:'highlight',color:'url(evil)'}]])assert.throws(()=>readMarks(text,value));
 assert.deepEqual(readMarks(text,undefined),[]);assert.deepEqual(normalizeMarks(text,[{start:0,end:2,kind:'circle'},{start:1,end:4,kind:'circle'}]),[{start:0,end:4,kind:'circle'}]);
});
test('plain text survives rendering and search highlighting combines with authored marks without HTML execution',()=>{
 const escape=value=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
 const html=markedHTML('<img>想见你',[{start:5,end:8,kind:'highlight',color:'green'},{start:6,end:8,kind:'strike'}],escape,'见你');
 assert.ok(html.includes('&lt;img&gt;'));assert.ok(html.includes('text-mark-highlight'));assert.ok(html.includes('text-mark-strike'));assert.ok(html.includes('<mark>见你</mark>'));assert.ok(!html.includes('<img>'));
});
