// The podium, built as HTML for the menu board (src/menu.ts) so it is as
// sharp as the other menus. Online races also show the room leaderboard
// points (see award() in server/rooms.mjs).
import { formatTime } from "./records";
import type { RaceResults } from "./network";
import { element } from "./menu";
import { celebration, racer } from "./podiumArt";

function podiumSteps(rows: RaceResults["rows"], colors: string[], cup: boolean) {
  const steps = element("div", "podium-steps");
  steps.append(celebration());
  for (const place of [2, 1, 3]) {
    const row = rows[place - 1];
    if (!row) continue;
    const step = element("div", "podium-step");
    step.dataset.place = String(place);
    const block = element("div", "podium-block");
    block.append(
      element("b", "", String(place)),
      element("span", "podium-name", row.name),
      element("span", "", cup ? `${row.total} PTS` : formatTime(row.finish)),
    );
    step.append(racer(colors[row.kart] ?? "#edf0da", place, cup), block);
    steps.append(step);
  }
  return steps;
}

/** The end of a cup: the winner, then everyone's final points. */
export function championContent(
  results: RaceResults,
  options: { me: number; colors: string[] },
) {
  const root = element("div", "podium");
  // Most points wins; rows arrive in finishing order, which breaks ties.
  const standings = [...results.rows].sort((a, b) => b.total - a.total);
  root.append(podiumSteps(standings, options.colors, true));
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
  },
) {
  const root = element("div", "podium");
  const finishers = results.rows.filter((row) => row.finish > 0);
  if (finishers.length) root.append(podiumSteps(finishers, options.colors, false));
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
