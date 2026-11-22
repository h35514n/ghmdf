#!/bin/zsh
set -euo pipefail

install_root="${GFM_FOLD_INSTALL_ROOT:-$HOME/Library/Application Support/GFM Fold}"
chrome_host_dir="${GFM_FOLD_CHROME_HOST_DIR:-$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts}"
rm -f "$chrome_host_dir/com.gfm_fold.host.json"
rm -rf "$install_root/host" "$install_root/extension"
echo 'Removed the local Copilot helper and installed extension files. Remove the extension from Chrome separately.'
