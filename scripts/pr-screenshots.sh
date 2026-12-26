#!/usr/bin/env bash
# Copyright (c) 2026 The Jaeger Authors.
# SPDX-License-Identifier: Apache-2.0
#
# Takes the screenshots of a pull request (AGENTS.md, "Screenshots of a visual change").
#
#   scripts/pr-screenshots.sh <capture file> [--base <ref>] [--pr <number>] [--out <directory>]
set -euo pipefail

capture_file=$(realpath "$1")
shift
base_ref='' pr_number='' output_dir=''
while (($# > 0)); do
  case $1 in
    --base) base_ref=$2 ;;
    --pr) pr_number=$2 ;;
    --out) output_dir=$2 ;;
    *) echo "unknown option: $1" >&2 && exit 2 ;;
  esac
  shift 2
done

for port in 16686 4318 5173 ${base_ref:+5174}; do
  if nc -z localhost "$port" 2>/dev/null; then
    echo "port $port is in use: stop what listens on it and run the command again" >&2
    exit 1
  fi
done

mkdir -p "${output_dir:=$(mktemp -d -t pr-screenshots.XXXXXX)}"
output_dir=$(realpath "$output_dir")
cd "$(dirname "$0")/.."
base_dir=$(mktemp -d -t pr-screenshots-base.XXXXXX)
remove_started() {
  # Every port was free at the start, so what listens on these two is a dev server of this run.
  lsof -t -iTCP:5173 -iTCP:5174 -sTCP:LISTEN | xargs kill 2>/dev/null || true
  docker rm -f pr-screenshots-jaeger >/dev/null 2>&1 || true
  rm -rf "$base_dir"
}
trap remove_started EXIT

# Starts the dev server of the checkout in directory $1 on port $2 and takes the images with label $3.
take_screenshots() {
  (cd "$1" && exec pnpm start --port "$2") >"$output_dir/dev-server.$3.log" 2>&1 &
  for _ in {1..120}; do
    curl -sf -o /dev/null "http://localhost:$2/" && break
    sleep 1
  done
  node scripts/pr-screenshots/run-capture-file.ts "$capture_file" "http://localhost:$2" "$3" "$output_dir" "$trace_id"
}

docker run -d --name pr-screenshots-jaeger -p 16686:16686 -p 4318:4318 jaegertracing/jaeger:2.23.0 >/dev/null
# The command fails until Jaeger accepts and returns the trace, and its last line is the trace ID.
for attempt in {1..20}; do
  trace_id=$(pnpm run generate:trace --preset 5-services --send 2>"$output_dir/generate-trace.log" | tail -1) && break
  ((attempt < 20)) || { cat "$output_dir/generate-trace.log" >&2 && exit 1; }
  sleep 1
done

take_screenshots . 5173 after
if [[ -n $base_ref ]]; then
  git archive "$base_ref" | tar -x -C "$base_dir"
  (cd "$base_dir" && pnpm install --frozen-lockfile >"$output_dir/install.before.log" 2>&1)
  take_screenshots "$base_dir" 5174 before
fi

echo "Output directory: $output_dir"
ls "$output_dir"/*.png
echo "Tables for the description: $output_dir/screenshots.md"

if [[ -n $pr_number ]]; then
  cd "$output_dir"
  # The tables replace the headings, table rows and empty lines that follow "## Screenshots" in
  # the description, or go into a new section at its end. Every other line stays as it is.
  gh pr view "$pr_number" --repo jaegertracing/jaeger-ui --json body -q .body |
    tables=$(<screenshots.md) awk '
      $0 == "## Screenshots" { print $0 "\n\n" ENVIRON["tables"] "\n"; in_tables = has_section = 1; next }
      in_tables && /^(### .*|\|.*|[ \r]*)$/ { next }
      { in_tables = 0; print }
      END { if (!has_section) print "\n## Screenshots\n\n" ENVIRON["tables"] }' >description.md
  gh pr edit "$pr_number" --repo jaegertracing/jaeger-ui --body-file description.md
  # The command uploads each image and replaces its path in the description with the URL.
  gh pr edit "$pr_number" --repo jaegertracing/jaeger-ui $(printf -- '--attach ./%s ' *.png)
fi
