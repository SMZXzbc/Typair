#!/usr/bin/env bash
# Run on the Linux host, after the owner authorizes the production change.
# Uses explicit Compose project identity, preserves all named volumes/images,
# and never prints environment values or credentials.
set -Eeuo pipefail
umask 077

usage() {
  cat <<'TEXT'
Usage: release-production.sh --project-dir /absolute/current-release \
  --release-dir /absolute/new-release --env-file /absolute/production.env \
  --compose-project existing-name --expected-version 0.2.30 [--plan | --apply] \
  [--current-compose /absolute/compose.yaml] \
  [--current-override /absolute/old-extra.yaml] [--new-override /absolute/new-extra.yaml]

The new release must be prepared by prepare-server-release.mjs and extracted
into a durable directory. --plan does not use Docker or touch production.
--apply requires root. It stops public traffic before taking the data snapshot.
Do not run concurrent writers or modify the supplied environment/config files.
TEXT
}
die(){ printf 'STOP: %s\n' "$*" >&2; exit 1; }
project_dir='' release_dir='' env_file='' project='' expected='' current_compose='' mode='plan'
old_extra=() new_extra=()
while (($#)); do
  case "$1" in
    --project-dir) (($#>=2))||die 'missing project-dir';project_dir=$2;shift 2;;
    --release-dir) (($#>=2))||die 'missing release-dir';release_dir=$2;shift 2;;
    --env-file) (($#>=2))||die 'missing env-file';env_file=$2;shift 2;;
    --compose-project) (($#>=2))||die 'missing compose-project';project=$2;shift 2;;
    --expected-version) (($#>=2))||die 'missing expected-version';expected=$2;shift 2;;
    --current-compose) (($#>=2))||die 'missing current-compose';current_compose=$2;shift 2;;
    --current-override) (($#>=2))||die 'missing current-override';old_extra+=("$2");shift 2;;
    --new-override) (($#>=2))||die 'missing new-override';new_extra+=("$2");shift 2;;
    --apply) mode='apply';shift;;
    --plan) mode='plan';shift;;
    --help|-h) usage;exit 0;;
    *) die "unknown option: $1";;
  esac
done
[[ $project_dir == /* && $release_dir == /* && $env_file == /* ]]||die 'explicit absolute project, release and environment paths are required'
[[ $project =~ ^[a-z0-9][a-z0-9_-]*$ ]]||die 'invalid Compose project name'
[[ $expected =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]||die 'expected-version is required'
[[ -d $project_dir && -d $release_dir && -f $env_file && ! -L $project_dir && ! -L $release_dir && ! -L $env_file ]]||die 'paths must exist and must not be symlinks'
project_dir=$(realpath -e -- "$project_dir");release_dir=$(realpath -e -- "$release_dir");env_file=$(realpath -e -- "$env_file")
[[ $project_dir != / && $release_dir != / && $project_dir != "$release_dir" ]]||die 'current and candidate must be distinct dedicated directories'
[[ $release_dir != "$project_dir/data" && $release_dir != "$project_dir/data/"* ]]||die 'release directory cannot be a data directory'
current_compose=${current_compose:-"$project_dir/deploy/compose.yaml"}
for file in "$current_compose" "$release_dir/deploy/compose.yaml" "$release_dir/deploy/Caddyfile" "$release_dir/deploy/Dockerfile" "$release_dir/release-manifest.json" "${old_extra[@]}" "${new_extra[@]}";do
  [[ $file == /* && -f $file && ! -L $file ]]||die 'all configuration files must be explicit existing regular absolute paths'
done
if [[ $mode == plan ]];then
  printf '%s\n' "PLAN project=$project version=$expected" \
    '1. Verify packaged file hashes; validate both Compose configurations; retain running image identities.' \
    '2. Build candidate image and validate SMS and Caddy configuration before downtime.' \
    '3. Stop Caddy and app; verify no other volume writer; create a protected offline data snapshot.' \
    '4. Start candidate against the same named volume; verify version, policy and unauthenticated API checks.' \
    '5. Start a read-only maintenance proxy and run external HTTPS/policy checks.' \
    '6. Open normal routing and run final public checks.' \
    'Before step 6: failure restores the snapshot and previous app/proxy images.' \
    'After step 6 begins: failure stops public routing; never discard newly accepted user writes automatically.' \
    'No production action was performed.'
  exit 0
fi
[[ $(id -u) == 0 ]]||die 'use sudo for --apply so backup files stay root-only'
command -v docker >/dev/null||die 'Docker is unavailable';docker compose version >/dev/null
old=(docker compose --project-name "$project" --project-directory "$(dirname -- "$current_compose")" --env-file "$env_file" -f "$current_compose")
for file in "${old_extra[@]}";do old+=(-f "$file");done
candidate=(docker compose --project-name "$project" --project-directory "$release_dir/deploy" --env-file "$env_file" -f "$release_dir/deploy/compose.yaml")
for file in "${new_extra[@]}";do candidate+=(-f "$file");done
"${old[@]}" config --quiet;"${candidate[@]}" config --quiet
app_id=$("${old[@]}" ps -q app);caddy_id=$("${old[@]}" ps -q caddy)
[[ -n $app_id && -n $caddy_id && $app_id != *$'\n'* && $caddy_id != *$'\n'* ]]||die 'one running app and one running Caddy are required'
volume=$(docker inspect --format '{{range .Mounts}}{{if and (eq .Destination "/app/data") (eq .Type "volume")}}{{.Name}}{{end}}{{end}}' "$app_id")
[[ $volume =~ ^[a-zA-Z0-9][a-zA-Z0-9_.-]*$ ]]||die 'app data must use one known named Docker volume'
old_image=$(docker inspect --format '{{.Image}}' "$app_id");old_caddy_image=$(docker inspect --format '{{.Image}}' "$caddy_id")
stamp=$(date -u +%Y%m%dT%H%M%SZ)-$$
new_image="typair-release:$expected-$stamp";rollback_image="typair-rollback:$stamp";rollback_caddy="typair-caddy-rollback:$stamp"
state_dir="$project_dir/deploy/releases/$stamp"
[[ ! -L $project_dir/deploy && ! -L $project_dir/deploy/releases ]]||die 'release state paths cannot be symlinks'
mkdir -p -- "$project_dir/deploy/releases";mkdir -m 700 -- "$state_dir"
printf '%s\n' "Release state: $state_dir"
# Verify each allowlisted source file before using its Dockerfile.
docker run --rm --mount "type=bind,source=$release_dir,target=/release,readonly" --entrypoint node node:24-bookworm-slim --input-type=module -e '
import fs from "node:fs";import path from "node:path";import crypto from "node:crypto";
const root="/release",manifest=JSON.parse(fs.readFileSync(root+"/release-manifest.json","utf8"));
if(manifest.version!==process.argv[1]||!Array.isArray(manifest.files)||!manifest.files.length)throw Error("Release manifest/version mismatch");
for(const item of manifest.files){const file=path.resolve(root,item.path);if(!file.startsWith(root+"/")||fs.lstatSync(file).isSymbolicLink()||fs.realpathSync(file)!==file)throw Error("Unsafe release path");if(crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex")!==item.sha256)throw Error("Release hash mismatch: "+item.path);}
console.log("Release source hashes verified");' "$expected"
docker build --tag "$new_image" --file "$release_dir/deploy/Dockerfile" "$release_dir"
expected_volume=$("${candidate[@]}" config --format json | docker run --rm -i --entrypoint node "$new_image" --input-type=module -e '
  import { createAliyunSms } from "./server/aliyun-sms.mjs";
  let input = "";
  for await (const chunk of process.stdin) input += chunk;
  const config = JSON.parse(input);
  const app = config.services.app;
  try {
    if (!createAliyunSms(app.environment) || (app.environment.IDENTITY_PHONE_PEPPER ?? "").length < 32) {
      throw new Error("Incomplete SMS configuration");
    }
  } catch {
    console.error("STOP: candidate SMS configuration is missing or invalid; production is still running.");
    process.exit(1);
  }
  const volume = app.volumes.find(entry => entry.target === "/app/data");
  if (volume?.type !== "volume") process.exit(1);
  process.stdout.write(config.volumes[volume.source].name);
')
[[ $expected_volume == "$volume" ]]||die 'candidate would use a different data volume; no production change performed'
docker tag "$old_image" "$rollback_image";docker tag "$old_caddy_image" "$rollback_caddy"
printf 'services:\n  app:\n    image: "%s"\n  caddy:\n    image: "%s"\n' "$rollback_image" "$rollback_caddy" > "$state_dir/rollback-image.yaml"
printf 'services:\n  app:\n    image: "%s"\n' "$new_image" > "$state_dir/release-image.yaml"
new=("${candidate[@]}" -f "$state_dir/release-image.yaml")
old+=( -f "$state_dir/rollback-image.yaml" )
"${new[@]}" run --rm --no-deps --entrypoint caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
cat > "$state_dir/maintenance.Caddyfile" <<'CADDY'
{
  email {$ACME_EMAIL}
  admin off
}
{$DOMAIN} {
  header {
    Strict-Transport-Security "max-age=31536000"
    X-Content-Type-Options nosniff
    Referrer-Policy no-referrer
    -Server
  }
  @read {
    method GET HEAD
    path /health /api/health /api/legal/status /legal/privacy.html /legal/terms.html /legal/minors.html /legal/third-parties.html /legal/support.html
  }
  handle @read {
    reverse_proxy app:4317
  }
  @api path /api/*
  handle @api {
    header Retry-After "60"
    respond "Service maintenance" 503
  }
  handle {
    respond 404
  }
}
CADDY
printf 'services:\n  caddy:\n    volumes:\n      - type: bind\n        source: "%s"\n        target: /etc/caddy/Caddyfile\n        read_only: true\n' "$state_dir/maintenance.Caddyfile" > "$state_dir/maintenance.yaml"
maintenance=("${new[@]}" -f "$state_dir/maintenance.yaml")
"${maintenance[@]}" config --quiet
"${maintenance[@]}" run --rm --no-deps --entrypoint caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
snapshot_ready=0;cutover_started=0
rollback(){
  result=$?;trap - ERR INT TERM;set +e
  ((result>0))||result=1
  "${maintenance[@]}" stop caddy app >/dev/null 2>&1
  if ((cutover_started));then
    printf '%s\n' 'POST_CUTOVER_FAILURE: public routing and app stopped. New writes may exist; do not restore the old snapshot without reconciliation.' >&2
    printf '%s\n' 'post-cutover-maintenance-required' > "$state_dir/status"
  elif ((snapshot_ready));then
    # Only this explicit, already-verified named volume is touched. Backups remain.
    docker run --rm --user 0 --mount "type=volume,source=$volume,target=/restore" --mount "type=bind,source=$state_dir,target=/snapshot,readonly" --entrypoint sh "$new_image" -c '
      test -s /snapshot/data.tar && tar -tf /snapshot/data.tar >/dev/null &&
      node -e '\''const fs=require("node:fs"),p=require("node:path");for(const name of fs.readdirSync("/restore")){if(name!=="backups")fs.rmSync(p.join("/restore",name),{recursive:true,force:false});}'\'' &&
      tar -C /restore -xpf /snapshot/data.tar'
    restore_result=$?
    if ((restore_result==0))&&"${old[@]}" up -d --no-build app caddy;then
      printf '%s\n' 'ROLLED_BACK: offline data snapshot and previous app/proxy images restored.' >&2;printf '%s\n' 'rolled-back' > "$state_dir/status"
    else
      printf '%s\n' 'ROLLBACK_FAILED: services remain stopped; inspect the protected state directory before recovery.' >&2;printf '%s\n' 'rollback-failed' > "$state_dir/status"
    fi
  else
    "${old[@]}" up -d --no-build app caddy
    printf '%s\n' 'PRE_MIGRATION_FAILURE: previous services restarted; no completed snapshot was restored.' >&2
    printf '%s\n' 'pre-migration-failed' > "$state_dir/status"
  fi
  printf 'Recovery data and image references: %s\n' "$state_dir" >&2
  exit "${result:-1}"
}
trap rollback ERR INT TERM
printf '%s\n' 'stopping-for-offline-snapshot' > "$state_dir/status"
"${old[@]}" stop caddy;"${old[@]}" stop app
if [[ -n $(docker ps -q --filter "volume=$volume") ]];then
  printf '%s\n' 'STOP: another running container writes the data volume' >&2
  false
fi
docker run --rm --user 0 --mount "type=volume,source=$volume,target=/source,readonly" --mount "type=bind,source=$state_dir,target=/snapshot" --entrypoint sh "$new_image" -c '
  umask 077;test -f /source/chat-ing.sqlite && tar -C /source --exclude=./backups -cpf /snapshot/data.tar . && tar -tf /snapshot/data.tar >/dev/null'
sha256sum "$state_dir/data.tar" > "$state_dir/data.tar.sha256";snapshot_ready=1
printf '%s\n' "OLD_IMAGE=$rollback_image" "OLD_CADDY_IMAGE=$rollback_caddy" "NEW_IMAGE=$new_image" "DATA_VOLUME=$volume" "VERSION=$expected" > "$state_dir/images.txt"
printf '%q ' "${old[@]}" up -d --no-build app caddy > "$state_dir/start-old-images.command";printf '\n' >> "$state_dir/start-old-images.command"
"${maintenance[@]}" up -d --no-build app
new_app=$("${maintenance[@]}" ps -q app)
for attempt in {1..30};do
  if docker exec "$new_app" node -e 'fetch("http://127.0.0.1:4317/health").then(async r=>{let j=await r.json();if(!r.ok||j.data?.version!==process.argv[1])process.exit(1)}).catch(()=>process.exit(1))' "$expected" >/dev/null 2>&1;then break;fi
  ((attempt<30));sleep 2
done
# These checks run while external mutations are still impossible.
docker exec -i "$new_app" node --input-type=module - "$expected" <<'JS'
import assert from 'node:assert/strict';
const origin='http://127.0.0.1:4317',headers={'x-forwarded-proto':'https'};
const get=async path=>fetch(origin+path,{headers,signal:AbortSignal.timeout(5000)});
const health=await get('/api/health');assert.equal(health.status,200);
const data=(await health.json()).data;assert.equal(data.version,process.argv[2]);assert.equal(data.capabilities.identityVerification,1);
const status=await get('/api/legal/status');assert.equal(status.status,200);const policy=(await status.json()).data;assert.equal(policy.enforced,true);
for(const id of ['privacy','terms','minors','third-parties','support']){const r=await get('/legal/'+id+'.html');assert.equal(r.status,200);assert.ok((await r.text()).includes(policy.policyVersion));}
for(const path of ['/api/events','/api/account/consent','/api/account/identity','/api/safety/status','/api/safety/reports'])assert.equal((await get(path)).status,401,path);
console.log('Internal version, policy and authentication checks passed');
JS
"${maintenance[@]}" up -d --no-build --no-deps caddy
"${maintenance[@]}" run --rm --no-deps --entrypoint node app scripts/check-release-public.mjs --origin "$("${candidate[@]}" config --format json | docker run --rm -i --entrypoint node "$new_image" -e 'let s="";process.stdin.on("data",b=>s+=b);process.stdin.on("end",()=>process.stdout.write(JSON.parse(s).services.app.environment.PUBLIC_ORIGIN));')" --version "$expected" --maintenance --output "/app/data/backups/public-maintenance-$stamp.json"
printf '%s\n' 'opening-public-routing' > "$state_dir/status";cutover_started=1
"${new[@]}" up -d --no-build --no-deps --force-recreate caddy
"${new[@]}" run --rm --no-deps --entrypoint node app scripts/check-release-public.mjs --origin "$("${candidate[@]}" config --format json | docker run --rm -i --entrypoint node "$new_image" -e 'let s="";process.stdin.on("data",b=>s+=b);process.stdin.on("end",()=>process.stdout.write(JSON.parse(s).services.app.environment.PUBLIC_ORIGIN));')" --version "$expected" --output "/app/data/backups/public-release-$stamp.json"
trap - ERR INT TERM
printf '%s\n' 'deployed-and-publicly-verified' > "$state_dir/status"
printf 'DONE: version %s deployed. Preserve candidate directory, state, previous images and named volumes.\n' "$expected"
printf 'State: %s\n' "$state_dir"
printf '%s\n' 'Run check-release-public.mjs again from an independent external network; this host check does not replace device acceptance.'
