# Vendor source provenance – PR #51 (27 December 2026)

**Status: BLOCKED – evidence ledger only.** This is not the required `vendor-source/redistribution.json`, not a legal review or publisher signature, and not permission to redistribute. Runtime, branch settings, Pages deployment and vendor gate are unchanged.

## Confirmed upstream evidence

| Package | Published version | Source correspondence |
|---|---|---|
| @ffmpeg/ffmpeg | 0.12.15 (MIT) | Exact upstream source `f78aed147c4185484da8eba1d97c51354a5e3352`; all **7/7** selected original ESM JS files rebuilt byte-identically with lockfile TypeScript 4.8.3. |
| @ffmpeg/core | 0.12.10 (GPL-2.0-or-later) | Official [v12.15 release](https://github.com/ffmpegwasm/ffmpeg.wasm/releases/tag/v12.15), commit `71aa99d37c02a7b4c435275ca9ef50e612f6efa1`. Its package metadata and build recipe agree with the real binary reporting FFmpeg 5.1.4, emsdk 3.1.40 and GPL-enabled codecs. Historical complete corresponding source for these exact bytes **not yet proven**. |
| onnxruntime-web | 1.26.0 (MIT) | [v1.26.0 source](https://github.com/microsoft/onnxruntime/tree/8c546c37b43caaca1fa25db430dab94b901cf277); binary contains source short commit `8c546c37b4`, version 1.26.0. README and two selected TypeScript files from npm agree byte-for-byte with source. No independent WASM rebuild. |

The [machine-readable source ledger](../.github/ivdj-v7/vendor-source-evidence.json) records exact npm SHA512 archive identities, selected binary SHA256, source commits, primary-source URLs with SHA256 for build/license texts, resolved dependency candidates, and open gaps. npm does not expose gitHead or artifact attestation for these versions; npm package signatures are recorded as present, not independently verified.

## Reproduce the wrapper check

In a fresh isolated development directory, clone upstream `https://github.com/ffmpegwasm/ffmpeg.wasm.git`, then check out `f78aed147c4185484da8eba1d97c51354a5e3352`. Acquire the TypeScript 4.8.3 tarball and the wrapper 0.12.15 tarball from the official npm registry; check the SHA512 against the ledger. Extract TypeScript, create the TS types workspace symlink `node_modules/@ffmpeg/types -> ../../packages/types`, and run

```sh
node /path/to/typescript/package/bin/tsc -p packages/ffmpeg/tsconfig.esm.json
```

Compare the seven generated `packages/ffmpeg/dist/esm/*.js` against npm's `package/dist/esm/` using SHA256 or byte comparison. This exact test was executed at the source commit identified above. Do not use the later core release commit for this check: its `CORE_VERSION` source differs (later 0.12.10, published wrapper contains 0.12.9). Candidate `vendor.py` deliberately transforms the published `const.js` URL to the local core; transformed hash remains separately pinned.

## Why the core publication gate stays red

The release recipe uses `make prd`, emsdk 3.1.40, FFmpeg n5.1.4, and direct source refs for the linked libraries. Two source refs are mutable branches (x264 `4-cores`, LAME `master`); today's resolved commits are not demonstrated historical build inputs. The build image digest, apt environment, recursive source closure, and producer build artifacts are not established. Upstream release has zero binary assets; the public exact-head Actions query returned zero available records, which cannot prove there was no build. Full licenses/notice texts and actual linked source closure remain to be reviewed; SDL2 and toolchain details have been located, not completely reconstructed.

The shortest defensible next step is obtaining the producer's corresponding-source archive/build manifest for the exact npm core SHA512 or explicitly replacing it with a new reproducibly pinned source build whose complete source and notices are reviewed. Package the complete source/license/build evidence only after verification and owner review. This ledger must remain separate from the actual redistribution approval and cannot turn that gate green.

Technical CI at the prior tested head `ef26678` passed real Chromium / codec / local fixture checks, while redistribution alone failed because the review manifest is absent. Production /ivdj route, zone rate limiting, device/audio and release acceptance remain independent.
