#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import {
  DECK_EMBED_TARGETS,
  FRAMEWORK_TARGETS,
  MCP_CLIENT_TARGETS,
  MCP_TRANSPORT_MODES,
  actionCatalog,
  animationSchema,
  animationSchemaV2,
  choreographAnimation,
  compileAnimation,
  composeMovie,
  describeAction,
  enhanceAnimationSpec,
  evaluateAnimationQuality,
  exportAnimation,
  formatDoctorReport,
  generateDeckEmbed,
  generateFrameworkEmbed,
  generateMcpClientConfig,
  inferExportFormatFromPath,
  isCompiledMovie,
  isDeckEmbedTarget,
  isFrameworkTarget,
  isMcpClientTarget,
  isMcpTransportMode,
  movieSchema,
  queryActionCatalog,
  renderArtifact,
  renderCritiqueSheetSvg,
  renderMovieStoryboardSvg,
  renderStoryboardSvg,
  runDoctor,
  type ActionCatalogFilter,
  type AnimationSpec,
  type AnimationSpecV2,
  type ExportFormat,
  type LivingMotionPreset,
  type McpTransportMode,
  type MovieSpecInput,
  type PlaybackMode,
  type RenderStyle,
  type StoryboardTheme,
  type TransitionMode
} from "./index.js";
import {
  analyzeProgramOrMovieStoryboard,
  compileAnyAnimation,
  compileOrComposeInput,
  isMovieInput,
  isUnversionedInput,
  summarizeChoreography,
  validateAnyAnimation
} from "./movie.js";
import { startMcp } from "./mcp.js";

const BOOLEAN_FLAGS = new Set([
  "lint-only",
  "blueprint",
  "json",
  "critique",
  "controls",
  "scroll-scrub",
  "transparent",
  "motion-accents",
  "no-critic-fixes",
  "pretty"
]);
const POSITIONAL_COMMANDS = new Set(["connect", "init", "enhance", "export"]);
type PreviewFormat = "svg-frame" | "svg" | "html" | "storyboard-svg";
const PREVIEW_FORMATS: readonly PreviewFormat[] = ["svg-frame", "svg", "html", "storyboard-svg"];
const EXPORT_FORMATS: readonly ExportFormat[] = [
  "svg-frame",
  "svg",
  "html",
  "storyboard-svg",
  "gif",
  "mp4",
  "webm",
  "lottie",
  "spritesheet-svg",
  "motion-json"
];
const LIVING_MOTION_PRESETS: readonly LivingMotionPreset[] = [
  "none",
  "subtle",
  "expressive",
  "snappy",
  "cartoon"
];
const TRANSITION_MODES: readonly TransitionMode[] = [
  "linear",
  "smooth",
  "contact-matched",
  "snappy"
];

function parseArgs(args: string[]): {
  command: string;
  positionals: string[];
  values: Map<string, string>;
  flags: Set<string>;
  falseFlags: Set<string>;
} {
  const [command = "help", ...rest] = args;
  const positionals: string[] = [];
  const values = new Map<string, string>();
  const flags = new Set<string>();
  const falseFlags = new Set<string>();
  const allowPositionals = POSITIONAL_COMMANDS.has(command);

  for (let i = 0; i < rest.length; i++) {
    const item = rest[i]!;
    if (!item.startsWith("--")) {
      if (allowPositionals && positionals.length === 0) {
        positionals.push(item);
        continue;
      }
      throw new Error(`Unexpected argument "${item}".`);
    }
    const key = item.slice(2);
    if (values.has(key) || flags.has(key) || falseFlags.has(key)) {
      throw new Error(`Option --${key} may only be supplied once.`);
    }
    if (BOOLEAN_FLAGS.has(key)) {
      const next = rest[i + 1];
      if (next === "true" || next === "false") {
        if (next === "true") flags.add(key);
        else falseFlags.add(key);
        i++;
      } else {
        flags.add(key);
      }
      continue;
    }
    const value = rest[i + 1];
    if (value === undefined || value.startsWith("--")) throw new Error(`Option --${key} needs a value.`);
    values.set(key, value);
    i++;
  }
  return { command, positionals, values, flags, falseFlags };
}

function required(values: Map<string, string>, key: string): string {
  const value = values.get(key);
  if (!value) throw new Error(`Missing required option --${key}.`);
  return value;
}

function parseIntOption(values: Map<string, string>, key: string, min: number, max: number): number | undefined {
  if (!values.has(key)) return undefined;
  const raw = Number(values.get(key));
  if (!Number.isInteger(raw) || raw < min || raw > max) {
    throw new Error(`--${key} must be an integer from ${min} to ${max}.`);
  }
  return raw;
}

function parseStoryboardTheme(values: Map<string, string>, flags: Set<string>): StoryboardTheme | undefined {
  const rawTheme = values.get("theme");
  if (rawTheme !== undefined && rawTheme !== "default" && rawTheme !== "blueprint") {
    throw new Error('Storyboard --theme must be "default" or "blueprint".');
  }
  if (flags.has("blueprint") && rawTheme === "default") {
    throw new Error("Cannot combine --blueprint with --theme default.");
  }
  if (flags.has("blueprint")) return "blueprint";
  return rawTheme as StoryboardTheme | undefined;
}

function parseRenderStyle(values: Map<string, string>, flags: Set<string>): RenderStyle | undefined {
  const rawStyle = values.get("style");
  if (rawStyle !== undefined && rawStyle !== "default" && rawStyle !== "blueprint") {
    throw new Error('Render --style must be "default" or "blueprint".');
  }
  if (flags.has("blueprint") && rawStyle === "default") {
    throw new Error("Cannot combine --blueprint with --style default.");
  }
  const rawTheme = values.get("theme");
  if (rawStyle !== undefined && rawTheme !== undefined && rawStyle !== rawTheme) {
    throw new Error(`Cannot combine --style ${rawStyle} with --theme ${rawTheme}.`);
  }
  if (flags.has("blueprint")) return "blueprint";
  return rawStyle as RenderStyle | undefined;
}

async function loadSpec(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as unknown;
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error(`Invalid JSON in ${file}: ${error.message}`);
    throw error;
  }
}

function printHelp(): void {
  console.log(`stickman - deterministic 2D animation toolkit

Commands:
  discover [--category CAT] [--tag TAG] [--prop PROP] [--kind loop|oneshot|hold] [--travel travel|in-place] [--search TEXT]
  describe --id idea|idea@1.1.0    Describe one action and its bindings
  schema [--version v1|v2|movie-v1] Print the strict JSON Schema (default v1)
  validate --input scene.json      Validate v1, v2, choreography, or movie/v1 scene
  compile --input scene.json       Compile a canonical program or movie as JSON
  choreograph --input scene.json   Auto-choreograph a v2 scene to JSON
  enhance <input.json> [--out output.json] [--living-motion subtle|expressive|snappy|cartoon] [--transition-mode smooth|contact-matched|snappy] [--motion-accents] [--no-critic-fixes] [--json]
                                   Upgrade a spec with v0.4 Living Motion & critic-driven fixes
  movie --input movie.json [--critique]
                                   Compose a stickman.movie/v1 document (optional quality report)
  critique --input scene.json [--json] [--blueprint] [--theme default|blueprint] [--columns N] [--max-panels N]
                                   Run 6-axis perceptual critique (JSON report or annotated SVG sheet)
  embed --input scene.json --target reveal|slidev|marp|html|pptx-notes [--controls] [--scroll-scrub] [--blueprint] [--title TEXT] [--asset-path PATH]
                                   Generate a slide-deck or HTML embed snippet
  connect <target> [--transport stdio|http] [--root DIR] [--port N] [--url URL] [--auth-token-env VAR] [--framework react|vue|svelte|nextjs|vanilla|web-component|lottie-react|css-sprite] [--json]
                                   Generate copy-paste MCP client config or framework embed (alias: init)
  doctor [--root DIR] [--json]     Check Node.js, optional raster/video tools, and MCP transport readiness
  mcp [--http] [--host HOST] [--port N] [--path /mcp] [--root DIR] [--allow-root DIR] [--cors ORIGIN] [--auth-token TOKEN] [--stateless]
                                   Launch the Stickman MCP server (stdio or Streamable HTTP)
  storyboard --input scene.json [--columns N] [--max-panels N] [--mode normal|reduced|static] [--theme default|blueprint] [--blueprint] [--lint-only]
  preview --input scene.json [--time MS] [--mode normal|reduced|static] [--style default|blueprint] [--blueprint] [--format svg-frame|svg|html|storyboard-svg]
  export [scene.json] [--input scene.json] --root DIR --output FILE [--format svg-frame|svg|html|storyboard-svg|gif|mp4|webm|lottie|spritesheet-svg|motion-json] [--style default|blueprint] [--blueprint] [--transparent] [--columns N] [--max-frames N] [--precision N] [--background COLOR|none] [--name TEXT]

All export paths are relative to --root. Existing files and paths escaping that root are rejected.
Format may be omitted when --output uses a recognized extension (.lottie.json, .spritesheet.svg, .motion.json, .svg, .html, .gif, .mp4, .webm).
`);
}

function resolveInputPath(positionals: string[], values: Map<string, string>): string {
  const fromFlag = values.get("input");
  const fromPositional = positionals[0];
  if (fromFlag && fromPositional) {
    throw new Error("Specify either a positional input file or --input, not both.");
  }
  const input = fromFlag ?? fromPositional;
  if (!input) throw new Error("Missing required input file (pass <input.json> or --input <file>).");
  return input;
}

export async function runCli(argv: string[] = process.argv.slice(2)): Promise<number> {
  if (argv[0] === "mcp") {
    await startMcp(argv.slice(1));
    return 0;
  }

  const { command, positionals, values, flags, falseFlags } = parseArgs(argv);
  if (command === "help" || command === "--help" || command === "-h") {
    printHelp();
    return 0;
  }
  if (command === "connect" || command === "init") {
    const frameworkFlag = values.get("framework");
    const targetArg = values.get("target") ?? positionals[0];
    if (values.has("target") && positionals[0]) {
      throw new Error("Specify either a positional <target> or --target, not both.");
    }

    if (frameworkFlag !== undefined || (targetArg !== undefined && isFrameworkTarget(targetArg))) {
      const framework = frameworkFlag ?? targetArg;
      if (frameworkFlag !== undefined && targetArg !== undefined && frameworkFlag !== targetArg) {
        throw new Error(`Conflicting framework target: positional "${targetArg}" vs --framework "${frameworkFlag}".`);
      }
      if (!isFrameworkTarget(framework)) {
        throw new Error(
          `Unsupported framework target "${String(framework)}". Expected one of: ${FRAMEWORK_TARGETS.join(", ")}.`
        );
      }
      const width = parseIntOption(values, "width", 16, 7680);
      const height = parseIntOption(values, "height", 16, 4320);
      const animationName = values.get("name");
      const generated = generateFrameworkEmbed({
        framework,
        ...(animationName !== undefined ? { animationName } : {}),
        ...(width !== undefined ? { width } : {}),
        ...(height !== undefined ? { height } : {})
      });
      if (flags.has("json")) {
        console.log(JSON.stringify(generated, null, 2));
        return 0;
      }
      const lines = [
        `Framework: ${generated.framework} (${generated.filenameHint})`,
        `Install: ${generated.installHint}`,
        "",
        generated.code
      ];
      if (generated.notes.length > 0) {
        lines.push("", "Notes:", ...generated.notes.map((n) => `- ${n}`));
      }
      console.log(lines.join("\n"));
      return 0;
    }

    if (!targetArg) {
      throw new Error(
        `Missing required <target>. MCP clients: ${MCP_CLIENT_TARGETS.join(", ")}. Frameworks: ${FRAMEWORK_TARGETS.join(", ")}.`
      );
    }
    if (!isMcpClientTarget(targetArg)) {
      throw new Error(
        `Unsupported connect target "${targetArg}". MCP clients: ${MCP_CLIENT_TARGETS.join(", ")}. Frameworks: ${FRAMEWORK_TARGETS.join(", ")}.`
      );
    }
    const rawTransport = values.get("transport");
    if (rawTransport !== undefined && !isMcpTransportMode(rawTransport)) {
      throw new Error(`--transport must be one of: ${MCP_TRANSPORT_MODES.join(", ")}.`);
    }
    const port = parseIntOption(values, "port", 1, 65535);
    const rootDir = values.get("root");
    const url = values.get("url");
    const authTokenEnv = values.get("auth-token-env");
    const commandOption = values.get("command");
    const serverName = values.get("server-name");
    const generated = generateMcpClientConfig({
      target: targetArg,
      ...(rawTransport !== undefined ? { transport: rawTransport as McpTransportMode } : {}),
      ...(rootDir !== undefined ? { rootDir } : {}),
      ...(commandOption !== undefined ? { command: commandOption } : {}),
      ...(url !== undefined ? { url } : {}),
      ...(port !== undefined ? { port } : {}),
      ...(authTokenEnv !== undefined ? { authTokenEnv } : {}),
      ...(serverName !== undefined ? { serverName } : {})
    });
    if (flags.has("json")) {
      console.log(JSON.stringify(generated, null, 2));
      return 0;
    }
    const lines = [
      `Target: ${generated.target} (${generated.transport})`,
      `Config: ${generated.configPathHint}`,
      "",
      generated.content
    ];
    if (generated.instructions.length > 0) {
      lines.push(
        "",
        "Instructions:",
        ...generated.instructions.map((step, idx) => `${idx + 1}. ${step}`)
      );
    }
    if (generated.notes.length > 0) {
      lines.push("", "Notes:", ...generated.notes.map((n) => `- ${n}`));
    }
    console.log(lines.join("\n"));
    return 0;
  }
  if (command === "doctor") {
    const rootDir = values.get("root");
    const report = await runDoctor(rootDir !== undefined ? { rootDir } : undefined);
    if (flags.has("json")) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(formatDoctorReport(report));
    }
    return report.ok ? 0 : 1;
  }
  if (command === "enhance") {
    const inputPath = resolveInputPath(positionals, values);
    const loaded = await loadSpec(inputPath);
    if (isMovieInput(loaded)) {
      throw new Error("stickman enhance supports stickman.animation/v1, stickman.animation/v2, and v2 choreography specs (not movie/v1 documents).");
    }

    let normalizedSpec: AnimationSpec | AnimationSpecV2;
    if (isUnversionedInput(loaded)) {
      const choreographed = choreographAnimation(loaded);
      if (!choreographed.valid || !choreographed.spec) {
        console.error(JSON.stringify(choreographed.diagnostics, null, 2));
        return 1;
      }
      normalizedSpec = choreographed.spec;
    } else {
      const compiledBefore = compileAnimation(loaded);
      if (!compiledBefore.valid || !compiledBefore.program) {
        console.error(JSON.stringify(compiledBefore.diagnostics, null, 2));
        return 1;
      }
      normalizedSpec = compiledBefore.program.spec;
    }

    const rawLiving = values.get("living-motion");
    if (rawLiving !== undefined && !(LIVING_MOTION_PRESETS as readonly string[]).includes(rawLiving)) {
      throw new Error(`--living-motion must be one of: ${LIVING_MOTION_PRESETS.join(", ")}.`);
    }
    const rawTransition = values.get("transition-mode");
    if (rawTransition !== undefined && !(TRANSITION_MODES as readonly string[]).includes(rawTransition)) {
      throw new Error(`--transition-mode must be one of: ${TRANSITION_MODES.join(", ")}.`);
    }
    const motionAccents = flags.has("motion-accents")
      ? true
      : falseFlags.has("motion-accents")
        ? false
        : undefined;
    const applyCriticFixes = flags.has("no-critic-fixes") ? false : true;

    const enhanced = enhanceAnimationSpec(normalizedSpec, {
      ...(rawLiving !== undefined ? { livingMotion: rawLiving as LivingMotionPreset } : {}),
      ...(rawTransition !== undefined ? { transitionMode: rawTransition as TransitionMode } : {}),
      ...(motionAccents !== undefined ? { motionAccents } : {}),
      applyCriticFixes
    });

    const outPath = values.get("out") ?? values.get("output");
    if (values.has("out") && values.has("output")) {
      throw new Error("Specify either --out or --output, not both.");
    }
    const serializedSpec = `${JSON.stringify(enhanced.spec, null, 2)}\n`;
    if (outPath !== undefined) {
      await writeFile(outPath, serializedSpec, "utf8");
    }

    const summary =
      enhanced.changes.length > 0
        ? `Enhanced animation with ${enhanced.changes.length} upgrade(s): score ${enhanced.beforeScore.toFixed(2)} -> ${enhanced.afterScore.toFixed(2)}, issues ${enhanced.beforeIssues} -> ${enhanced.afterIssues}.`
        : `Animation already meets v0.4 settings (score ${enhanced.afterScore.toFixed(2)}, ${enhanced.afterIssues} issue(s)).`;

    if (flags.has("json")) {
      console.log(
        JSON.stringify(
          {
            valid: true,
            ...(outPath !== undefined ? { outputPath: outPath } : {}),
            spec: enhanced.spec,
            changes: enhanced.changes,
            beforeScore: enhanced.beforeScore,
            afterScore: enhanced.afterScore,
            beforeIssues: enhanced.beforeIssues,
            afterIssues: enhanced.afterIssues,
            beforeCritique: enhanced.beforeCritique,
            afterCritique: enhanced.afterCritique,
            summary
          },
          null,
          2
        )
      );
      return 0;
    }

    if (outPath !== undefined) {
      console.log(summary);
      for (const change of enhanced.changes) {
        console.log(`  - ${change}`);
      }
      console.log(`Wrote upgraded spec to ${outPath}`);
    } else {
      process.stdout.write(serializedSpec);
      console.error(summary);
      for (const change of enhanced.changes) {
        console.error(`  - ${change}`);
      }
    }
    return 0;
  }
  if (command === "discover") {
    const filter: ActionCatalogFilter = {
      ...(values.has("category") ? { category: values.get("category")! } : {}),
      ...(values.has("tag") ? { tag: values.get("tag")! } : {}),
      ...(values.has("prop") ? { prop: values.get("prop")! } : {}),
      ...(values.has("kind") ? { kind: values.get("kind")! } : {}),
      ...(values.has("travel") ? { travel: values.get("travel")! } : {}),
      ...(values.has("search") ? { search: values.get("search")! } : {})
    };
    console.log(JSON.stringify(queryActionCatalog(filter), null, 2));
    return 0;
  }
  if (command === "describe") {
    const item = describeAction(required(values, "id"));
    if (!item) throw new Error(`Unknown action ID. Supported IDs: ${actionCatalog.map((a) => a.id).join(", ")}.`);
    console.log(JSON.stringify(item, null, 2));
    return 0;
  }
  if (command === "schema") {
    const version = values.get("version") ?? "v1";
    if (version !== "v1" && version !== "v2" && version !== "movie-v1") {
      throw new Error('Schema --version must be "v1", "v2", or "movie-v1".');
    }
    const schemaDoc =
      version === "movie-v1"
        ? movieSchema
        : version === "v2"
          ? animationSchemaV2
          : animationSchema;
    console.log(JSON.stringify(schemaDoc, null, 2));
    return 0;
  }
  if (command === "validate") {
    const result = validateAnyAnimation(await loadSpec(required(values, "input")));
    console.log(JSON.stringify(result, null, 2));
    return result.valid ? 0 : 1;
  }
  if (command === "compile") {
    const loaded = await loadSpec(required(values, "input"));
    if (isMovieInput(loaded)) {
      const composed = composeMovie(loaded);
      if (!composed.valid || !composed.movie) {
        console.log(JSON.stringify({ valid: false, diagnostics: composed.diagnostics }, null, 2));
        return 1;
      }
      console.log(JSON.stringify({ valid: true, diagnostics: [], program: composed.movie }, null, 2));
      return 0;
    }
    const result = compileAnyAnimation(loaded);
    console.log(JSON.stringify(result, null, 2));
    return result.valid ? 0 : 1;
  }
  if (command === "choreograph") {
    const res = choreographAnimation(await loadSpec(required(values, "input")));
    if (!res.valid || !res.program || !res.spec) {
      console.log(JSON.stringify({ valid: false, diagnostics: res.diagnostics }, null, 2));
      return 1;
    }
    console.log(
      JSON.stringify(
        {
          valid: true,
          diagnostics: res.diagnostics,
          spec: res.spec,
          events: res.program.events ?? [],
          summary: summarizeChoreography(res.program)
        },
        null,
        2
      )
    );
    return 0;
  }
  if (command === "movie") {
    const composed = composeMovie((await loadSpec(required(values, "input"))) as MovieSpecInput);
    if (!composed.valid || !composed.movie) {
      console.log(JSON.stringify({ valid: false, diagnostics: composed.diagnostics }, null, 2));
      return 1;
    }
    const movie = composed.movie;
    const report = flags.has("critique") ? evaluateAnimationQuality(movie) : undefined;
    console.log(
      JSON.stringify(
        {
          valid: true,
          diagnostics: [],
          spec: movie.spec,
          durationMs: movie.durationMs,
          sceneCount: movie.scenes.length,
          scenes: movie.scenes.map((scene) => ({
            id: scene.id,
            index: scene.index,
            ...(scene.title !== undefined ? { title: scene.title } : {}),
            ...(scene.caption !== undefined ? { caption: scene.caption } : {}),
            backdrop: scene.backdrop,
            transition: scene.transition,
            startMs: scene.startMs,
            endMs: scene.endMs,
            durationMs: scene.durationMs,
            trimmedIdleMs: scene.trimmedIdleMs
          })),
          events: movie.events,
          ...(report !== undefined ? { report } : {})
        },
        null,
        2
      )
    );
    return 0;
  }
  if (command === "critique") {
    const resolvedInput = compileOrComposeInput(await loadSpec(required(values, "input")));
    if (!resolvedInput.valid) {
      console.error(JSON.stringify(resolvedInput.diagnostics, null, 2));
      return 1;
    }
    const columns = parseIntOption(values, "columns", 1, 8);
    const maxPanels = parseIntOption(values, "max-panels", 2, 16);
    const theme = parseStoryboardTheme(values, flags) ?? "default";
    const report = evaluateAnimationQuality(resolvedInput.target);
    if (flags.has("json")) {
      console.log(JSON.stringify(report, null, 2));
      return 0;
    }
    process.stdout.write(
      renderCritiqueSheetSvg(resolvedInput.target, report, {
        ...(columns !== undefined ? { columns } : {}),
        ...(maxPanels !== undefined ? { maxPanels } : {}),
        theme
      })
    );
    return 0;
  }
  if (command === "embed") {
    const resolvedInput = compileOrComposeInput(await loadSpec(required(values, "input")));
    if (!resolvedInput.valid) {
      console.error(JSON.stringify(resolvedInput.diagnostics, null, 2));
      return 1;
    }
    const target = required(values, "target");
    if (!isDeckEmbedTarget(target)) {
      throw new Error(`Embed --target must be one of: ${DECK_EMBED_TARGETS.join(", ")}.`);
    }
    const title = values.get("title");
    const assetPath = values.get("asset-path");
    const controls = flags.has("controls") ? true : undefined;
    const scrollScrub = flags.has("scroll-scrub") ? true : undefined;
    const blueprint = flags.has("blueprint") ? true : undefined;
    process.stdout.write(
      generateDeckEmbed(resolvedInput.target, target, {
        ...(title !== undefined ? { title } : {}),
        ...(assetPath !== undefined ? { assetPath } : {}),
        ...(controls !== undefined ? { controls } : {}),
        ...(scrollScrub !== undefined ? { scrollScrub } : {}),
        ...(blueprint !== undefined ? { blueprint } : {})
      })
    );
    return 0;
  }
  if (command === "storyboard") {
    const resolvedInput = compileOrComposeInput(await loadSpec(required(values, "input")));
    if (!resolvedInput.valid) {
      console.error(JSON.stringify(resolvedInput.diagnostics, null, 2));
      return 1;
    }
    const columns = parseIntOption(values, "columns", 1, 8);
    const maxPanels = parseIntOption(values, "max-panels", 2, 16);
    const mode = (values.get("mode") ?? "normal") as PlaybackMode;
    if (!["normal", "reduced", "static"].includes(mode)) throw new Error("Mode must be normal, reduced, or static.");
    const theme = parseStoryboardTheme(values, flags) ?? "default";
    if (flags.has("lint-only")) {
      console.log(JSON.stringify(analyzeProgramOrMovieStoryboard(resolvedInput.target), null, 2));
      return 0;
    }
    const sbOptions = {
      ...(columns !== undefined ? { columns } : {}),
      ...(maxPanels !== undefined ? { maxPanels } : {}),
      mode,
      theme
    };
    process.stdout.write(
      isCompiledMovie(resolvedInput.target)
        ? renderMovieStoryboardSvg(resolvedInput.target, sbOptions)
        : renderStoryboardSvg(resolvedInput.target, sbOptions)
    );
    return 0;
  }
  if (command === "preview") {
    const resolvedInput = compileOrComposeInput(await loadSpec(required(values, "input")));
    if (!resolvedInput.valid) {
      console.error(JSON.stringify(resolvedInput.diagnostics, null, 2));
      return 1;
    }
    const format = (values.get("format") ?? "svg") as PreviewFormat;
    if (!(PREVIEW_FORMATS as readonly string[]).includes(format)) {
      throw new Error("Preview format must be svg-frame, svg, html, or storyboard-svg.");
    }
    const mode = values.has("mode") ? (values.get("mode") as PlaybackMode) : undefined;
    if (mode !== undefined && !["normal", "reduced", "static"].includes(mode)) {
      throw new Error("Mode must be normal, reduced, or static.");
    }
    const timeMs = values.has("time") ? Number(values.get("time")) : undefined;
    if (timeMs !== undefined && !Number.isFinite(timeMs)) throw new Error("--time must be a finite number of milliseconds.");
    const columns = parseIntOption(values, "columns", 1, 8);
    const maxPanels = parseIntOption(values, "max-panels", 2, 16);
    const theme = parseStoryboardTheme(values, flags);
    const style = parseRenderStyle(values, flags);
    process.stdout.write(
      renderArtifact(resolvedInput.target, format, {
        ...(timeMs !== undefined ? { timeMs } : {}),
        ...(mode !== undefined ? { mode } : {}),
        ...(style !== undefined ? { style } : {}),
        ...(columns !== undefined ? { columns } : {}),
        ...(maxPanels !== undefined ? { maxPanels } : {}),
        ...(theme !== undefined ? { theme } : {})
      })
    );
    return 0;
  }
  if (command === "export") {
    const inputPath = resolveInputPath(positionals, values);
    const resolvedInput = compileOrComposeInput(await loadSpec(inputPath));
    if (!resolvedInput.valid) {
      console.error(JSON.stringify(resolvedInput.diagnostics, null, 2));
      return 1;
    }
    const output = required(values, "output");
    const explicitFormat = values.get("format");
    let format: ExportFormat;
    if (explicitFormat !== undefined) {
      if (!(EXPORT_FORMATS as readonly string[]).includes(explicitFormat)) {
        throw new Error(
          `Format must be one of: ${EXPORT_FORMATS.join(", ")}.`
        );
      }
      format = explicitFormat as ExportFormat;
    } else {
      const inferred = inferExportFormatFromPath(output);
      if (!inferred) {
        throw new Error(
          `Missing --format and could not infer format from "${output}". Provide --format (${EXPORT_FORMATS.join(", ")}) or use a recognized extension (.lottie.json, .spritesheet.svg, .motion.json, .svg, .html, .gif, .mp4, .webm).`
        );
      }
      format = inferred;
    }
    const mode = values.has("mode") ? (values.get("mode") as PlaybackMode) : undefined;
    if (mode !== undefined && !["normal", "reduced", "static"].includes(mode)) {
      throw new Error("Mode must be normal, reduced, or static.");
    }
    const timeMs = values.has("time") ? Number(values.get("time")) : undefined;
    if (timeMs !== undefined && !Number.isFinite(timeMs)) throw new Error("--time must be a finite number of milliseconds.");
    const columns = parseIntOption(values, "columns", 1, format === "spritesheet-svg" ? 120 : 8);
    const maxPanels = parseIntOption(values, "max-panels", 2, 16);
    const maxFrames = parseIntOption(values, "max-frames", 1, 10000);
    const precision = parseIntOption(values, "precision", 0, 6);
    const fps = parseIntOption(values, "fps", 1, 120);
    const width = parseIntOption(values, "width", 16, 7680);
    const height = parseIntOption(values, "height", 16, 4320);
    const rawBg = values.get("background");
    const background =
      rawBg === undefined ? undefined : rawBg.trim().toLowerCase() === "none" || rawBg.trim().toLowerCase() === "null" ? null : rawBg;
    const exportName = values.get("name");
    const pretty = flags.has("pretty") ? true : falseFlags.has("pretty") ? false : undefined;
    const theme = parseStoryboardTheme(values, flags);
    const style = parseRenderStyle(values, flags);
    const transparent = flags.has("transparent") ? true : undefined;
    const outcome = await exportAnimation(resolvedInput.target, required(values, "root"), output, format, {
      ...(timeMs !== undefined ? { timeMs } : {}),
      ...(mode !== undefined ? { mode } : {}),
      ...(style !== undefined ? { style } : {}),
      ...(transparent !== undefined ? { transparent } : {}),
      ...(columns !== undefined ? { columns } : {}),
      ...(maxPanels !== undefined ? { maxPanels } : {}),
      ...(maxFrames !== undefined ? { maxFrames } : {}),
      ...(precision !== undefined ? { precision } : {}),
      ...(fps !== undefined ? { fps } : {}),
      ...(width !== undefined ? { width } : {}),
      ...(height !== undefined ? { height } : {}),
      ...(background !== undefined ? { background } : {}),
      ...(exportName !== undefined ? { name: exportName } : {}),
      ...(pretty !== undefined ? { pretty } : {}),
      ...(theme !== undefined ? { theme } : {})
    });
    console.log(JSON.stringify(outcome, null, 2));
    return 0;
  }
  throw new Error(`Unknown command "${command}". Run "stickman help" for supported commands.`);
}

function isDirectCliInvocation(): boolean {
  if (!process.argv[1]) return false;
  try {
    return import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
  } catch {
    return import.meta.url === pathToFileURL(process.argv[1]).href;
  }
}

if (isDirectCliInvocation()) {
  runCli().then((code) => { process.exitCode = code; }).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
