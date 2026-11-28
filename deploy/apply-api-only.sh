#!/usr/bin/env bash
# Apply to the existing Typair 0.2.28 cloud deployment. No app/data changes.
set -Eeuo pipefail
cd /home/admin/typair-0.2.28

sudo docker inspect typair-app-1 typair-caddy-1 >/dev/null
mounted_config=$(sudo docker inspect --format '{{range .Mounts}}{{if eq .Destination "/etc/caddy/Caddyfile"}}{{.Source}}{{end}}{{end}}' typair-caddy-1)
if [ "$mounted_config" != "$PWD/deploy/Caddyfile" ]; then
    printf '%s\n' 'STOP: unexpected Caddyfile mount; no files changed.' >&2
    exit 1
fi

umask 077
mkdir -p deploy/backups
backup=$(mktemp deploy/backups/Caddyfile.before-api-only.XXXXXXXX)
cp -p deploy/Caddyfile "$backup"
printf 'BACKUP=%s/%s\n' "$PWD" "$backup"

rollback() {
    trap - ERR INT TERM
    printf '%s\n' 'CHECK_FAILED: restoring the previous configuration.' >&2
    if cat "$backup" > deploy/Caddyfile && sudo docker restart typair-caddy-1 >/dev/null; then
        printf '%s\n' 'ROLLED_BACK: API-only routing was NOT applied.' >&2
    else
        printf 'ROLLBACK_FAILED: restore Caddyfile from %s/%s and restart typair-caddy-1.\n' "$PWD" "$backup" >&2
    fi
    exit 1
}
trap rollback ERR INT TERM

# Write in place: the running container uses a single-file bind mount.
cat > deploy/Caddyfile <<'CADDY'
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
    # Keep SSE unbuffered and uncompressed; typing uses this same event stream.
    @events path /api/events
    handle @events {
        reverse_proxy app:4317 {
            flush_interval -1
            stream_close_delay 5m
        }
    }
    # Public deployment serves the native app backend only.
    @backend path /health /api/* /legal/privacy.html /legal/terms.html /legal/minors.html /legal/third-parties.html /legal/support.html
    handle @backend {
        reverse_proxy app:4317
    }
    handle {
        respond 404
    }
    # Access logs are deliberately disabled: URLs may contain private searches.
}
CADDY

sudo docker exec typair-caddy-1 caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
# The admin API is disabled; restarting Caddy applies the validated config.
sudo docker restart typair-caddy-1 >/dev/null

sudo docker exec -i typair-app-1 node --input-type=module <<'JS'
import https from 'node:https';
import assert from 'node:assert/strict';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
function request(path) {
    return new Promise((resolve, reject) => {
        const req = https.request({
            hostname: 'caddy', port: 443, servername: 'api.typair.example',
            headers: {Host: 'api.typair.example'}, path,
            method: 'GET', rejectUnauthorized: true, agent: false
        }, res => {
            let body = '';
            res.setEncoding('utf8');
            res.on('data', chunk => { body += chunk; });
            res.once('end', () => resolve({status: res.statusCode, body}));
            res.once('error', reject);
        });
        req.setTimeout(5000, () => req.destroy(new Error('TIMEOUT')));
        req.once('error', reject);
        req.end();
    });
}
let lastError;
for (let attempt = 0; attempt < 10; attempt++) {
    try {
        const health = await request('/api/health');
        assert.equal(health.status, 200);
        assert.equal(JSON.parse(health.body).data.ok, true);
        lastError = undefined;
        break;
    } catch (error) { lastError = error; await pause(1000); }
}
if (lastError) throw lastError;
for (const [path, expected] of [
    ['/api/health', 200], ['/health', 200], ['/api/events', 401],
    ['/legal/privacy.html',200],['/legal/terms.html',200],['/legal/minors.html',200],['/legal/third-parties.html',200],['/legal/support.html',200],
    ['/', 404], ['/index.html', 404], ['/lab.html', 404],
    ['/app.js', 404], ['/api/../index.html', 404],
    ['/api/%2e%2e/index.html', 404]
]) {
    const response = await request(path);
    console.log(`${path} => ${response.status} (expected ${expected})`);
    assert.equal(response.status, expected, `Unexpected route: ${path}`);
}
console.log('API_ONLY_OK');
JS

trap - ERR INT TERM
printf '%s\n' 'DONE: browser pages are closed; App API routes remain available.'
