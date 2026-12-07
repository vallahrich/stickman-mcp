import fs from "node:fs/promises";
import path from "node:path";
import { videoRecipes, xml } from "./story-films.mjs";

const slideApprovalByHash = new Map([
  ["0f490b0584cb10515618632d115ff86e20366942d3302408c0dd5cf227e440ea", "historical-gallery-asset"],
  ["083ffe6915a0f3e59c26c630fe6ecb93e0d7d610a18f1bfa9b6528b8479e40d0", "integration-preview-unapproved"]
]);

export async function showcaseSection(output) {
  let manifest;
  try { manifest = JSON.parse(await fs.readFile(path.join(output, "showcase", "manifest.json"), "utf8")); }
  catch (error) {
    if (error.code !== "ENOENT") throw error;
    return '<section class="section" id="showcase"><h2>One slide. Two animated stories.</h2><p class="quiet">Local showcase assets have not been generated. Run site:showcase with the reviewed on-premises-to-cloud HTML, then rebuild the site.</p></section>';
  }
  if (manifest.slide?.src !== "on-prem-to-cloud.html" || manifest.videos?.length !== 2 ||
      ![manifest.slide, ...manifest.videos].every(item => Number.isFinite(item.seconds) && item.seconds > 0 && item.seconds <= 60) ||
      !manifest.videos.every((video, index) => video.id === videoRecipes[index].id &&
        video.src === `${video.id}.mp4` && video.poster === `${video.id}.png` && video.captions === `${video.id}.vtt` &&
        (video.playbackProfile === undefined || (video.playbackProfile.speed === 1 && video.playbackProfile.fps === 30 && video.playbackProfile.audio === false))) ||
        manifest.slide.sha256?.startsWith("4499b85c") ||
        (manifest.slide.sha256 !== undefined && (!/^[a-f0-9]{64}$/.test(manifest.slide.sha256) ||
          slideApprovalByHash.get(manifest.slide.sha256) !== manifest.slide.approvalStatus ||
        manifest.slide.scenes !== 5 || manifest.slide.beats !== 12 ||
        (manifest.slide.frames !== undefined && manifest.slide.frames > 1800))) ||
      manifest.videos?.some(video => video.frames !== undefined && video.frames > 1800)) {
    throw new Error("Showcase must contain the cloud slide and exactly two known videos, each at most 60 seconds.");
  }
  for (const asset of [manifest.slide.src, ...manifest.videos.flatMap(video => [video.src, video.poster, video.captions])]) {
    await fs.access(path.join(output, "showcase", asset));
  }
  return `<section class="section" id="showcase">
    <div class="section-heading"><div><p class="eyebrow">Silent Short Films &amp; Live Slide</p><h2>Watch it in motion.</h2></div><p class="quiet">Rendered at 30 fps directly from Stickman MCP.</p></div>
    <div class="showcase-videos">${manifest.videos.map((video, index) => `<article><h3>${xml(videoRecipes[index].title)} · ${Math.ceil(video.seconds)}s</h3>
      <video controls preload="metadata" data-playback-speed="1" poster="showcase/${video.poster}?v=${xml(video.sha256 ?? "local")}" aria-label="${xml(videoRecipes[index].title)} animated story">
        <source src="showcase/${video.src}?v=${xml(video.sha256 ?? "local")}" type="video/mp4"><track kind="captions" src="showcase/${video.captions}?v=${xml(video.sha256 ?? "local")}" srclang="en" label="English">
      </video>
    </article>`).join("")}</div>
    <article class="showcase-slide">
      <div class="showcase-slide-head"><h3>On-premises to cloud · ${manifest.slide.seconds}s</h3><a href="showcase/on-prem-to-cloud.html?paused=1" target="_blank" rel="noopener">Full size &rarr;</a></div>
      <iframe id="cloudSlide" src="showcase/on-prem-to-cloud.html?paused=1" title="On-premises-to-cloud slide with playback controls" loading="lazy"></iframe>
    </article>
  </section>`;
}
