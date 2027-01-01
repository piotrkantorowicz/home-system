#!/usr/bin/env bash
# Smoke-test a built Home System UI image: runs it like the cluster does (non-root, read-only root
# filesystem, writable /tmp, config.js over the bundled one, sign-in server set) and checks what nginx serves.
#   scripts/smoke-ui-image.sh <image>
set -euo pipefail

image=${1:?usage: smoke-ui-image.sh <image>}
run=smoke-ui-$$
config=$(mktemp)
site=$(mktemp)
trap 'docker rm -f "$run" >/dev/null 2>&1 || true; rm -f "$config" "$site"' EXIT

echo 'window.__CONFIG__ = {"authentikDomain":"https://auth.smoke"};' > "$config"
echo 'set $sign_in_origin "https://auth.smoke";' > "$site"
chmod 644 "$config" "$site"
docker run -d --name "$run" --read-only --tmpfs /tmp -p 127.0.0.1::8080 \
  -v "$config:/usr/share/nginx/html/config.js:ro" -v "$site:/etc/nginx/site.d/sign-in.conf:ro" "$image" >/dev/null
port=$(docker port "$run" 8080/tcp | head -1 | sed 's/.*://')

fail() { echo "SMOKE FAIL: $*" >&2; docker logs "$run" 2>&1 | tail -40 >&2; exit 1; }
status() { curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$port$1"; }

for _ in $(seq 30); do
  curl -fsS "http://127.0.0.1:$port/" >/dev/null 2>&1 && break
  [[ $(docker inspect -f '{{.State.Running}}' "$run") == true ]] || fail "container exited"
  sleep 1
done

curl -fsS "http://127.0.0.1:$port/" | grep -q '<div id="root">' || fail "/ is not the app shell"
curl -fsS "http://127.0.0.1:$port/diet-planner/products" | grep -q '<div id="root">' || fail "client route does not fall back to the app shell"
curl -fsS "http://127.0.0.1:$port/config.js" | grep -q 'auth.smoke' || fail "mounted config.js not served"
[[ $(status /assets/missing.js) == 404 ]] || fail "missing asset is not a 404"
curl -fsSI "http://127.0.0.1:$port/" | grep -qi '^cache-control: no-cache' || fail "app shell is cacheable"

for path in / /index.html /config.js /diet-planner/products /assets/missing.js; do
  headers=$(curl -sSI "http://127.0.0.1:$port$path")
  for header in "content-security-policy: default-src 'self'; .* connect-src 'self' https://auth.smoke; .*frame-ancestors 'none'" \
    'x-content-type-options: nosniff' 'referrer-policy: strict-origin-when-cross-origin'; do
    grep -qi "^$header" <<< "$headers" || fail "$path has no header: $header"
  done
done
# The browser runs the inline theme script only if the policy has its hash, so compare what the build made of it.
page=$(curl -fsS "http://127.0.0.1:$port/"; echo x)
script=${page#*<script>}
hash=$(printf '%s' "${script%%</script>*}" | openssl dgst -sha256 -binary | base64)
curl -fsSI "http://127.0.0.1:$port/" | grep -qF "'sha256-$hash'" || fail "the content policy does not allow the inline script"

uid=$(docker exec "$run" id -u)
[[ $uid != 0 ]] || fail "runs as root"
echo "SMOKE OK ($image, uid $uid)"
