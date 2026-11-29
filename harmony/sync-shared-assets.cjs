const { mkdirSync, readFileSync, readdirSync, writeFileSync } = require('node:fs');
const { dirname, join, resolve } = require('node:path');

function syncSharedAssets(entryDir) {
  const webAssets = resolve(entryDir, '../../web/assets');
  const resources = join(entryDir, 'src/main/resources');

  function sync(source, target) {
    const bytes = readFileSync(join(webAssets, source));
    const destination = join(resources, target);
    const existing = readFileSyncIfPresent(destination);
    if (existing?.equals(bytes)) return;
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, bytes);
  }

  for (const [directory, extension] of [
    ['chat-icons', /\.svg$/],
    ['fonts', /\.(ttf|txt|json)$/],
    ['stickers', /\.(png|svg)$/],
    ['sticker-thumbs', /\.png$/]
  ]) {
    for (const file of readdirSync(join(webAssets, directory))) {
      if (extension.test(file)) sync(`${directory}/${file}`, `rawfile/${directory}/${file}`);
    }
  }

  sync('branding/FONT-LICENSE.txt', 'rawfile/fonts/FONT-LICENSE.txt');
  sync('branding/typair-serif-italic.ttf', 'rawfile/fonts/typair-serif-italic.ttf');
  sync('branding/typair-quote-one.svg', 'base/media/typair_quote_one.svg');
  sync('branding/typair-quote-two.svg', 'base/media/typair_quote_two.svg');
  sync('branding/typair-wordmark-mask.svg', 'base/media/typair_wordmark_mask.svg');
  sync('branding/typair-wordmark-mask.png', 'base/media/typair_wordmark_mask_raster.png');
}

function readFileSyncIfPresent(path) {
  try {
    return readFileSync(path);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  }
}

module.exports = { syncSharedAssets };
