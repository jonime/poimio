# Bugs and improvements

- ~~page moves when changing to privacy page, like it has different margins or something. or is this just a windows thing and scrollbars?~~ Fixed: classic scrollbars took about 15 px on long pages only, shifting centered content by 7 px. `scrollbar-gutter: stable` on `<html>` now reserves the space on every page.
- ~~when doing reload, the header bar disappears. Could it be in the cached page or something?~~ Fixed: not caching. The header waited for the session check and the `is_admin` call behind an empty Suspense fallback, so content appeared first. Pages other than `/` now show a header frame (logo, same height) until the session loads; `/` keeps an empty fallback because the guest landing has no header.
