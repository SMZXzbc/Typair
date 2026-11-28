import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHuaweiPush } from '../server/huawei-push.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), value = flag => args[args.indexOf(flag) + 1];
if (!args.includes('--account') || !value('--account')) throw new Error('用法：node scripts/configure-push.mjs --account <华为服务账号 JSON 本地路径> [--test]');
const source = resolve(value('--account'));
const account = JSON.parse(await readFile(source, 'utf8'));
const projectId = String(account.project_id ?? '');
const env = { HUAWEI_PUSH_PROJECT_ID: projectId, HUAWEI_PUSH_SERVICE_ACCOUNT_FILE: source };
createHuaweiPush(env); // Validate private-key format without printing secrets or making a network request.
const target = resolve(root, 'deploy/secrets/huawei-push.json');
await mkdir(dirname(target), { recursive: true });
if (source !== target) await copyFile(source, target);
async function updateEnv(path, entries) {
  let content = await readFile(path, 'utf8').catch(error => { if (error.code === 'ENOENT') return ''; throw error; });
  for (const [name, value] of Object.entries(entries)) {
    const pattern = new RegExp('^' + name + '=.*$', 'm'), line = name + '=' + value;
    content = pattern.test(content) ? content.replace(pattern, line) : content.trimEnd() + '\n' + line + '\n';
  }
  await writeFile(path, content.trimStart(), { mode: 0o600 });
}
await updateEnv(resolve(root, '.env'), { HUAWEI_PUSH_PROJECT_ID: projectId, HUAWEI_PUSH_SERVICE_ACCOUNT_FILE: '"' + target.replaceAll('\\', '/') + '"', HUAWEI_PUSH_TEST_MESSAGE: String(args.includes('--test')) });
// Docker uses a read-only secret mount rather than the local Windows path.
await updateEnv(resolve(root, 'deploy/.env'), { HUAWEI_PUSH_PROJECT_ID: projectId, HUAWEI_PUSH_TEST_MESSAGE: 'false' });
console.log('华为推送凭据本地校验通过；已保存到忽略目录 deploy/secrets。');
console.log('本地启动：npm start；Docker 正式环境请使用 compose.yaml + compose.push.yaml。');
console.log('凭据与密钥内容未输出。真实送达仍需匹配的推送签名 Profile 和手机验证。');
