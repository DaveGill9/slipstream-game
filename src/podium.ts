// The podium, built as HTML for the menu board (src/menu.ts) so it is as
// sharp as the other menus. Online races also show the room leaderboard
// points (see award() in server/rooms.mjs).
import { formatTime } from "./records";
import type { RaceResults } from "./network";
import { element } from "./menu";
import type { Car } from "./cars";
import { celebration, medal, metalCss, podiumCar, trophy } from "./podiumArt";

const ordinal = (n: number) =>
  `${n}${n % 100 >= 11 && n % 100 <= 13 ? "TH" : ["TH", "ST", "ND", "RD"][n % 10] ?? "TH"}`;

/** The end of a cup: the top three cars on the steps, the trophy over the
 * champion's. */
function cupSteps(rows: RaceResults["rows"], cars: Car[]) {
  const steps = element("div", "podium-steps");
  steps.append(celebration());
  for (const place of [2, 1, 3]) {
    const row = rows[place - 1];
    if (!row) continue;
    const step = element("div", "podium-step");
    step.dataset.place = String(place);
    const car = cars[row.kart];
    if (place === 1 && car) step.append(trophy(car));
    if (car) step.append(podiumCar(car));
    const block = element("div", "podium-block");
    block.append(
      element("b", "", String(place)),
      element("span", "podium-name", row.name),
      element("span", "", `${row.total} PTS`),
    );
    step.append(block);
    steps.append(step);
  }
  return steps;
}

/** A race: your medal (gold, silver, bronze, or steel outside the top
 * three) with your place, name and time beside it. */
function medalHero(row: RaceResults["rows"][number], place: number, car: Car) {
  const hero = element("div", "podium-hero");
  if (place <= 3) hero.append(celebration());
  const text = element("div", "podium-plate");
  const title = element("b", "", `${ordinal(place)} PLACE`);
  title.style.color = metalCss(place);
  text.append(
    title,
    element("span", "podium-name", row.name),
    element("span", "", formatTime(row.finish)),
  );
  hero.append(medal(place, car), text);
  return hero;
}

/** The end of a cup: the winner, then everyone's final points. */
export function championContent(
  results: RaceResults,
  options: { me: number; colors: string[]; cars: Car[] },
) {
  const root = element("div", "podium");
  // Most points wins; rows arrive in finishing order, which breaks ties.
  const standings = [...results.rows].sort((a, b) => b.total - a.total);
  root.append(cupSteps(standings, options.cars));
  const table = element("table", "podium-table");
  standings.forEach((row, place) => {
    const line = element("tr", row.kart === options.me ? "podium-me" : "");
    const name = element("td", "podium-driver");
    const swatch = element("i");
    swatch.style.background = options.colors[row.kart] ?? "#edf0da";
    name.append(swatch, row.name);
    line.append(
      element("td", "", String(place + 1)),
      name,
      element("td", "", `${row.total} PTS`),
    );
    table.append(line);
  });
  root.append(table);
  return root;
}
export function podiumContent(
  results: RaceResults,
  options: {
    /** Our own kart, highlighted in the table. */
    me: number;
    /** Show the points columns (online rooms). */
    points: boolean;
    /** What to show for a kart with no finish time. */
    unfinished: string;
    colors: string[];
    cars: Car[];
  },
) {
  const root = element("div", "podium");
  const place = results.rows.findIndex((row) => row.kart === options.me);
  const mine = results.rows[place];
  if (mine?.finish && options.cars[mine.kart])
    root.append(medalHero(mine, place + 1, options.cars[mine.kart]));
  const fastest = results.fastestLap;
  if (fastest) {
    const line = element("p", "podium-fastest");
    line.append(
      element("span", "", "FASTEST LAP"),
      element(
        "strong",
        "",
        results.rows.find((row) => row.kart === fastest.kart)?.name ?? "Racer",
      ),
      element("span", "", formatTime(fastest.time)),
    );
    if (options.points) line.append(element("em", "", "+1 PT"));
    root.append(line);
  }
  const table = element("table", "podium-table");
  if (options.points) {
    const head = element("tr");
    for (const title of ["", "DRIVER", "TIME", "RACE", "TOTAL"])
      head.append(element("th", "", title));
    table.append(head);
  }
  results.rows.forEach((row, place) => {
    const line = element("tr", row.kart === options.me ? "podium-me" : "");
    const name = element("td", "podium-driver");
    const swatch = element("i");
    swatch.style.background = options.colors[row.kart] ?? "#edf0da";
    name.append(swatch, row.name);
    line.append(
      element("td", "", String(place + 1)),
      name,
      element(
        "td",
        "",
        row.finish ? formatTime(row.finish) : options.unfinished,
      ),
    );
    if (options.points)
      line.append(
        element("td", "podium-gain", `+${row.points}`),
        element("td", "", `${row.total} PTS`),
      );
    table.append(line);
  });
  root.append(table);
  return root;
}
