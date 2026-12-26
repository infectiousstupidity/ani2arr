# Rebuild ani2arr for Firefox

Unpack the sources ZIP into an empty directory on Linux (CI uses Ubuntu
24.04 x64). From its root, use the Node.js and pnpm versions at the top of
`mise.toml`. Install both with [mise](https://mise.jdx.dev/) or directly.
With those exact tools on PATH:

```sh
pnpm install --frozen-lockfile
pnpm run build
```

The install fetches the locked public dependencies and runs WXT preparation.
Compare the contents of `.output/firefox-mv2/` to the unpacked Firefox ZIP,
not ZIP timestamps or Mozilla signing metadata. No credentials, private
packages, environment files, metadata generation or provider setup are needed.
