// The film templates, rendered for the website so visitors can watch what one sentence makes.
import { readFile, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { composeMovie, exportAnimation, getFilm, renderMovieSvgFrame } from "../../dist/index.js";

// `poster` is the scene and motion marker shown before playback.
export const templateFilms = [
  { id: "onboarding-film", label: "Onboarding", prompt: "Make an onboarding film for Priya joining Fabrikam.",
    fields: { company: "Fabrikam", newHire: "Priya" }, poster: ["first-win", "slap"] },
  { id: "incident-film", label: "Incident", prompt: "Make an incident film: checkout went down and Mia fixed it.",
    fields: {}, poster: ["war-room", "clue"] },
  { id: "launch-film", label: "Launch", prompt: "Make a launch film for our new product, Nova.",
    fields: {}, poster: ["launch", "present"] }
];

export async function renderTemplateFilms(directory) {
  const films = [];
  for (const { id, label, prompt, fields, poster: [sceneId, marker] } of templateFilms) {
    const { movie, diagnostics } = composeMovie(getFilm(id, fields).movie);
    if (!movie) throw new Error(`${id}: ${JSON.stringify(diagnostics)}`);
    const scene = movie.scenes.find(item => item.id === sceneId);
    const event = scene?.program.events.find(item => item.marker === marker);
    if (!event) throw new Error(`${id}: no poster marker ${sceneId}/${marker}.`);
    const src = `${id}.mp4`, poster = `${id}.svg`;
    await rm(join(directory, src), { force: true });
    console.log(`Rendering film template ${id}`);
    await exportAnimation(movie, directory, src, "mp4");
    await writeFile(join(directory, poster), renderMovieSvgFrame(movie, scene.startMs + event.timeMs, "normal"));
    films.push({ id, label, prompt, fields, src, poster, seconds: movie.durationMs / 1000,
      sha256: createHash("sha256").update(await readFile(join(directory, src))).digest("hex") });
  }
  return films;
}
