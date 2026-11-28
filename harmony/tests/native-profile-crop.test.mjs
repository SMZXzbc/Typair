import test from 'node:test';
import assert from 'node:assert/strict';
import { nativeClient } from './native-runtime.mjs';
import { CropGeometry as WebGeometry } from '../../web/image-crop.js';
import { COVER_ASPECT, COVER_COLORS } from '../../web/profile-backgrounds.js';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import sharp from 'sharp';

test('native crop maps the dragged upper-left and lower-right quadrants to exact source pixels',()=>{
 const runtime=nativeClient(),{CropGeometry}=runtime.loadSource('model/CropGeometry');
 try{
  const crop=new CropGeometry(1000,1000,300,300);crop.zoomAt(2);crop.pan(1000,1000);let r=crop.rect();assert.deepEqual([r.x,r.y,r.width,r.height],[0,0,500,500]);assert.equal(crop.normalizedX(),0);assert.equal(crop.normalizedY(),0);
  crop.pan(-2000,-2000);r=crop.rect();assert.deepEqual([r.x,r.y,r.width,r.height],[500,500,500,500]);assert.equal(crop.normalizedX(),1);assert.equal(crop.normalizedY(),1);
 }finally{runtime.social.dispose();runtime.chat.dispose();}
});

test('native solid backgrounds pack the selected RGB color and release PixelMaps on success and failure',async()=>{
 const runtime=nativeClient(),backgrounds=runtime.loadSource('model/ProfileBackgrounds');
 const require=createRequire(import.meta.url),ts=require('D:/DevEco Studio/tools/hvigor/hvigor-ohos-plugin/node_modules/typescript');
 let created=0,released=0,failPacking=false;
 const kit={image:{PixelMapFormat:{RGBA_8888:3,BGRA_8888:4},createPixelMap:async(buffer,options)=>{
   created++;assert.equal(options.size.width,160);assert.equal(options.size.height,120);
   const bytes=Buffer.from(buffer).subarray().map(value=>value);
   // ImageKit reads the source as BGRA by default, independently of output format.
   if((options.srcPixelFormat??4)===4)for(let i=0;i<bytes.length;i+=4){const red=bytes[i];bytes[i]=bytes[i+2];bytes[i+2]=red;}
   assert.equal(options.pixelFormat,3);
   return {bytes,release(){released++;}};
 },createImagePacker:()=>({release(){},async packing(pixel){if(failPacking)throw new Error('packing failed');const bytes=await sharp(pixel.bytes,{raw:{width:160,height:120,channels:4}}).jpeg({quality:88}).toBuffer();return bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);}})}};
 const source=readFileSync(new URL('../entry/src/main/ets/network/MediaTools.ets',import.meta.url),'utf8');
 const output=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,module={exports:{}};
 new Function('require','module','exports',output)(name=>name==='@kit.ImageKit'?kit:name.endsWith('/ProfileBackgrounds')?backgrounds:{},module,module.exports);
 try{
   assert.equal(backgrounds.COVER_ASPECT,COVER_ASPECT);assert.equal(JSON.stringify(backgrounds.COVER_COLORS),JSON.stringify(COVER_COLORS));
   for(const color of COVER_COLORS){const bytes=await module.exports.solidCover(color.value),{data,info}=await sharp(Buffer.from(bytes)).removeAlpha().raw().toBuffer({resolveWithObject:true});assert.equal(info.width,160);assert.equal(info.height,120);const expected=[1,3,5].map(i=>parseInt(color.value.slice(i,i+2),16));for(const offset of [0,9000,data.length-3])for(let i=0;i<3;i++)assert.ok(Math.abs(data[offset+i]-expected[i])<=3);}
   assert.equal(created,released);await assert.rejects(module.exports.solidCover('#FFFFFF'));assert.equal(created,8);
   failPacking=true;await assert.rejects(module.exports.solidCover(COVER_COLORS[0].value),/packing failed/);assert.equal(created,released);
 }finally{runtime.social.dispose();runtime.chat.dispose();}
});

test('native cover views use the same 4:3 height as the crop at phone and tablet widths',()=>{
 const runtime=nativeClient(),{coverHeight,coverHeroMinHeight}=runtime.loadSource('model/ProfileBackgrounds');
 try{for(const width of [248,280,288,320,360,390,430,768]){assert.ok(Math.abs(coverHeight(width)-width/COVER_ASPECT)<1e-9);assert.ok(coverHeroMinHeight(width)>=400&&coverHeroMinHeight(width)>=coverHeight(width));}}
 finally{runtime.social.dispose();runtime.chat.dispose();}
});
test('portrait and landscape covers retain 4:3 aspect and never expose outside-source pixels after pinch resize and edge drag',()=>{
 const runtime=nativeClient(),{CropGeometry}=runtime.loadSource('model/CropGeometry');
 try{for(const [w,h] of [[640,2400],[3200,600],[1200,800]]){
  const g=new CropGeometry(w,h,320,240);g.zoomAt(4,60,-20);g.pan(400,-700);g.resize(180,135);const r=g.rect();assert.ok(r.x>=0&&r.y>=0&&r.x+r.width<=w+.001&&r.y+r.height<=h+.001);assert.ok(Math.abs(r.width/r.height-4/3)<1e-9);
  assert.ok(g.normalizedX()>=0&&g.normalizedX()<=1&&g.normalizedY()>=0&&g.normalizedY()<=1);
 }}finally{runtime.social.dispose();runtime.chat.dispose();}
});
test('web and native gestures select the same original pixels across crop frame sizes',()=>{
 const runtime=nativeClient(),{CropGeometry}=runtime.loadSource('model/CropGeometry');
 try{for(const [w,h,fw,fh] of [[1000,1000,300,300],[1600,900,320,240],[700,2000,260,195]]){
  const a=new CropGeometry(w,h,fw,fh),b=new WebGeometry(w,h,fw,fh);
  for(const crop of [a,b]){crop.zoomAt(2.7,50,-25);crop.pan(-47,38);crop.resize(fw*.8,fh*.8);crop.zoomAt(1.3,-10,35);crop.pan(30,-14);}
  const ra=a.rect(),rb=b.rect();for(const key of ['x','y','width','height'])assert.ok(Math.abs(ra[key]-rb[key])<1e-7);
 }}finally{runtime.social.dispose();runtime.chat.dispose();}
});
