import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let sharp;
async function imageRuntime() {
  if (!sharp) {
    for (const name of [process.env.SHARP_MODULE, 'sharp', 'C:/Users/lenovo/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/sharp'].filter(Boolean)) {
      try { sharp = require(name); break; } catch {}
    }
    if (!sharp) throw Object.assign(new Error('图片处理依赖未安装，请安装 sharp'), { imageUnavailable: true });
  }
  return sharp;
}
export async function sanitizeImage(bytes) {
  const sharp = await imageRuntime();
  const input = sharp(bytes, { limitInputPixels: 16_000_000, failOn: 'warning', animated: false });
  const meta = await input.metadata();
  if (!['png', 'jpeg', 'webp'].includes(meta.format) || !meta.width || !meta.height || meta.width * meta.height > 16_000_000 || (meta.pages ?? 1) > 1) throw new Error('格式或尺寸无效');
  // Decode the entire image, re-encode, strip EXIF/ICC/text metadata and enforce dimensions.
  const { data, info } = await input.rotate().toFormat(meta.format, meta.format === 'jpeg' ? { quality: 90 } : {}).toBuffer({ resolveWithObject: true });
  return { bytes: data, mime: `image/${meta.format}`, width: info.width, height: info.height, size: data.length };
}

// Encoded derivatives are private server memory. Every caller authorizes again
// before and after generation. Immutable media IDs make this cache content-safe.
const variants = new Map(), pendingVariants = new Map();
let variantBytes = 0, runningVariants = 0; const variantQueue = [];
export async function imageVariant(media, requested, cache = true) {
  if (!requested || !String(media.mime).startsWith('image/')) return media;
  const edge = Number(requested);
  if (![128,256,512,1600].includes(edge)) throw new RangeError('Invalid image size');
  if (Math.max(media.width,media.height) <= edge) return media;
  const key = media.id + ':' + edge;
  const cached = cache && variants.get(key); if(cached){variants.delete(key);variants.set(key,cached);return cached;}
  if(cache && pendingVariants.has(key))return pendingVariants.get(key);
  const task = (async()=>{
    if(runningVariants>=4)await new Promise(resolve=>variantQueue.push(resolve));else runningVariants++;
    try{
      const sharp=await imageRuntime();const {data,info}=await sharp(Buffer.from(media.bytes)).resize({width:edge,height:edge,fit:'inside',withoutEnlargement:true}).webp({quality:82}).toBuffer({resolveWithObject:true});
      const result={...media,bytes:data,mime:'image/webp',width:info.width,height:info.height,size:data.length};
      if (cache) { variants.set(key,result);variantBytes+=data.length; }
      while(variantBytes>24*1024*1024||variants.size>64){const oldest=variants.keys().next().value;variantBytes-=variants.get(oldest).size;variants.delete(oldest);}
      return result;
    }finally{const next=variantQueue.shift();if(next)next();else runningVariants--;}
  })();if (cache) pendingVariants.set(key,task);
  try{return await task;}finally{if(pendingVariants.get(key)===task)pendingVariants.delete(key);}
}
