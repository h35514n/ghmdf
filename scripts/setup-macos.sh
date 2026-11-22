#!/bin/zsh
set -euo pipefail

repo_dir="$(cd "$(dirname "$0")/.." && pwd)"
install_root="${GFM_FOLD_INSTALL_ROOT:-$HOME/Library/Application Support/GFM Fold}"
chrome_host_dir="${GFM_FOLD_CHROME_HOST_DIR:-$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts}"
already_installed=false
if [[ -f "$install_root/extension/manifest.json" ]]; then already_installed=true; fi
host_name='com.gfm_fold.host'
if ! command -v node >/dev/null || ! command -v npm >/dev/null; then
  echo 'Install Node.js and npm before running setup.' >&2
  exit 1
fi
node_bin="$(node -p 'process.execPath')"
gh_bin="$(command -v gh || true)"
gh_dir=""
if [[ -n "$gh_bin" ]]; then gh_dir="${gh_bin:h}"; fi

"$node_bin" -e 'const [major, minor] = process.versions.node.split(".").map(Number); if (!((major === 20 && minor >= 19) || (major === 22 && minor >= 12) || major > 22)) { console.error("Copilot SDK requires Node 20.19 or 22.12 and newer."); process.exit(1); }'

echo 'Installing dependencies and building the extension…'
(cd "$repo_dir" && npm ci && npm run build)

mkdir -p "$install_root" "$chrome_host_dir"
stage_dir="$(mktemp -d "$install_root/.setup.XXXXXX")"
trap 'rm -rf "$stage_dir"' EXIT
mkdir -p "$stage_dir/host/bridge" "$stage_dir/extension"
cp "$repo_dir/package.json" "$repo_dir/package-lock.json" "$stage_dir/host/"
cp "$repo_dir/bridge/copilot.mjs" "$repo_dir/bridge/native-host.mjs" "$stage_dir/host/bridge/"
cp -R "$repo_dir/dist/." "$stage_dir/extension/"
echo 'Installing the local Copilot helper…'
npm ci --omit=dev --prefix "$stage_dir/host"

extension_id="$("$node_bin" - "$stage_dir/extension/manifest.json" <<'NODE'
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const key = JSON.parse(readFileSync(process.argv[2], 'utf8')).key;
if (typeof key !== 'string' || !key) throw new Error('Extension manifest has no fixed public key.');
const bytes = createHash('sha256').update(Buffer.from(key, 'base64')).digest().subarray(0, 16);
process.stdout.write([...bytes].map(byte => String.fromCharCode(97 + (byte >> 4), 97 + (byte & 15))).join(''));
NODE
)"
extension_origin="chrome-extension://$extension_id/"
host_path="$install_root/host"
extension_path="$install_root/extension"
launcher_path="$host_path/launcher.sh"
manifest_path="$chrome_host_dir/$host_name.json"

"$node_bin" - "$stage_dir/host/launcher.sh" "$node_bin" "$host_path/bridge/native-host.mjs" "$extension_origin" "$gh_dir" <<'NODE'
const { writeFileSync, chmodSync } = require('node:fs');
const [file, node, host, origin, ghDir] = process.argv.slice(2);
const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";
const lines = [
  '#!/bin/sh',
  `GFM_FOLD_EXTENSION_ORIGIN=${quote(origin)}`,
  'export GFM_FOLD_EXTENSION_ORIGIN',
  ...(ghDir ? ['PATH=' + quote(ghDir) + ':"${PATH:-/usr/bin:/bin}"', 'export PATH'] : []),
  `exec ${quote(node)} ${quote(host)} "$@"`,
  '',
];
writeFileSync(file, lines.join('\n'));
chmodSync(file, 0o700);
NODE

rm -rf "$host_path" "$extension_path"
mv "$stage_dir/host" "$host_path"
mv "$stage_dir/extension" "$extension_path"

"$node_bin" - "$manifest_path" "$host_name" "$launcher_path" "$extension_origin" <<'NODE'
const { writeFileSync } = require('node:fs');
const [file, name, path, origin] = process.argv.slice(2);
writeFileSync(file, JSON.stringify({ name, description: 'GFM Fold Copilot summaries', path, type: 'stdio', allowed_origins: [origin] }, null, 2) + '\n', { mode: 0o600 });
NODE

echo "Installed Copilot helper for extension $extension_id."
if [[ -n "$gh_bin" ]]; then
  echo "GitHub CLI available to the browser-launched helper at: $gh_bin"
else
  echo 'GitHub CLI was not found. If Copilot authentication fails, install and sign in to gh, then rerun setup.'
fi
if [[ "$already_installed" == true ]]; then
  echo "Reload the installed extension from chrome://extensions if its files changed: $extension_path"
else
  echo "In chrome://extensions, remove any old unpacked GFM Fold extension, then load: $extension_path"
fi
echo 'Use Check connection on the extension Options page. Existing Copilot CLI or gh sign-in is reused.'
echo 'No terminal needs to remain open.'
