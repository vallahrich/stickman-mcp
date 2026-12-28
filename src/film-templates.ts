import { CONTRACT_VERSION_MOVIE, type ActorAccessory, type ChoreographAction, type MovieSceneInput, type MovieSpecInput } from "./contract.js";

export interface FilmField {
  name: string;
  description: string;
  default: string;
  maxLength: number;
}

export interface FilmTemplate {
  id: string;
  title: string;
  summary: string;
  fields: FilmField[];
}

export interface FilmFromTemplate {
  id: string;
  title: string;
  summary: string;
  fields: Record<string, string>;
  movie: MovieSpecInput;
}

const NAME_MAX = 24;
const LINE_MAX = 80;
const FLOOR = 590;
const at = (x: number): { x: number; y: number } => ({ x, y: FLOOR });

const name = (field: string, value: string, description: string): FilmField => ({ name: field, description, default: value, maxLength: NAME_MAX });
// Defaults may refer to other fields as {field}.
const line = (field: string, value: string, description: string): FilmField => ({ name: field, description, default: value, maxLength: LINE_MAX });

type Person = { label: string; color: string; accessory: ActorAccessory };
const person = (id: string, who: Person, x: number | string, facing: "left" | "right", actions: ChoreographAction[]) =>
  ({ id, ...who, x, facing, actions });

const scene = (id: string, title: string, caption: string, backdrop: MovieSceneInput["backdrop"], actors: ReturnType<typeof person>[],
  stageProps?: NonNullable<MovieSceneInput["stageProps"]>): MovieSceneInput => ({
  id, title, caption, backdrop: backdrop!, camera: "auto-director", transition: { kind: "fade", durationMs: 400 }, actors,
  ...(stageProps ? { stageProps } : {})
});

// Furniture that stays for the whole scene, where a seated actor at x expects it.
const desk = (x: number): NonNullable<MovieSceneInput["stageProps"]> => [
  { id: "chair", type: "chair", x: x - 54, layer: "back" },
  { id: "desk", type: "desk", x: x - 4, layer: "front" }
];

interface TemplateDefinition extends FilmTemplate {
  scenes: (v: Record<string, string>) => MovieSceneInput[];
}

const TEMPLATES: readonly TemplateDefinition[] = [
  {
    id: "incident-film",
    title: "Incident: alarm, war room, fix, all clear",
    summary: "A 3-person incident story: the service fails, the team finds the cause, rolls back and celebrates.",
    fields: [
      name("service", "Checkout", "What broke."),
      name("time", "02:14", "When it broke."),
      name("developer", "Mia", "Person who fixes it."),
      name("responder", "Sam", "Person who raises the alarm and leads the war room."),
      name("manager", "Priya", "Person waiting for news."),
      line("alert", "{service} is down!", "The alarm."),
      line("clue", "Errors started after the last release.", "What the timeline shows."),
      line("cause", "The cache key changed!", "Root cause."),
      line("fix", "Rolling back...", "The fix."),
      line("result", "All green!", "Recovery."),
      line("signoff", "Ship it!", "Closing line.")
    ],
    scenes: (v) => {
      const dev: Person = { label: v.developer!, color: "#202124", accessory: "none" };
      const ops: Person = { label: v.responder!, color: "#1e3a8a", accessory: "badge" };
      const lead: Person = { label: v.manager!, color: "#7c2d12", accessory: "tie" };
      return [
        scene("alarm", "The alarm", `${v.time}: ${v.service} stops working. ${v.developer} is on call.`, "office", [
          person("developer", dev, 360, "right", [
            { action: "type-at-desk", durationMs: 2400 },
            { action: "surprised", afterCue: "alarm" },
            { action: "walk", to: at(560) },
            { action: "think", think: "Which change?" }
          ]),
          person("responder", ops, "offstage-right", "left", [
            { action: "walk-on", to: at(880), delayMs: 600 },
            { action: "point", to: { x: 360, y: 430 }, say: v.alert!, emitCue: "alarm", emitCueAt: "start" },
            { action: "nod", say: "War room, now." }
          ])
        ], desk(360)),
        scene("war-room", "War room", `War room: ${v.responder} lays out the timeline.`, "war-room", [
          person("responder", ops, 440, "right", [
            { action: "write-board" },
            { action: "present", say: v.clue!, emitCue: "clue", emitCueAt: "start" },
            { action: "point", to: { x: 900, y: 430 }, say: "Do it.", afterCue: "found" }
          ]),
          person("developer", dev, 900, "left", [
            { action: "arms-crossed" },
            { action: "think", afterCue: "clue" },
            { action: "idea", say: v.cause!, emitCue: "found" },
            { action: "thumbs-up" }
          ]),
          person("manager", lead, "offstage-left", "right", [
            { action: "walk-on", to: at(210), delayMs: 1200 },
            { action: "check-watch", say: "How long?" },
            { action: "clap", afterCue: "found" }
          ])
        ]),
        scene("fix", "The fix", `${v.developer} rolls back the change.`, "datacenter", [
          person("developer", dev, 220, "right", [
            { action: "walk", to: at(520) },
            { action: "plug-cable", say: v.fix! },
            { action: "check-watch", say: "Come on..." },
            { action: "thumbs-up", emitCue: "green", emitCueAt: "start" }
          ]),
          person("responder", ops, 1000, "left", [
            { action: "check-phone" },
            { action: "think" },
            { action: "cheer", afterCue: "green", say: v.result! }
          ])
        ]),
        scene("all-clear", "All clear", `${v.service} is back. Nice work, team.`, "office", [
          person("developer", dev, 380, "right", [
            { action: "walk", to: at(560) },
            { action: "high-five" },
            { action: "moonwalk", to: at(340) },
            { action: "dab", say: v.signoff! }
          ]),
          person("responder", ops, 880, "left", [
            { action: "walk", to: at(700) },
            { action: "high-five" },
            { action: "fist-pump" }
          ]),
          person("manager", lead, "offstage-right", "left", [
            { action: "walk-on", to: at(1000), delayMs: 800 },
            { action: "clap", say: "Great work, team." }
          ])
        ])
      ];
    }
  },
  {
    id: "launch-film",
    title: "Launch: pain, idea, launch day, happy user",
    summary: "A 3-person product story: a user struggles, the makers design a fix, launch it and win the user over.",
    fields: [
      name("product", "Nova", "Product name."),
      name("founder", "Ana", "Person with the idea."),
      name("developer", "Ben", "Person who builds it."),
      name("customer", "Kim", "Person with the problem."),
      line("pain", "This report takes all day!", "The customer's problem."),
      line("idea", "One click should do it.", "The idea."),
      line("launch", "Meet {product}!", "Launch line."),
      line("benefit", "Live data, one click.", "Main benefit."),
      line("extra", "Share it anywhere.", "Second benefit."),
      line("quote", "Done in seconds!", "The happy customer.")
    ],
    scenes: (v) => {
      const founder: Person = { label: v.founder!, color: "#1e3a8a", accessory: "tie" };
      const dev: Person = { label: v.developer!, color: "#202124", accessory: "none" };
      const user: Person = { label: v.customer!, color: "#7c2d12", accessory: "none" };
      return [
        scene("problem", "The problem", `${v.customer} builds the same report every Monday.`, "office", [
          person("customer", user, 420, "right", [
            { action: "frustrated-pc", say: v.pain!, durationMs: 3600 },
            { action: "head-shake" }
          ]),
          person("founder", founder, "offstage-right", "left", [
            { action: "walk-on", to: at(900), delayMs: 1200 },
            { action: "think", think: "There has to be a better way." }
          ])
        ], desk(420)),
        scene("design", "A better way", `${v.founder} and ${v.developer} sketch a better way.`, "war-room", [
          person("founder", founder, 420, "right", [
            { action: "idea", say: v.idea! },
            { action: "write-board" },
            { action: "point", to: { x: 900, y: 430 }, say: "Can we?", emitCue: "ask", emitCueAt: "start" },
            { action: "fist-bump" }
          ]),
          person("developer", dev, 900, "left", [
            { action: "arms-crossed" },
            { action: "nod", afterCue: "ask", say: "Give me a week." },
            { action: "walk", to: at(560) },
            { action: "fist-bump" }
          ])
        ]),
        scene("launch", "Launch day", `Launch day: ${v.product}.`, "classroom", [
          person("founder", founder, 330, "right", [
            { action: "walk", to: at(560) },
            { action: "present", say: v.launch!, emitCue: "launched", emitCueAt: "start" },
            { action: "point", to: { x: 860, y: 330 }, say: v.benefit! },
            { action: "present", say: v.extra! },
            { action: "bow" }
          ]),
          person("developer", dev, 1000, "left", [
            { action: "clap", afterCue: "launched" },
            { action: "celebrate-jump" }
          ]),
          person("customer", user, 180, "right", [
            { action: "clap", afterCue: "launched" },
            { action: "cheer" }
          ])
        ]),
        scene("result", "One week later", `One week later, ${v.customer} tries ${v.product}.`, "office", [
          person("customer", user, 440, "right", [
            { action: "type-at-desk", durationMs: 2400 },
            { action: "surprised", say: v.quote! },
            { action: "walk", to: at(640) },
            { action: "handshake" }
          ]),
          person("founder", founder, "offstage-right", "left", [
            { action: "walk-on", to: at(760), delayMs: 1600 },
            { action: "handshake" }
          ])
        ], desk(440))
      ];
    }
  },
  {
    id: "onboarding-film",
    title: "Onboarding: first day to first win",
    summary: "A 3-person welcome story: a new hire arrives, gets set up, gets unstuck and ships their first change.",
    fields: [
      name("company", "Contoso", "Company or team."),
      name("newHire", "Alex", "The new person."),
      name("buddy", "Jo", "Their buddy."),
      name("lead", "Sam", "Their team lead."),
      line("welcome", "Welcome to {company}!", "The greeting."),
      line("tool", "Here's your desk.", "Setup line."),
      line("task", "First task: fix the signup bug.", "First task."),
      line("stuck", "Where's the config?", "Where they get stuck."),
      line("tip", "Check the settings file.", "The help."),
      line("win", "My first deploy!", "First win."),
      line("praise", "Great first week, {newHire}!", "Closing praise.")
    ],
    scenes: (v) => {
      const hire: Person = { label: v.newHire!, color: "#202124", accessory: "none" };
      const buddy: Person = { label: v.buddy!, color: "#1e3a8a", accessory: "hat" };
      const lead: Person = { label: v.lead!, color: "#7c2d12", accessory: "tie" };
      return [
        scene("arrival", "Day one", `${v.newHire}'s first day at ${v.company}.`, "office", [
          person("newHire", hire, "offstage-left", "right", [
            { action: "walk-on", to: at(440) },
            { action: "wave", say: `Hi, I'm ${v.newHire}!`, emitCue: "hello", emitCueAt: "start" },
            { action: "handshake" }
          ]),
          person("buddy", buddy, 880, "left", [
            { action: "walk", to: at(640), afterCue: "hello" },
            { action: "handshake", say: v.welcome! }
          ])
        ]),
        scene("desk", "Setting up", `${v.buddy} shows ${v.newHire} the desk.`, "office", [
          person("newHire", hire, 380, "right", [
            { action: "nod", afterCue: "desk" },
            { action: "type-at-desk" }
          ]),
          person("buddy", buddy, 820, "left", [
            { action: "point", to: { x: 380, y: 500 }, say: v.tool!, emitCue: "desk", emitCueAt: "start" },
            { action: "thumbs-up" }
          ])
        ], desk(380)),
        scene("first-task", "First task", "First task, first question.", "war-room", [
          person("lead", lead, 340, "right", [
            { action: "write-board", say: v.task!, emitCue: "task", emitCueAt: "start" },
            { action: "arms-crossed" }
          ]),
          person("newHire", hire, 720, "left", [
            { action: "think", afterCue: "task" },
            { action: "shrug", say: v.stuck!, emitCue: "stuck", emitCueAt: "start" },
            { action: "idea", afterCue: "tip", say: "Got it!" },
            { action: "thumbs-up" }
          ]),
          person("buddy", buddy, "offstage-right", "left", [
            { action: "walk-on", to: at(960) },
            { action: "point", to: { x: 720, y: 430 }, say: v.tip!, afterCue: "stuck", emitCue: "tip" }
          ])
        ]),
        scene("first-win", "First win", "Friday: the first deploy.", "office", [
          person("newHire", hire, 420, "right", [
            { action: "type-at-desk", durationMs: 2400 },
            { action: "fist-pump", say: v.win!, emitCue: "win", emitCueAt: "start" },
            { action: "walk", to: at(640) },
            { action: "high-five" }
          ]),
          person("buddy", buddy, 900, "left", [
            { action: "walk", to: at(780), afterCue: "win" },
            { action: "high-five", emitCue: "cheers" },
            { action: "clap" }
          ]),
          person("lead", lead, "offstage-right", "left", [
            { action: "walk-on", to: at(1040), delayMs: 1000 },
            { action: "clap", afterCue: "cheers", say: v.praise! }
          ])
        ], desk(420))
      ];
    }
  }
];

const toInfo = ({ id, title, summary, fields }: TemplateDefinition): FilmTemplate =>
  ({ id, title, summary, fields: fields.map((field) => ({ ...field })) });

export function filmCatalog(): FilmTemplate[] {
  return TEMPLATES.map(toInfo);
}

export function isFilmTemplate(id: string): boolean {
  return TEMPLATES.some((template) => template.id === id);
}

/** Fill a film template's fields into a ready-to-compose stickman.movie/v1 document. */
export function getFilm(id: string, values: Readonly<Record<string, unknown>> = {}): FilmFromTemplate {
  const template = TEMPLATES.find((item) => item.id === id);
  if (!template) throw new Error(`Unknown film template "${id}". Supported: ${TEMPLATES.map((item) => item.id).join(", ")}.`);
  const known = template.fields.map((field) => field.name);
  const unknown = Object.keys(values).filter((key) => !known.includes(key));
  if (unknown.length) throw new Error(`Unknown field(s) ${unknown.join(", ")} for "${id}". Fields: ${known.join(", ")}.`);

  const filled: Record<string, string> = {};
  for (const field of template.fields) {
    const value = values[field.name];
    if (value === undefined) continue;
    if (typeof value !== "string" || !value.trim() || value.trim().length > field.maxLength) {
      throw new Error(`Field "${field.name}" must be 1-${field.maxLength} characters of text.`);
    }
    filled[field.name] = value.trim();
  }
  for (const field of template.fields) {
    filled[field.name] ??= field.default.replace(/\{(\w+)\}/g, (_, key: string) => filled[key]!);
  }
  return {
    id,
    title: template.title,
    summary: template.summary,
    fields: filled,
    movie: {
      version: CONTRACT_VERSION_MOVIE,
      title: template.title,
      canvas: { width: 1280, height: 720, fps: 30 },
      trimIdleTails: true,
      scenes: template.scenes(filled)
    }
  };
}
