import { readFile, writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), index = args.indexOf('--client-id');
const clientId = index >= 0 ? args[index + 1] : '';
if (!/^\d{5,64}$/.test(clientId)) throw new Error('用法：node scripts/configure-huawei-account.mjs --client-id <Typair 应用的 Client ID>');
// This is a public identifier, never a Client Secret or the push service account.
const path = resolve(root, '.env');
let content = await readFile(path, 'utf8').catch(error => { if (error.code === 'ENOENT') return ''; throw error; });
const line = 'HUAWEI_ACCOUNT_CLIENT_ID=' + clientId, pattern = /^HUAWEI_ACCOUNT_CLIENT_ID=.*$/m;
content = pattern.test(content) ? content.replace(pattern, line) : content.trimEnd() + '\n' + line + '\n';
await writeFile(path, content.trimStart(), { mode: 0o600 });
const modulePath = resolve(root, 'harmony/entry/src/main/module.json5');
const module = JSON.parse(await readFile(modulePath, 'utf8'));
module.module.metadata = (module.module.metadata || []).filter(item => item.name !== 'client_id');
module.module.metadata.push({ name: 'client_id', value: clientId });
await writeFile(modulePath, JSON.stringify(module, null, 2) + '\n');
console.log('已同步本地服务和原生模块的公开 Client ID；现有推送配置保留。请重新构建客户端并重启服务。');
