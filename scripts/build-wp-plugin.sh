#!/usr/bin/env bash
set -euo pipefail

root="$(git rev-parse --show-toplevel)"
cd "$root/ops/wordpress"

rm -f tosho-crm-requests.zip
zip -r -q tosho-crm-requests.zip tosho-crm-requests -x '*.DS_Store'
echo "Готово: $root/ops/wordpress/tosho-crm-requests.zip"
