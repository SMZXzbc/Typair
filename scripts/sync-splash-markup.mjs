import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// Project-local vectors are inlined so the first logo frame and its motion
// do not depend on an asynchronous SVG fetch or parsing step at runtime.
const root = new URL('../', import.meta.url);
const icon = await readFile(new URL('web/assets/branding/typair-icon.svg', root), 'utf8');
const paths = [...icon.matchAll(/<path\b[^>]*\bd="([^"]+)"[^>]*\/>/g)].map(match => match[1]);
if (paths.length !== 2) throw new Error('Typair icon must contain exactly two quote paths');
const markup = `      <section id="brand-splash" class="brand-splash" data-phase="revealing" aria-label="Typair 启动中">
        <div id="brand-content" class="brand-content">
          <svg class="splash-icon" viewBox="0 0 1024 1024" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
            <defs>
              <linearGradient id="splash-brand" x1=".25" y1=".25" x2=".75" y2=".75"><stop offset="0" stop-color="#7298f6"/><stop offset=".39" stop-color="#7699f4"/><stop offset=".61" stop-color="#8e78e8"/><stop offset="1" stop-color="#8d75e6"/></linearGradient>
              <clipPath id="splash-blue-clip"><path d="M0 0H1024V8L8 1024H0Z" fill="#fff"/></clipPath>
              <clipPath id="splash-purple-clip"><path d="M1024 0V1024H0V1016L1016 0Z" fill="#fff"/></clipPath>
            </defs>
            <g id="splash-blue-half"><g clip-path="url(#splash-blue-clip)"><rect width="1024" height="1024" rx="198" fill="url(#splash-brand)"/><g id="splash-quote-one"><path d="${paths[0]}" fill="#fff"/></g></g></g>
            <g id="splash-purple-half"><g clip-path="url(#splash-purple-clip)"><rect width="1024" height="1024" rx="198" fill="url(#splash-brand)"/><g id="splash-quote-two"><path d="${paths[1]}" fill="#fff"/></g></g></g>
          </svg>
          <img class="splash-wordmark" src="/assets/branding/typair-wordmark.svg" alt="Typair" width="498" height="176">
        </div>
      </section>`;
const indexPath = new URL('web/index.html', root);
const html = await readFile(indexPath, 'utf8');
const pattern = /      <section id="brand-splash"[\s\S]*?      <\/section>/;
if (!pattern.test(html)) throw new Error('Missing independent launch layer');
await writeFile(indexPath, html.replace(pattern, markup));
console.log(`Synced approved inline splash geometry in ${fileURLToPath(indexPath)}`);
