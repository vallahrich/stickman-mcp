// Full connected product. Exact names, not recursive copy of a checkout or dist.
export const sourceFiles = Object.freeze([
  "src/index.ts", "src/camera.ts", "src/callouts.ts", "src/catalog.ts", "src/choreograph.ts", "src/compiler.ts", "src/connect.ts", "src/critic.ts", "src/contract.ts",
  "src/contract-schema.ts", "src/deck-snippets.ts", "src/events.ts", "src/export.ts", "src/export-portable.ts",
  "src/mcp-app.ts", "src/mcp-http.ts", "src/motion-clips.ts", "src/motion-layers.ts", "src/motion-library.ts", "src/generated/motion-library.ts",
  "src/movie.ts", "src/playback.ts", "src/player-runtime.ts", "src/props.ts", "src/raster-worker.ts", "src/render.ts", "src/rig-kinematics.ts", "src/secondary-motion.ts", "src/stories.ts", "src/storyboard.ts", "src/cli.ts",
  "src/browser.ts", "src/room.ts", "src/keyboard.ts", "src/world-motion.ts", "src/chat-motions.ts", "src/film-templates.ts",
  "src/mcp.ts", "src/film.ts", "src/film-schema.ts", "src/motion-authoring.ts"
]);
export const runtimeScripts = Object.freeze([
  "scripts/film/api.mjs", "scripts/film/runtime.mjs", "scripts/film/joins.mjs", "scripts/film/overlays.mjs",
  "scripts/motions/authoring.mjs", "scripts/motions/keypose.mjs", "scripts/motions/review-renderer.mjs",
  "scripts/site/catalogue.mjs", "scripts/site/performance.mjs", "scripts/site/story-films.mjs"
]);
export const siteInputs = Object.freeze([
  "scripts/site/build.mjs", "scripts/site/discovery.mjs", "scripts/site/blueprint-section.mjs", "scripts/site/studio-section.mjs", "scripts/site/stories.mjs", "scripts/site/showcase-section.mjs",
  "scripts/site/retired-presentations.mjs", "scripts/site/template-films.mjs", "scripts/release/native-showcase.mjs",
  "site/index.html", "site/styles.css", "site/catalogue.js", "site/app.js", "site/scene-player.html",
  "docs/mcp-setup.md", "docs/agent-integration.md", "docs/showcase-sources.md"
]);
const motionIds = `accept-award agree-shrug alert-siren applaud-seated arms-crossed balance basketball-shot beckon bow
calm-breathe carry-heavy catch celebrate-jump check-list check-phone check-watch cheer clap
climb-down climb-ladder climb-ledge close-presentation code-review coffee-sip compare-balance confused-tilt connect-nodes
count-123 crawl crouch dab dance debate-point debug-trace deep-library-bow deploy-switch dodge
drag-object drag-window drink-cup drive-wheel enter-door exhausted-lean exit-door eyeroll-shrug facepalm
fall-get-up firefight-extinguish fist-bump fist-pump flip-chart frame-callout frustrated-pc get-up greet-bow
hammer-build hand-over hands-on-hips handshake hang-swing head-shake high-five hold-sign hop
hurdle idea idle inspect-magnifier interview-sit introduce-partner jog jump kick
kick-ball kneel-down kneel-library-transition kneel-up knock-door laser-pointer laugh-hard lie-down lift-carry
lightbulb-snap listen-nod lock-shield log-tail long-jump look-around march-shield merge-branch mic-drop
mind-blown monitor-wall moonwalk nervous-fidget nod note-take-standing open-arms-welcome open-book open-door open-laptop
open-umbrella panic-run pass-baton pass-clipboard phone-call pick-up pipeline-flow plant-flag plug-cable
podium-speak point point-partner point-up-left point-up-right present present-card press-button proclaim-scroll
proud-chest pull pull-banner pull-banner-bottom pull-banner-left pull-banner-right pull-banner-top pull-lever punch
push push-walk put-down rack-server rage-type raise-flag read-book reveal reveal-curtain ring-bell
roll row-boat run run-start sad-slump salute scan-qr scratch-head seated-idle
server-restart shocked-step-back shoulder-tap show-chart shrug sidestep sigh-relief sit-down sit-floor
skip sneak stairs-down stairs-up stand-up static-pose step-forward-cue step-up sticky-note
stop stop-hand stretch-yawn surprised swap-drive sweat-wipe sweep-broom swipe-next tablet-tap
tap-element team-huddle think throw throw-ball thumbs-up timeline-sweep tiptoe toast
trip triumph-pose turn-90 turn-around type-at-desk underline-board unlock-vault vault video-call
walk walk-backwards walk-off walk-on walk-start walk-stop walk-turn wave wave-both
whisper whiteboard-erase write-board write-notes write-scroll zoom-chart`.split(/\s+/);
export const motionFiles = Object.freeze(motionIds.map(id => `motions/specs/${id}.json`));
// These older original key-pose records predate the dataset field. Exact names,
// not a blanket assumption that any source-less file is original.
export const authoredLegacyIds = Object.freeze(`climb-down dance drag-object drag-window frustrated-pc
hand-over hold-sign idea present-card pull-banner-bottom pull-banner-left pull-banner-right pull-banner-top
pull-banner push-walk rack-server reveal roll seated-idle surprised swipe-next tap-element type-at-desk
walk-stop write-board write-notes`.split(/\s+/));
export const licenseFiles = Object.freeze(["LICENSE", "NOTICE", "docs/rights.md"]);
export const supportFiles = Object.freeze([
  "DESIGN.md", "scripts/design/lint.mjs",
  "llms.txt", "server.json", "CITATION.cff", "docs/hero-banner.svg",
  "motions/poses/poses.json", "motions/templates/human-reference.json", "motions/review-props.json", "motions/props-catalog.json", "motions/join-matrix.json",
  "docs/motion-catalog-plan.md", "docs/motion-catalog-v050.md", "examples/wave.json", "examples/v2-presentation-story.json",
  "examples/v2-two-actors-collab.json", "examples/v2-sports-addons.json",
  "examples/v3-incident-warroom-movie.json", "examples/v3-handoff-and-stairs.json",
  "examples/v4-living-motion-showcase.json",
  "examples/films/team-handoff.json", "examples/films/bridge-demo.json",
  "scripts/release/README.md", "tsconfig.json", "package.json"
]);
export const buildToolFiles = Object.freeze([
  "scripts/release/policy.mjs", "scripts/release/prepare.mjs",
  "scripts/release/zip.mjs", "scripts/release/pack-guard.mjs"
]);
export const inputFiles = Object.freeze([...sourceFiles, ...runtimeScripts, ...siteInputs,
  ...motionFiles, ...licenseFiles, ...supportFiles, ...buildToolFiles]);
export const scope = "connected-mcp-library-cli-and-offline-demos";
export const inventory = Object.freeze([
  { component: "Engine, authored poses/specs and vector props", license: "MIT", evidence: "LICENSE" },
  { component: "CMU-derived compact motion data", license: "CMU permission with dataset-resale restriction (not MIT)",
    evidence: "docs/rights.md; NOTICE; https://mocap.cs.cmu.edu/; https://mocap.cs.cmu.edu/faqs.php", accessed: "2026-10-09" },
  { component: "Bruce Hahne BVH conversion, via una-dinosauria mirror", license: "No additional conversion restrictions; current CMU dataset-resale restriction retained",
    evidence: "docs/rights.md; https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/master/READMEFIRST.txt", accessed: "2026-10-09" }
]);
// Preparation and publication are different states. These do NOT prevent private inspection.
export const blockers = Object.freeze([
  "Owner final-file content/ownership review and artifact-hash sign-off remain required.",
  "Owner must approve publication destination and the actual public upload; no publication is authorized."
]);
