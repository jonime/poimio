#!/bin/sh
set -eu

# The first worktree is the repository's main checkout.
source_dir=$(git worktree list --porcelain | sed -n '1s/^worktree //p')
target_dir=$(git rev-parse --show-toplevel)

if [ "$source_dir" != "$target_dir" ]; then
  for file in .env .env.local; do
    if [ -f "$source_dir/$file" ] && [ ! -e "$target_dir/$file" ]; then
      cp -n "$source_dir/$file" "$target_dir/$file"
    fi
  done
fi

cd "$target_dir"
pnpm install --frozen-lockfile
