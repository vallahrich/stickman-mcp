# Connected product: private preparation, reviewed public releases

## Scope and authorization (2026-10-09)

The owner explicitly selected **the MCP, library and connected demo interface**,
not a core-only package. Local preparation is authorized; public upload,
repository creation/visibility change, npm publishing and Pages deployment are
**not**. Keep development private under `vallahrich/stickman-mcp`. Do not push
to the retired corporate `origin`.

The previous core-only gate is replaced, not retained as a separate product.
CMU permits copying, modification and redistribution; the documented BVH
conversion adds no additional restriction. CMU's current no-standalone-dataset-
resale restriction and acknowledgment remain. See [rights.md](rights.md).
These evidence-backed terms are separate from MIT for our original code/work.
No blanket legal certification is claimed.

## Local candidate commands

```powershell
npm run build
npm run typecheck
npm test -- --maxWorkers=1 --no-file-parallelism
npm run release:check
# Choose a NEW immutable version; rc.1 through rc.3 already exist locally:
npm run release:prepare -- 0.1.0-rc.4
```

`release:check` prints exact input SHA-256, provenance/license inventory,
scope and remaining review requirements. `ready: true` means **private
preparation can run**, never permission to publish. `publicationApproved`
remains false. Unknown motion origins, missing license metadata, suspicious
private-content signatures, traversal, symlinks and changed input hashes fail.
The bounded scan is not a complete secrets or history audit.

`release:prepare` compiles a fresh full-product workspace from explicit file
names, never copies an existing `dist`, review deck or screenshot, and writes:

```text
.release-local/0.1.0-rc.3/
  vallahrich-stickman-mcp-0.1.0-rc.3.tgz
  stickman-source-0.1.0-rc.3.zip
  stickman-site-0.1.0-rc.3.zip
  provenance.json
  site/                         # extracted site for local inspection
```

Existing version directories are refused. Failure removes only that attempt's
new output directory and temporary workspace; it never overwrites a candidate.
No command uploads anything. Root `npm pack` is guarded; use the isolated
builder, not a private-checkout pack. The checkout stays `private: true`.

On 2026-12-28 the owner authorized publishing to npm and the MCP Registry. The
candidate package is therefore publishable (`stickman-mcp`, with `mcpName`):
publish only the verified `.release-local/<version>/stickman-mcp-<version>.tgz`
with `npm publish <tarball>`, then run `mcp-publisher publish` from the repo root
(`server.json`). Update install commands only for versions that are on npm.

### Package

One package, **stickman-mcp**, contains:

- compiled engine/library and declarations; `/browser`, `/room`, `/keyboard`;
- `stickman` CLI and `stickman-mcp` stdio server;
- shared film composer, renderer, join checker and authoring modules;
- motion specs, minimal approval metadata, pose library, props and join matrix;
- example animation/film recipes, candidate README, LICENSE, NOTICE and rights;
- exact payload manifest and upstream dependency license inventory.

The SDK and optional renderers are npm dependencies, not vendored copies.
Film/PNG rendering needs @resvg/resvg-js and an installed FFmpeg binary from
ffmpeg-static. Ordinary npm installation runs that dependency's installer;
an offline smoke test uses `--ignore-scripts` and separately provisions a
known local encoder. That exception does not claim FFmpeg is in our tarball.

MCP runs outside the checkout. Authoring writes JSON drafts and previews into
the requested new outputDir under --root, never into installed approved specs.
Preview a saved draft with `draftDir` equal to the author's outputDir.
Packaged non-draft IDs, path escapes and draft symlinks are protected.

### Demo interface

The existing gallery remains the single interface: demos, motion library,
local installation/stdio connection and rights links. Production catalogue
shows actual approval and runtime availability without ratings or private
review notes. Mechanically failing entries are excluded, not falsely approved.

The public-safe cloud story uses an original native shell, aligned diagrams,
a fixed workload identity and a quiet, slower qualified presenter derivative.
No moving W1 glyph, decorative flow dot, four cramped miniature cards, console
taps or deck replant hops. Native-specific timing does not modify or newly
approve any library spec. Mobile uses readable semantic scene summaries rather
than shrinking diagram microtext. Playback defaults to paused; reduced motion,
keyboard seeking, text summaries and visibility pause are supported.

The two original silent films are rebuilt from the repository's reviewed
recipes and motion assets. Existing private review media is untouched.
The external dynamic presentation renderer, its JS/output, private templates
and screenshots are not distributed. Its private review presentation is
not evidence of publication readiness; the owner's 7/10 feedback motivated
the native replacement, not a claim that sampled v10 tests proved polish.

Only the explicitly isolated candidate site has indexable robots configuration;
ordinary private builds retain noindex. A local static server is for inspection,
not a public MCP endpoint. Serve the extracted site directory and open index.html.

### Source and manifests

The curated source ZIP reconstructs this package and native demos, not the
entire private repository. It includes the exact selected source/scripts,
sanitized specs, minimal approval data, CSS/templates and installation docs.
Excluded: private review ledger/ratings, history, scratch output, screenshots,
raw BVH, external renderer and dependency binaries.

ZIP files use deterministic stored entries and reject symlinks/ZIP64 sizes.
Payload manifests hash every file except themselves. Whole-archive SHA-256
in provenance covers the manifests too. Hashes identify bytes, not ownership.
The private source commit and exact input hashes are recorded; if prepared
before committing, hashes are authoritative and the commit is marked as
possibly preceding release-preparation edits.

## Verification and final approval

Before handing a particular candidate to the owner:

- check exact dry-run and real tarball membership;
- install away from the checkout; exercise library imports, CLI and MCP stdio
  discovery, film assets/compose/preview, joins, authoring and draft preview;
- verify installed payload hashes and approved-library immutability;
- check native layout on **every frame**, stricter visible displacement and
  acceleration, actual continuous browser playback, mobile/reduced motion;
- inspect candidate gallery, demo playback, installed connection commands,
  notices and no private/absolute links; validate all archive hashes;
- inspect the final diff; run the full serial regression suite and typecheck.

Browser evidence is local under `.release-local/native-review/`, including
continuous playback recording, screenshots and checks. This is self-verification,
not independent QA, an owner rating, legal approval or a guarantee of arbitrary
contact-safe choreography.

The remaining real decisions are owner final-file content/ownership/hash
sign-off and the publication destination/upload. Recommend a separately
approved public release repository/snapshot under vallahrich with sanitized
release notes and immutable versions, not a wholesale mirror of private history.
Do not create it, publish npm, upload assets, change visibility or deploy until
explicitly authorized. Continued development remains private.

## Verified review candidate: 0.1.0-rc.3

The deliverable is **rc.3**, built from committed source
`ca0f9f7753ed11360f840f50a6e9b9655721f3b2`.
Earlier local candidates are not deliverables: rc.1 exposed native presenter
clipping; rc.2 retained checkout installation commands when the input HTML had
Windows line endings. Both issues were corrected without altering approved
motion specifications or the owner's private v10 review artifact.

Artifacts live under `.release-local/0.1.0-rc.3/`. Their SHA-256:

| Artifact | SHA-256 |
| --- | --- |
| `vallahrich-stickman-mcp-0.1.0-rc.3.tgz` | `12b52c5b96eb9275f2f4aa46b796aa9c123ad18d8dc2883f0acc6480231b5899` |
| `stickman-source-0.1.0-rc.3.zip` | `51e7d3e5253d8c08dc8a217c9dda7799a79aa561454f1dc94c40094fbe4147bd` |
| `stickman-site-0.1.0-rc.3.zip` | `0b42caf3b1b42d7cb2836308fae847641b380ae9e801110c031aeb209ab894d5` |

`provenance.json` retains exact inputs, dependency license evidence and the
explicit `publicationApproved: false` / `local-review-required` status.
The curated source ZIP is not a complete repository/history disclosure.

Verification performed:

- Full serial regression suite: **29 files / 491 tests passed**; the separate
  native browser test passed as well. Typecheck and final diff checks passed.
- Final actual rc.3 tarball: **all six release tests passed**, including
  installation in a temporary directory outside the checkout. Library and
  subpath imports, CLI, MCP version/discovery, assets, film composition/render
  preview, joins, authoring, draft/approved preview, installed payload hashes,
  approved-spec immutability and path/provenance/inventory negatives exercised.
  The offline test provisioned a separately installed FFmpeg executable; it
  does not mean an encoder is bundled.
- Independent ZIP validation: source **168 entries**, site **338 entries**;
  CRC, exact membership and every declared per-file hash passed. All three
  archive hashes matched provenance.
- Actual rc.3 gallery: **97 motions / 11 runtime IDs**, exact search identities,
  runtime filtering, keyboard preview, installed-version instructions,
  paused native demo, both film durations and mobile layout passed. No browser
  exceptions, failed HTTP responses or external requests were observed.
- Native presentation: all **1,701 frames** checked for text/actor clipping,
  text collisions and reserved-column containment; continuous **56.7-second**
  browser playback traversed all five scenes and finished without errors.
  Minimum SVG text size 24; normalized presenter height 129.18–134.11.
  Maximum visible step 1.762 and acceleration 1.728 passed the stricter
  native limits of 4 and 2, respectively. Mobile semantic summaries and
  reduced-motion behavior passed. This is not an owner quality rating.
- Original MP4s were untouched; freshly rendered rc.3 films are bit-identical:
  open-source `30dd6521147a7b3243ffe2420e1f7d13ede424ae91e23ee664756dcb469a8969`;
  Julius Caesar `9f63cae1ffed0ccde9ae6c9c4fc1494bfd11b0c0314567adffaf3f57e8b2ea66`.

Local evidence: `.release-local/native-review/` contains continuous playback,
scene/mobile screenshots and frame checks;
`.release-local/candidate-review-0.1.0-rc.3/` contains desktop/mobile gallery
screenshots and `verification.json`. The extracted interface is
`.release-local/0.1.0-rc.3/site/index.html`, with the new native story at
`showcase/on-prem-to-cloud.html`.

These checks used Node 24.13.0, Windows and Chromium. They are self-verification,
not independent QA, cross-platform certification or legal approval.
CMU and conversion permission evidence is resolved and documented; the actual
remaining gates are owner final-file/hash review and explicit destination/
publication authorization. No public publication or deployment occurred.

The private showcase is a separate review surface, not release approval. Its
historical gallery slide (`0f490b0584cb10515618632d115ff86e20366942d3302408c0dd5cf227e440ea`)
and the later v15 engineering preview
(`083ffe6915a0f3e59c26c630fe6ecb93e0d7d610a18f1bfa9b6528b8479e40d0`) are
distinct 58.6-second assets with five scenes and twelve beats. The v15 asset is
`integration-preview-unapproved`; it does not inherit an earlier revision's
7/10 rating. The rejected replacement hash begins `4499b85c`.
The accompanying silent films are 58.43 seconds/1,753 frames (open source)
and 59.17 seconds/1,775 frames (Julius Caesar). These durations describe the
existing assets and are not publication authorization.

## Verified review candidate: 0.1.0-rc.4 (2026-10-22)

Built on top of `f8be19c8ddaffec585e23e93f90c9e4bc2980d38` with Phases 0–5
implemented (provenance metadata, reduced-motion Play guard and mode overrides,
contact-safe film joins with `footSlides: []`, deterministic npm/offline package
qualification, uncapped generic exports with warnings/progress/cancellation,
versioned deck-provider capability negotiation, and upgraded native diagram
connectors). Artifacts under `.release-local/0.1.0-rc.4/`:

| Artifact | Bytes | SHA-256 |
| --- | ---: | --- |
| `vallahrich-stickman-mcp-0.1.0-rc.4.tgz` | 368,863 | `ce887cf0c6c5a616203d46e3f92909bfcde648dc55662fad955f3cb76a705316` |
| `stickman-source-0.1.0-rc.4.zip` | 3,360,775 | `d015ff674def1bfae6d9ea1104ed56cd4c1e89f79bf8fa808d53d3956ca7a5a0` |
| `stickman-site-0.1.0-rc.4.zip` | 39,375,130 | `d7ee10d8a6f315f2057853492e76d33914c308596f1fe4d3075e60c78cb02cb9` |
| `showcase/open-source.mp4` (contact-safe rc.4 render) | — | `c674dbbb010bcb3dff1f921e2c8522f234a55b80683f025d341fae56483a2232` |
| `showcase/julius-caesar.mp4` (contact-safe rc.4 render) | — | `7fc43b35e6ae9f44baf5a743e64fff7440f55ee0e82b16dc86f0b07fe2fa2cc4` |

Both `verify-candidate.mjs .release-local/0.1.0-rc.4` (`archiveChecksums: "passed"`,
`siteFiles: 337`, `motions: 97`, `runtimeIds: 11`, `errors: []`, `failed: []`)
and `STICKMAN_CANDIDATE_TARBALL=.release-local/0.1.0-rc.4/vallahrich-stickman-mcp-0.1.0-rc.4.tgz`
across all 6 release tests passed.

## Verified release: 0.1.0 (2026-11-05)

Prepared and verified in `.release-local/0.1.0/` alongside `RELEASE-NOTES-0.1.0.md`:

| Artifact | Bytes | SHA-256 |
| --- | ---: | --- |
| `vallahrich-stickman-mcp-0.1.0.tgz` | 368,868 | `1c0546dc0ae8360ceb374c940640e88ee526158cce4f0c7db3aa43004d854c1a` |
| `stickman-source-0.1.0.zip` | 3,361,083 | `bafa4b546582ed2103fa2edabc2815f03ae16d0f85ea7c80b379aafb79a48afd` |
| `stickman-site-0.1.0.zip` | 39,375,442 | `e41e615d1d2dc4c2089d2470248b037f57762f3e128f15976841374bc88f94a2` |
| `showcase/open-source.mp4` | — | `c674dbbb010bcb3dff1f921e2c8522f234a55b80683f025d341fae56483a2232` |
| `showcase/julius-caesar.mp4` | — | `7fc43b35e6ae9f44baf5a743e64fff7440f55ee0e82b16dc86f0b07fe2fa2cc4` |

Verified with `node scripts/release/verify-candidate.mjs .release-local/0.1.0`
(`archiveChecksums: "passed"`, `siteFiles: 337`, `motions: 97`, `runtimeIds: 11`,
`noExternalRequests: true`, `errors: []`, `failed: []`) and all 6 outside-checkout
install/MCP/CLI tests in `tests/release.test.ts`. Published as GitHub Release `v0.1.0`
on `vallahrich/stickman-mcp` with live visualization on GitHub Pages (`https://vallahrich.github.io/stickman-mcp/`).

## Verified release: 0.2.0 (2026-11-16)

Built from clean committed source `30b79cff0df9c48bb1927f3cdddb6360b62627e8` and verified in `.release-local/0.2.0/` alongside `RELEASE-NOTES-0.2.0.md`:

| Artifact | Bytes | SHA-256 |
| --- | ---: | --- |
| `vallahrich-stickman-mcp-0.2.0.tgz` | 566,095 | `0cb308e4397a7f6b61bcec150825c4c76b9d14e4473c7b5259083ec273ffd358` |
| `stickman-source-0.2.0.zip` | 7,081,077 | `68b2632de1321baf30d29fd538d1f6af15b1a38a21b0bca0fdf098ad573ac887` |
| `stickman-site-0.2.0.zip` | 49,593,995 | `dac50c7ac4b3614299ea9ffc3821c23d300b253a5b6819c88722e62c150faa34` |
| `provenance.json` | 86,629 | `16a431388c93e761ec9458aa048de5fd5da60bc2c07e23008eaabf09782b1fe2` |
| `showcase/open-source.mp4` | — | `c674dbbb010bcb3dff1f921e2c8522f234a55b80683f025d341fae56483a2232` |
| `showcase/julius-caesar.mp4` | — | `7fc43b35e6ae9f44baf5a743e64fff7440f55ee0e82b16dc86f0b07fe2fa2cc4` |

Verified with `node scripts/release/verify-candidate.mjs .release-local/0.2.0`
(`archiveChecksums: "passed"`, `siteFiles: 337`, `motions: 97`, `runtimeIds: 106`,
`nativePresentation: true`, `keyboardPreview: true`, `mobile: true`,
`noExternalRequests: true`, `errors: []`, `failed: []`), all 6 outside-checkout
install/MCP/CLI tests in `tests/release.test.ts` via `STICKMAN_CANDIDATE_TARBALL`,
and the full serial regression suite (**36 files / 552 tests passed**).
`publicationApproved` remains `false` pending explicit owner hash sign-off and upload authorization.

## Verified release: 0.2.1 (2026-11-16)

Built from clean committed source `e60a91f2ddefc56314a80a9583841e5aad58ec22` and verified in `.release-local/0.2.1/` alongside `RELEASE-NOTES-0.2.1.md`:

| Artifact | Bytes | SHA-256 |
| --- | ---: | --- |
| `vallahrich-stickman-mcp-0.2.1.tgz` | 582,679 | `339ee8128623f3c30ab94ee08e2fa125ecb3b400cf20f453ec685d2670707a18` |
| `stickman-source-0.2.1.zip` | 7,223,830 | `716053ee278b7b222c9cfb1f47a3148bdd4b8376855ce1fddb792d6416995754` |
| `stickman-site-0.2.1.zip` | 51,864,592 | `f08e73c83d80412500126791845ff4e4f758a80bd5670885d46f80f9599c2034` |
| `provenance.json` | 87,250 | `9f57ed9540242d28f478922a076e4b629435a553f11696829584a9b092323cc1` |
| `showcase/open-source.mp4` | — | `c674dbbb010bcb3dff1f921e2c8522f234a55b80683f025d341fae56483a2232` |
| `showcase/julius-caesar.mp4` | — | `7fc43b35e6ae9f44baf5a743e64fff7440f55ee0e82b16dc86f0b07fe2fa2cc4` |

Verified with `node scripts/release/verify-candidate.mjs .release-local/0.2.1`
(`archiveChecksums: "passed"`, `siteFiles: 337`, `motions: 97`, `runtimeIds: 106`,
`nativePresentation: true`, `keyboardPreview: true`, `mobile: true`,
`noExternalRequests: true`, `errors: []`, `failed: []`), `#blueprint` CAD showcase
section (`sm-bp-hatch` + `data-scroll-scrub-demo`) + `v0.2.1` metadata checks,
`npm run design:check`, all 6 outside-checkout install/MCP/CLI tests in
`tests/release.test.ts` via `STICKMAN_CANDIDATE_TARBALL`, and the full serial
regression suite (**37 files / 562 tests passed**).
Published as GitHub Release `v0.2.1` on `vallahrich/stickman-mcp` with live
visualization on GitHub Pages (`https://vallahrich.github.io/stickman-mcp/`).

## Verified release: 0.2.2 (2026-11-17)

Built from clean committed source `496c4c42f68a6c4af5e14509b5a947c48903e760` and verified in `.release-local/0.2.2/` alongside `RELEASE-NOTES-0.2.2.md`:

| Artifact | Bytes | SHA-256 |
| --- | ---: | --- |
| `vallahrich-stickman-mcp-0.2.2.tgz` | 592,617 | `6d2a50afb315e22511c96ad57343c260d9dd62b9438c1c15dd17da97dd5e7295` |
| `stickman-source-0.2.2.zip` | 7,213,336 | `949a11b9428242fd384e8086366091092c40f96324ba7faf2b09cc5b85d92e16` |
| `stickman-site-0.2.2.zip` | 54,771,124 | `5e861a4d90673fbc4d01a28005a69dae37b6280020daffe9bc33563301fbc106` |
| `provenance.json` | 87,250 | `fc1781457a9d29759410626479e798dc9b79499f6c3eb0269ad72b8d3afe514b` |
| `showcase/open-source.mp4` | — | `8120499c8ba2a3724de95674f620c67bde993a93cf1528cb100b0d9ae1303e60` |
| `showcase/julius-caesar.mp4` | — | `fab9d2bd2eaeae7dcdc704184170ea27e269755ea66554e674264d0e67894f72` |

Verified with `node scripts/release/verify-candidate.mjs .release-local/0.2.2`
(`archiveChecksums: "passed"`, `siteFiles: 337`, `motions: 97`, `runtimeIds: 106`,
`nativePresentation: true`, `keyboardPreview: true`, `mobile: true`,
`noExternalRequests: true`, `errors: []`, `failed: []`), post-overhaul quantitative
biomechanics audit across all 106 runtime motions (`0` `loopKindMismatch`/`loopSeam`
failures, `0` unintentional grounded float clips, `0` IK branch flips `> 4500 deg/s`
with max `1867.5 deg/s`, `55/55` aligned prop actions with max contact distance
`14px <= 35px`, and smooth gallery travel stage `walk` `Δx = 78.6px` / `run`
`Δx = 111.26px`), `npm run design:check`, `npm run motions:check`, all 6
outside-checkout install/MCP/CLI tests in `tests/release.test.ts` via
`STICKMAN_CANDIDATE_TARBALL`, and the full serial regression suite
(**37 files / 567 tests passed**).
Published as GitHub Release `v0.2.2` on `vallahrich/stickman-mcp` with live
visualization on GitHub Pages (`https://vallahrich.github.io/stickman-mcp/`).

## Verified release: 0.3.0 (2026-11-24)

Built from clean committed source `9030b490e07d83fd30d435759d2877eb746b7a6f` and verified in `.release-local/0.3.0/` alongside `RELEASE-NOTES-0.3.0.md`:

| Artifact | Bytes | SHA-256 |
| --- | ---: | --- |
| `vallahrich-stickman-mcp-0.3.0.tgz` | 706,256 | `a4f316ad58a85a254db1f06fecb0d636bdc2c99e93beef95d876789fccc71f84` |
| `stickman-source-0.3.0.zip` | 7,704,664 | `f19ef20567f9685382afe3a703d98386594cea3b6d16118d28d1feb2071d62fc` |
| `stickman-site-0.3.0.zip` | 55,898,472 | `d28b3d8c696f1a141e03eef6e78d877888e2a9bfd3527a7784619acc597f2575` |
| `provenance.json` | 88,978 | `1dcbb54a917fc5788d77f9120bcccdf2a76595e43e2d67dff908a54f1a81bb73` |
| `showcase/open-source.mp4` | 1,517,130 | `c4ad5bce1070c633865d1aff0a71b25fc22f72418f09f0529b14cc963cb32ed5` |
| `showcase/julius-caesar.mp4` | 4,439,626 | `0907ae23cdf3a763799057d522f4e6245cceda06af238f10cd6631c4f928b942` |

Verified with `node scripts/release/verify-candidate.mjs .release-local/0.3.0`
(`archiveChecksums: "passed"`, `siteFiles: 337`, `motions: 97`, `runtimeIds: 106`,
`nativePresentation: true`, `keyboardPreview: true`, `mobile: true`,
`noExternalRequests: true`, `errors: []`, `failed: []`), live `#studio` interactive
director section and `vallahrich-stickman-mcp-0.3.0.tgz` markers in the built site,
`npm run build`, `npm run typecheck`, `npm run design:check`, `npm run motions:check`,
`npm run release:check`, and all 6 outside-checkout install/MCP/CLI tests in
`tests/release.test.ts` via `STICKMAN_CANDIDATE_TARBALL`.
Published as GitHub Release `v0.3.0` on `vallahrich/stickman-mcp` with live
visualization on GitHub Pages (`https://vallahrich.github.io/stickman-mcp/`).

## Verified release: 0.3.1 (2026-11-24)

Built from clean committed source `7e4e30d224c4c5ac741bff5d82a2e0de328a2caa` and verified in `.release-local/0.3.1/` alongside `RELEASE-NOTES-0.3.1.md`:

| Artifact | Bytes | SHA-256 |
| --- | ---: | --- |
| `vallahrich-stickman-mcp-0.3.1.tgz` | 707,728 | `f8d454a36353c5a6595b6053b242f6c9ea08e1894d6803f82427215f9eeb5a53` |
| `stickman-source-0.3.1.zip` | 7,772,407 | `2452640afe489cea9de3a97ab90200cdf5a8846898dfc272c37e7b26c6bea948` |
| `stickman-site-0.3.1.zip` | 56,023,364 | `69d268dfe52a5ec3b3b89eb4d4181d26da8d07a08a20a82100e2b3a24452890b` |
| `provenance.json` | 89,730 | `ada37acc17521bda412d240c2e5cf533472cafad0cb29e8651169b59973475d4` |
| `showcase/open-source.mp4` | 1,517,130 | `c4ad5bce1070c633865d1aff0a71b25fc22f72418f09f0529b14cc963cb32ed5` |
| `showcase/julius-caesar.mp4` | 4,439,626 | `0907ae23cdf3a763799057d522f4e6245cceda06af238f10cd6631c4f928b942` |

Verified with `node scripts/release/verify-candidate.mjs .release-local/0.3.1`
(`archiveChecksums: "passed"`, `siteFiles: 342`, `motions: 97`, `runtimeIds: 106`,
`nativePresentation: true`, `keyboardPreview: true`, `mobile: true`,
`noExternalRequests: true`, `errors: []`, `failed: []`), all 7 discovery and
hero assets (`llms.txt`, `llms-full.txt`, `sitemap.xml`, `feed.xml`,
`robots.txt`, `og-card.png`, `hero-stage.svg`), `npm run build`,
`npm run site:build`, `npm run typecheck`, `npm run design:check`,
`npm run motions:check`, `npm run release:check`, the full serial regression
suite (**47 files / 630 tests passed**), and all 6 outside-checkout
install/MCP/CLI tests in `tests/release.test.ts` via `STICKMAN_CANDIDATE_TARBALL`.
Published as GitHub Release `v0.3.1` on `vallahrich/stickman-mcp` with live
visualization on GitHub Pages (`https://vallahrich.github.io/stickman-mcp/`).

## Verified release: 0.4.0 (2026-12-03)

Built from clean committed source `189932297035a9935c6921720532f63554492998` and verified in `.release-local/0.4.0/`:

| Artifact | Bytes | SHA-256 |
| --- | ---: | --- |
| `vallahrich-stickman-mcp-0.4.0.tgz` | 781,884 | `c5e2f58d2d81bf7f5f8983373404f2e62538676275d4866a28eb0904ea8239c5` |
| `stickman-source-0.4.0.zip` | 8,045,775 | `79848a304b7e143562a3b64554b261a524617c1ad430c3ef1e3ecba7c5584ec1` |
| `stickman-site-0.4.0.zip` | 49,527,221 | `19c8d61c0b6ddf61113b46dd54c3df5d64fceab6460fbec47cbe87fbdee69c10` |
| `provenance.json` | 90,830 | `fb96937c3ba2f8764e0b384c6eef4a14fbd78dfe40507da4254307c761b19213` |

Verified with `npx tsc --noEmit --noUnusedLocals --noUnusedParameters` (0 errors),
`npm run build`, `npm run site:build` (335 staged site files, 97 gallery motions,
106 runtime IDs), `npm run design:check` (`valid: true`, 0 errors),
`npm run motions:check` (104/104 clips), `npm run release:check` (`ready: true`),
the Vitest suite (**707 tests passed** across all v0.1–v0.4 motion, export, CLI,
MCP stdio/Streamable HTTP, connect, design-system, and discovery suites), and all 6
outside-checkout install/MCP/CLI tests in `tests/release.test.ts` via
`STICKMAN_CANDIDATE_TARBALL=.release-local/0.4.0/vallahrich-stickman-mcp-0.4.0.tgz`.

## Verified release: 0.5.0 (2026-12-07)

Built from clean committed source `b3fcd12` and verified in `.release-local/0.5.0/`:

| Artifact | Bytes | SHA-256 |
| --- | ---: | --- |
| `vallahrich-stickman-mcp-0.5.0.tgz` | 873,144 | `5b4a6cfa18adcb9ce884bd5ffda7b7f4f277befb9943b4b222bea6dd1611d465` |
| `stickman-source-0.5.0.zip` | 7,008,460 | `790bd01c550c601e42b52dee366c5958e738bcd8a573f680cbc73ff13345171f` |
| `stickman-site-0.5.0.zip` | 68,204,963 | `43b7afad9756d297f83dc98e48a9a103266c27de0c7a93625070fdc9784c5d10` |
| `provenance.json` | 134,568 | `a34cea78458862430ca6f0aa5f9e1d108b1160f5b3efc53fde8968f927bb098b` |
| `showcase/open-source.mp4` (v0.5.0 human-naturalized render) | 1,531,336 | `32767c25ff3613139e54aab6d43502bf9477056494e7e45f476fabac0df3df8e` |
| `showcase/julius-caesar.mp4` (v0.5.0 Roman scroll + human-naturalized render) | 4,509,737 | `de6066ec965500eb9c5ca575bff9079ebe14dfdbcfca252243f248ddda0bad06` |

Verified with `npm run build`, `npm run typecheck`, `npm run design:check` (`valid: true`),
`npm run motions:check` (198 clips: 192 key-pose + 6 baselines),
`npm run motions:audit` (200/200 valid, 0 floor penetrations, 96.5% clean),
`npm run motions:improve-all` (96 specs upgraded via 12-video open-license human corpus;
overall naturalism 71.0 → 76.6, Gestures & emotions 74.3 → 82.2),
`npm run release:check` (`ready: true`), all 6 outside-checkout install/MCP/CLI
tests in `tests/release.test.ts` via
`STICKMAN_CANDIDATE_TARBALL=.release-local/0.5.0/vallahrich-stickman-mcp-0.5.0.tgz`,
and live GitHub Pages deployment featuring 191 interactive motion cards and freshly
rendered `open-source.mp4` and `julius-caesar.mp4` showcase films.

## Verified release: 0.5.1 (2026-12-07)

Prepared and verified in `.release-local/0.5.1/`:

| Artifact | Bytes | SHA-256 |
| --- | ---: | --- |
| `vallahrich-stickman-mcp-0.5.1.tgz` | 967,895 | `4eb922bc33d13719ea3fe0767b2086bed207806f303f96340c836763ab3c2f95` |
| `stickman-source-0.5.1.zip` | 9,001,525 | `863e9c324dda5aad0bad79630f2a498d7b511dc546eaafd1d0ab006df98b4a90` |
| `stickman-site-0.5.1.zip` | 75,142,869 | `b7845d4d289042f1878ea8b8a26eaa8810d54461b0cfba38889c9144f4091174` |
| `provenance.json` | 134,542 | `5f4e35321363cd0039085926a8ae22038907e18ae5f3d7c75dfbf9257c313f69` |
| `showcase/open-source.mp4` (dark-native v0.5.1 render, 1,775 frames) | 1,681,750 | `4e16cdd0e0644174569e0e731459c28212c5c35cc2e12163b6113f915696887e` |
| `showcase/julius-caesar.mp4` (dark-native v0.5.1 render, 1,795 frames) | 4,666,151 | `d3eafa3e6dcb19bc1dbec642ad6e838bd62d0e6aad835e8aed68e385de1dc341` |

Verified with `npm run build`, `npm run typecheck`, `npm run design:check` (`valid: true`),
`npm run motions:check` (198 clips: 192 key-pose + 6 baselines),
`npm run motions:audit` (200/200 valid, 0 floor penetrations, 99.5% clean),
`npm run release:check` (`ready: true`), full Vitest suite (**55 files / 712 tests passed**),
`node scripts/release/verify-candidate.mjs .release-local/0.5.1`
(`archiveChecksums: "passed"`, `siteFiles: 624`, `motions: 191`, `runtimeIds: 200`,
`nativePresentation: true`, `keyboardPreview: true`, `mobile: true`,
`noExternalRequests: true`, `errors: []`, `failed: []`), and all 6 outside-checkout
install/MCP/CLI tests in `tests/release.test.ts` via
`STICKMAN_CANDIDATE_TARBALL=.release-local/0.5.1/vallahrich-stickman-mcp-0.5.1.tgz`.

## Verified release: 0.5.2 (2026-12-07)

Prepared and verified in `.release-local/0.5.2/`:

| Artifact | Bytes | SHA-256 |
| --- | ---: | --- |
| `vallahrich-stickman-mcp-0.5.2.tgz` | 969,106 | `98048da9f0071bb6a1214850ae2d0133210974887de71ab5e0cb7f51f374a37d` |
| `stickman-source-0.5.2.zip` | 9,005,301 | `d0a7c11b3eeedeb6e1e83e5d5dd9c3da56c5ba0304feeaf791d1cef90dfe25ab` |
| `stickman-site-0.5.2.zip` | 75,385,855 | `1c3697517cb80c303200bb9d0860ea90596890ab41cd3720febfa13588383aa9` |
| `provenance.json` | 134,542 | `c9e6c10c351148bac70edd32c4074473b432418e918aee4d8941ef63f426493c` |
| `showcase/open-source.mp4` (dark-native v0.5.2 render, 1,775 frames) | 1,681,750 | `4e16cdd0e0644174569e0e731459c28212c5c35cc2e12163b6113f915696887e` |
| `showcase/julius-caesar.mp4` (dark-native v0.5.2 render, 1,795 frames) | 4,666,151 | `d3eafa3e6dcb19bc1dbec642ad6e838bd62d0e6aad835e8aed68e385de1dc341` |

Verified with `npm run build`, `npm run typecheck`, `npm run design:check` (`valid: true`),
`npm run release:check` (`ready: true`), full Vitest suite (**55 files / 712 tests passed**),
`node scripts/release/verify-candidate.mjs .release-local/0.5.2`
(`archiveChecksums: "passed"`, `siteFiles: 624`, `motions: 191`, `runtimeIds: 200`,
`nativePresentation: true`, `keyboardPreview: true`, `mobile: true`,
`noExternalRequests: true`, `errors: []`, `failed: []`), live Chromium Studio telemetry
(`0` camera jitter reversals across all 4 Interactive scenes), and all 6 outside-checkout
install/MCP/CLI tests in `tests/release.test.ts` via
`STICKMAN_CANDIDATE_TARBALL=.release-local/0.5.2/vallahrich-stickman-mcp-0.5.2.tgz`.

## Verified release: 0.5.3 (2026-12-28)

Prepared and verified in `.release-local/0.5.3/`:

| Artifact | Bytes | SHA-256 |
| --- | ---: | --- |
| `vallahrich-stickman-mcp-0.5.3.tgz` | 995,535 | `6ee3900486c1fd240973ad82176363ba1fdf5742631b24bd1a2bfef5429dadac` |
| `stickman-source-0.5.3.zip` | 9,428,462 | `fe4b95dd1dc43ba4a3f762fc4ebe8c32043834b4afd60290401a5ab1af848128` |
| `stickman-site-0.5.3.zip` | 76,484,447 | `6cbda89882dac584a94d86565a378302e24c93f349905ae8a37f86985a3d12fc` |
| `provenance.json` | 136,400 | `54bcdd7aabc21ad42192ecf9c1acdd4df9c77cce8cd579cbc7db8a6a93bc57ce` |
| `showcase/open-source.mp4` (1,775 frames) | 1,671,493 | `9523d5ed1e7f173319aa3c2f7cdab2bf972296c7e6eb6ff2d3453e0935edbcb4` |
| `showcase/julius-caesar.mp4` (1,795 frames) | 4,657,302 | `12af9d2dad4780399834600abf1c79c3fe043cb3c7c2e80765237d10dffbce0d` |

Verified with `npm run build`, `npm run typecheck`, `npm run design:check` (`valid: true`),
`npm run motions:check` (201 clips), `npm run release:check`, full Vitest suite
(**56 files / 767 tests passed**),
`node scripts/release/verify-candidate.mjs .release-local/0.5.3`
(`archiveChecksums: "passed"`, `siteFiles: 633`, `motions: 194`, `runtimeIds: 203`,
`noExternalRequests: true`, `errors: []`, `failed: []`), and all 6 outside-checkout
install/MCP/CLI tests in `tests/release.test.ts` via
`STICKMAN_CANDIDATE_TARBALL=.release-local/0.5.3/vallahrich-stickman-mcp-0.5.3.tgz`.

## Verified release: 0.5.4 (2026-12-28)

Prepared and verified in `.release-local/0.5.4/`:

| Artifact | Bytes | SHA-256 |
| --- | ---: | --- |
| `vallahrich-stickman-mcp-0.5.4.tgz` | 997,119 | `d376030910cb7b83e684447017f83ccfe305bad6472b6476414d7234437114f4` |
| `stickman-source-0.5.4.zip` | 9,438,258 | `c66377800c333480b38b799fbeebac5e35efddf1c29c25aa35ccb782657a7164` |
| `stickman-site-0.5.4.zip` | 82,249,005 | `4b6e2fd26b8ae3493eb8fe82984949e82c549d0a7f37d62517cd3929935ca98e` |
| `provenance.json` | 136,566 | `09bf622f8c4fa93125fef712301fdf246350a00ea01f25b6a3ad594be1c4706f` |

Verified with `npm run typecheck`, `npm run design:check`, `npm run motions:check`
(201 clips), `npm run release:check`, the Vitest suite (56 files / 770 tests; two
slow tests timed out under machine load and passed when rerun alone),
`node scripts/release/verify-candidate.mjs .release-local/0.5.4`
(`archiveChecksums: "passed"`, `siteFiles: 639`, `runtimeIds: 203`, five videos,
`errors: []`, `failed: []`), and all 6 install/MCP/CLI tests via
`STICKMAN_CANDIDATE_TARBALL=.release-local/0.5.4/vallahrich-stickman-mcp-0.5.4.tgz`.
Known issue: in the site browser suite, `open-laptop` hand contact measures
0.515 px against a 0.5 px limit.



