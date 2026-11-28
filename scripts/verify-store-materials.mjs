import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {writeFile} from 'node:fs/promises';
import {browserRuntime} from './browser-runtime.mjs';
const root=resolve('artifacts/privacy-release/20261018'),runtime=browserRuntime();
const browser=await runtime.chromium.launch({headless:true,executablePath:runtime.executablePath,chromiumSandbox:true});
try{
 const page=await browser.newPage({viewport:{width:1100,height:900}});
 await page.goto(pathToFileURL(resolve(root,'materials/index.html')).href);
 assert.equal(await page.locator('h1').textContent(),'隐私与商店材料');
 assert.equal(await page.locator('.gallery img').count(),5);
 assert.equal(await page.evaluate(()=>[...document.images].every(image=>image.complete&&image.naturalWidth>0)),true);
 await page.screenshot({path:resolve(root,'materials-preview.png'),fullPage:true});
 await page.getByRole('link',{name:'Typair 隐私政策',exact:true}).click();
 await page.getByRole('link',{name:'用户协议',exact:true}).click();
 assert.equal(await page.locator('h1').textContent(),'Typair 用户协议');
 await page.goto(pathToFileURL(resolve(root,'materials/index.html')).href);
 await page.setViewportSize({width:390,height:844});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
 await writeFile(resolve(root,'materials-check.json'),JSON.stringify({passed:true,imagesLoaded:true,offlineNavigation:true,narrowViewportOverflow:false},null,2)+'\n');
 console.log('Material images, local policy navigation and narrow layout passed');
}finally{await browser.close();}
