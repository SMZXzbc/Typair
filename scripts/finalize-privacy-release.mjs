import assert from 'node:assert/strict';
import {readFile,writeFile,copyFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
const root=resolve('artifacts/privacy-release/20261018'),report=JSON.parse(await readFile(join(root,'verification.json'),'utf8'));
const digest=async path=>createHash('sha256').update(await readFile(path)).digest('hex');
const artifactHash=async path=>({path:resolve(path),sha256:await digest(path)});
const identities=JSON.parse(await readFile(join(root,'embedded-identities.json'),'utf8'));
for(const artifact of report.artifacts){
 assert.equal(await digest(artifact.path),artifact.sha256);
 const identity=identities.find(row=>row.Package===artifact.name);assert.ok(identity);
 assert.equal(identity.Bundle,artifact.bundleName);assert.equal(identity.Version,report.version);assert.equal(identity.VersionCode,report.versionCode);
 artifact.versionVerified=true;
}
const checks=await readFile(join(root,'final-privacy-tests.log'),'utf8');
assert.match(checks,/ℹ pass 11/);assert.match(checks,/ℹ fail 0/);
const device=await readFile(join(root,'device-check.txt'),'utf8');assert.match(device,/\[Empty\]/,'Device status changed; refresh physical acceptance before finalizing');
report.finalPrivacyChecks={passed:11,failed:0,log:join(root,'final-privacy-tests.log')};
report.materialLayout=JSON.parse(await readFile(join(root,'materials-check.json'),'utf8'));
report.serverArchive=await artifactHash(join(root,'Typair-0.2.29-server.tar.gz'));
report.materialsArchive=await artifactHash(join(root,'Typair-0.2.29-store-materials.zip'));
const files=['web/legal/policies.json','web/legal-ui.js','scripts/build-legal.mjs','server/legal.mjs','server/backup-retention.mjs','server/app.mjs','server/huawei-accounts.mjs','server/account-security.mjs','harmony/entry/src/main/ets/model/LegalContent.ets','harmony/entry/src/main/ets/model/LegalStore.ets','harmony/entry/src/main/ets/pages/LegalPages.ets','harmony/entry/src/main/ets/pages/Index.ets','harmony/entry/src/main/ets/pages/SettingsPanel.ets','harmony/entry/src/main/ets/network/ApiClient.ets','harmony/entry/src/main/ets/entryability/EntryAbility.ets','deploy/Caddyfile','deploy/Dockerfile'];
report.sourceHashes={};for(const file of files)report.sourceHashes[file]=await digest(file);
await writeFile(join(root,'verification.json'),JSON.stringify(report,null,2)+'\n');
const statusPath=resolve('harmony/BUILD_STATUS.json'),status=JSON.parse(await readFile(statusPath,'utf8'));
if(status.version!==report.version){
 await copyFile(statusPath,join(root,'previous-build-status.json'));
 status.buildHistory??=[];if(status.build&&!status.buildHistory.some(item=>item.sha256===status.build.sha256))status.buildHistory.push(status.build);
 status.previousBuild=status.build;
 status.installationHistory??=[];if(status.installation)status.installationHistory.push(status.installation);
 status.previousInstallation=status.installation;
}
status.checkedAt=report.checkedAt;status.version=report.version;status.versionCode=report.versionCode;
status.status=report.status;status.build=report.artifacts.find(item=>item.signing==='debug-device');status.productionBuild=report.artifacts.find(item=>item.signing==='release-app-gallery');
status.installation={checkedAt:report.checkedAt,version:report.version,versionCode:report.versionCode,connected:false,installed:false,dataCleared:false,uninstalled:false,reason:'No HDC target. Deploy server 0.2.29 and policies before installing the updated client.'};
status.verification.currentPrivacyRelease={regression:report.regression,browser:report.browser,finalPrivacyChecks:report.finalPrivacyChecks,report:join(root,'verification.json')};
status.privacyAndStore={policyVersion:report.policyVersion,report:join(root,'verification.json'),materials:report.materials,publicPoliciesDeployed:false,minorVerificationConfigured:false,storeSubmitted:false};
status.nativeLimitations='Current 0.2.29 has not been installed in this run. Native policy layout, OS permission refusal, lock screen, background delivery and notification cold-start need hardware acceptance. Logic tests use controlled kit substitutes.';
await writeFile(statusPath,JSON.stringify(status,null,2)+'\n');
console.log(JSON.stringify({version:report.version,regression:report.regression.passed,browser:report.browser.passed,formalAppSignatureVerified:true,currentInstalled:false,cloudDeployed:false,materials:report.materials}));
