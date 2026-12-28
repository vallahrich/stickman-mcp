import fs from "node:fs/promises";
import path from "node:path";
import { videoRecipes, xml } from "./story-films.mjs";

const slideApprovalByHash = new Map([
  ["0f490b0584cb10515618632d115ff86e20366942d3302408c0dd5cf227e440ea", "historical-gallery-asset"],
  ["083ffe6915a0f3e59c26c630fe6ecb93e0d7d610a18f1bfa9b6528b8479e40d0", "integration-preview-unapproved"]
]);

const heading = '<div class="section-heading"><div><p class="eyebrow">Films From One Sentence</p><h2>Say it. Watch it.</h2></div><p class="quiet">Your agent fills a film template with your names and lines. No video AI, no cloud.</p></div>';

export async function filmsSection(output, tarballUrl) {
  let films;
  try { films = JSON.parse(await fs.readFile(path.join(output, "showcase", "manifest.json"), "utf8")).films; }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  if (!films?.length) {
    return `<section class="section" id="films">${heading}<p class="quiet">Film assets have not been generated. Run site:showcase, then rebuild the site.</p></section>`;
  }
  for (const film of films) {
    if (!/^[a-z-]+$/.test(film.id) || film.src !== `${film.id}.mp4` || film.poster !== `${film.id}.svg`) {
      throw new Error("Film assets must be named after their template.");
    }
    for (const asset of [film.src, film.poster]) await fs.access(path.join(output, "showcase", asset));
  }
  const version = film => `?v=${xml(film.sha256 ?? "local")}`;
  return `<section class="section" id="films">
    ${heading}
    <div class="film-tabs" role="group" aria-label="Choose a film">${films.map((film, index) =>
      `<button type="button" data-film="${film.id}" aria-pressed="${index === 0}">${xml(film.label)}</button>`).join("")}</div>
    ${films.map((film, index) => `<article class="film-panel" data-film-panel="${film.id}"${index ? " hidden" : ""}>
      <p class="film-prompt"><span>You ask</span> &ldquo;${xml(film.prompt)}&rdquo;</p>
      <video controls playsinline preload="none" poster="showcase/${film.poster}${version(film)}" aria-label="${xml(film.label)} film, ${Math.round(film.seconds)} seconds">
        <source src="showcase/${film.src}${version(film)}" type="video/mp4">
      </video>
    </article>`).join("")}
    <p class="quiet film-try">Try it: <code>copilot mcp add stickman -- npx -y --package=${xml(tarballUrl)} stickman-mcp --root ./stickman-output</code> <a href="#connect">Other clients &rarr;</a></p>
  </section>`;
}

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
