const catalogue = JSON.parse(document.getElementById("catalogueData").textContent);
const $ = id => document.getElementById(id);
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
function currentTheme() {
  return document.documentElement.getAttribute("data-theme") || "light";
}
let activePreview = null;
let dialogVariants = [];
const motionMode = $("motionMode");
function effectiveMotionMode() {
  return motionMode.value === "auto" ? (reducedMotion.matches ? "reduced" : "normal") : motionMode.value;
}
function stopPreview() {
  activePreview?.remove();
  activePreview = null;
}
function previewUrl(motion, hover = false) {
  const mode = effectiveMotionMode();
  const query = new URLSearchParams({ scoutTheme: currentTheme(), onion: "0" });
  query.set("mode", motionMode.value);
  if (mode === "static") {
    query.set("frame", String(motion.frames - 1));
  } else if (mode === "reduced") {
    query.set("frame", String(motion.frames - 1));
  } else if (hover) {
    query.set("bare", "1");
    query.set("animate", "1");
  }
  return motion.preview + "?" + query;
}
function openMotion(motion) {
  stopPreview();
  $("dialogScope").textContent = `${catalogue.development ? motion.note + ". " : ""}${catalogue.scope}`;
  dialogVariants = [motion, ...motion.variants];
  $("previewVariant").replaceChildren();
  for (const variant of dialogVariants) {
    const option = document.createElement("option"); option.value = variant.id; option.textContent = variant.label;
    $("previewVariant").append(option);
  }
  $("variantLabel").hidden = motion.variants.length === 0;
  updateVariant();
  $("motionDialog").showModal();
}
function updateVariant() {
  const variant = dialogVariants.find(m => m.id === $("previewVariant").value);
  $("dialogTitle").textContent = variant.label;
  $("downloadSpec").href = variant.spec;
  $("fullPreview").src = previewUrl(variant);
}
$("previewVariant").addEventListener("change", updateVariant);
function renderCatalogue() {
  stopPreview();
  const search = $("search").value.trim().toLowerCase(), category = $("category").value;
  const rows = catalogue.motions.filter(m => (!category || m.family === category)
    && (!$("runtimeOnly").checked || m.runtimeIdAvailable)
    && `${m.id} ${m.label} ${m.summary} ${m.family} ${m.tags.join(" ")}`.toLowerCase().includes(search));
  $("motionGrid").replaceChildren();
  for (const motion of rows) {
    const article = document.createElement("article");
    article.className = "motion-card";
    article.dataset.motion = motion.id;
    const button = document.createElement("button");
    button.className = "preview";
    button.setAttribute("aria-label", `Preview ${motion.label}`);
    const image = document.createElement("img");
    image.src = motion.poster; image.alt = `${motion.label} key pose`; image.loading = "lazy";
    button.append(image);
    const play = () => {
      if (effectiveMotionMode() !== "normal" || $("motionDialog").open) return;
      stopPreview();
      const iframe = document.createElement("iframe");
      iframe.title = `${motion.label} hover preview`; iframe.tabIndex = -1;
      iframe.setAttribute("sandbox", "allow-scripts");
      iframe.src = previewUrl(motion, true);
      button.append(iframe); activePreview = iframe;
    };
    button.addEventListener("pointerenter", event => { if (event.pointerType === "mouse") play(); });
    button.addEventListener("pointerleave", stopPreview);
    button.addEventListener("focus", play); button.addEventListener("blur", stopPreview);
    button.addEventListener("click", () => openMotion(motion));
    const body = document.createElement("div"); body.className = "card-body";
    const title = document.createElement("h3"); title.textContent = motion.label;
    const meta = document.createElement("div"); meta.className = "card-meta";
    const family = document.createElement("span"); family.textContent = `${motion.family} · ${motion.approval ?? "approval not recorded"}`;
    meta.append(family);
    if (catalogue.development) {
      const score = document.createElement("span"); score.className = "score"; score.textContent = motion.score ? `${motion.score}/10` : "Dev approved";
      meta.append(score);
    }
    const caption = document.createElement("p"); caption.textContent = `${motion.duration}s · ${motion.loop ? "Loop" : "One-shot"} · ${motion.id}`;
    const runtime = document.createElement("p"); runtime.className = "runtime";
    runtime.textContent = motion.runtimeIdAvailable ? "Runtime action ready · shipping engine" : "Authored motion · runtime integration pending";
    if (motion.mechanicalCheck === "needs-requalification") runtime.textContent += " · mechanical requalification needed";
    body.append(title, meta, caption, runtime); article.append(button, body); $("motionGrid").append(article);
  }
  $("resultCount").textContent = `${rows.length} of ${catalogue.motionCount} motions`;
  $("empty").hidden = rows.length > 0;
}
for (const family of [...new Set(catalogue.motions.map(m => m.family))]) {
  const option = document.createElement("option"); option.value = family; option.textContent = family; $("category").append(option);
}
$("category").value = "IT";
$("heroStatus").textContent = `${catalogue.runtimeMotionIds.length} runtime actions · 55 geometric props · 21 MCP tools · 15 resources incl. ui://stickman/player · 4 prompts · ${catalogue.motionCount} gallery cards${catalogue.development ? " · development review mode" : ""}`;
$("search").addEventListener("input", renderCatalogue);
$("category").addEventListener("change", renderCatalogue);
$("runtimeOnly").addEventListener("change", renderCatalogue);
$("motionMode").addEventListener("change", () => {
  $("motionModeHelp").textContent = ({
    auto: reducedMotion.matches
      ? "Your device requests reduced motion. The completed pose stays still; choose Normal to override."
      : "Your device allows motion. Hover previews play at 1x.",
    normal: "Motion plays on hover and in the preview dialog, regardless of the device preference.",
    reduced: "Previews stay on a completed pose. Choose Normal to allow playback.",
    static: "Previews show the completed pose with no playback controls or animation."
  })[$("motionMode").value];
  stopPreview();
  renderCatalogue();
  if ($("motionDialog").open) updateVariant();
});
$("closeDialog").addEventListener("click", () => $("motionDialog").close());
$("motionDialog").addEventListener("close", () => { $("fullPreview").removeAttribute("src"); });
document.addEventListener("visibilitychange", () => { if (document.hidden) stopPreview(); });
new MutationObserver(() => {
  const nextTheme = currentTheme();
  activePreview?.contentWindow?.postMessage({ type: "stickman:theme", theme: nextTheme }, "*");
  $("fullPreview")?.contentWindow?.postMessage({ type: "stickman:theme", theme: nextTheme }, "*");
  $("cloudSlide")?.contentWindow?.postMessage({ type: "stickman:theme", theme: nextTheme }, "*");
}).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
reducedMotion.addEventListener("change", () => {
  $("motionMode").value = "auto";
  $("motionModeHelp").textContent = reducedMotion.matches
    ? "Your device requests reduced motion. The completed pose stays still; choose Normal to override."
    : "Your device allows motion. Hover previews play at 1x.";
  stopPreview();
  if ($("motionDialog").open) updateVariant();
});

function quotePowerShell(value) { return "'" + value.replaceAll("'", "''") + "'"; }
function updateCommand() {
  const checkout = $("checkout").value.trim(), root = $("outputRoot").value.trim();
  if (!checkout || !root || /[\r\n]/.test(checkout + root)) {
    $("connectCommand").textContent = "Enter one checkout path and one output root, without line breaks.";
    $("copyCommand").disabled = true; return;
  }
  const script = checkout.replace(/[\\/]+$/, "") + "\\dist\\mcp.js";
  const executable = `node ${quotePowerShell(script)} --root ${quotePowerShell(root)}`;
  $("connectCommand").textContent = ({
    copilot: `copilot mcp add stickman --tools 'stickman_discover,stickman_describe,stickman_schema,stickman_validate,stickman_compile,stickman_choreograph,stickman_storyboard,stickman_preview,stickman_story,stickman_movie,stickman_critique,stickman_enhance,stickman_connect,stickman_doctor,stickman_list_film_assets,stickman_check_join,stickman_compose_film' -- ${executable}`,
    claude: `claude mcp add --transport stdio stickman -- ${executable}`,
    codex: `codex mcp add stickman -- ${executable}`,
    http: `# Start Streamable HTTP MCP server (/mcp & /health)\nstickman-mcp --http --port 3847 --root ${quotePowerShell(root)}\n# Or run from checkout:\n${executable} --http --port 3847\n# Generate client HTTP config:\nstickman connect claude --transport http --port 3847`
  })[$("agent").value];
  $("copyCommand").disabled = false;
}
for (const id of ["agent", "checkout", "outputRoot"]) $(id).addEventListener(id === "agent" ? "change" : "input", updateCommand);
$("copyCommand").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText($("connectCommand").textContent); $("copyStatus").textContent = "Copied. Review before running; adding a server changes your client configuration."; }
  catch (error) { $("copyStatus").textContent = `Clipboard unavailable: ${error.message}. Select and copy the command manually.`; }
});
const filmTabs = [...document.querySelectorAll("#films [data-film]")];
for (const tab of filmTabs) tab.addEventListener("click", () => {
  for (const other of filmTabs) other.setAttribute("aria-pressed", String(other === tab));
  for (const panel of document.querySelectorAll("#films [data-film-panel]")) {
    panel.hidden = panel.dataset.filmPanel !== tab.dataset.film;
    if (panel.hidden) panel.querySelector("video").pause();
  }
});
const showcaseVideos = [...document.querySelectorAll("#films video, #showcase video")];
for (const video of showcaseVideos) video.addEventListener("play", () => {
  stopPreview();
  for (const other of showcaseVideos) if (other !== video) other.pause();
  $("cloudSlide")?.contentWindow?.postMessage({ type: "stickman:pause" }, location.origin);
});
if ("IntersectionObserver" in window) {
  const videoVisibility = new IntersectionObserver(entries => {
    for (const entry of entries) if (!entry.isIntersecting && !entry.target.paused) entry.target.pause();
  }, { threshold: 0.15 });
  for (const video of showcaseVideos) videoVisibility.observe(video);
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) for (const video of showcaseVideos) video.pause();
});
window.addEventListener("message", event => {
  if (event.origin !== location.origin || event.source !== $("cloudSlide")?.contentWindow || event.data?.type !== "stickman:play") return;
  stopPreview();
  for (const video of showcaseVideos) video.pause();
});
renderCatalogue(); updateCommand();
