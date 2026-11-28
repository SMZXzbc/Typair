import { spawnSync } from 'node:child_process';
import { constants } from 'node:fs';
import { copyFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const origin = process.argv[2] ?? 'https://api.typair.cn';
const configureService = fileURLToPath(new URL('./configure-service.mjs', import.meta.url));
const result = spawnSync(process.execPath, [configureService, '--origin', origin], { encoding: 'utf8' });
if (result.error) throw result.error;
if (result.status !== 0) {
  process.stderr.write(result.stderr);
  process.exit(result.status ?? 1);
}

const template = new URL('../harmony/build-profile.example.json5', import.meta.url);
const profile = new URL('../harmony/build-profile.json5', import.meta.url);
try {
  await copyFile(template, profile, constants.COPYFILE_EXCL);
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
}

console.log(`Typair 服务地址：${new URL(origin).origin}`);
console.log('请用 DevEco Studio 打开 harmony 文件夹，连接手机并配置自动签名，然后点击 Run。');
