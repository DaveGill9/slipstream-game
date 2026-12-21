// Small, flat sprites like the trackside spectators. Each cell is one pixel.
export function racer(color: string, place: number, cup: boolean) {
  const champion = place === 1 && cup;
  const canvas = document.createElement("canvas");
  canvas.width = 29;
  canvas.height = champion ? 36 : 27;
  canvas.setAttribute("aria-hidden", "true");
  const ctx = canvas.getContext("2d")!;
  const palette: Record<string, string> = {
    c: color, s: color, h: color, w: "#fff3ce", v: "#253c40",
    a: "#b6ebed", b: "#78b3be", g: "#f5ce5b", o: "#be8038",
    l: "#b8dc72", f: "#52874e",
  };
  function stamp(x: number, y: number, rows: string[]) {
    rows.forEach((row, j) => {
      for (const [i, key] of [...row].entries()) {
        if (key === ".") continue;
        ctx.fillStyle = palette[key];
        ctx.fillRect(x + i, y + j, 1, 1);
        if (key === "s" || key === "h") {
          ctx.fillStyle = key === "s" ? "#17333f66" : "#fff7cf55";
          ctx.fillRect(x + i, y + j, 1, 1);
        }
      }
    });
  }

  // Face the centre of the podium, in a jaunty, bent-knee stance.
  ctx.translate(0, canvas.height - 22);
  if (place === 3) {
    ctx.translate(29, 0);
    ctx.scale(-1, 1);
  }
  stamp(9, 14, [
    "...ssccccc...",
    "..sssccccc...",
    "..sss..ccc...",
    "..ss....ccc..",
    ".sss.....cc..",
    ".ss.....www..",
    "www.....wwww.",
    "wwww....vvvvv",
  ]);
  stamp(10, 7, [
    "...wwwww.",
    "..hccccc.",
    ".hhcccccc",
    ".hcccccwc",
    ".sccccccc",
    ".sccccccc",
    ".swwwwwww",
    ".sscccccc",
  ]);
  if (champion) {
    stamp(7, -14, [
      "..ggggggggggg..",
      "gggwggggggggogg",
      "g.gwggggggggo.g",
      "g.gwggggggggo.g",
      "g.gwggggggggo.g",
      ".ggggggggggoog.",
      "...gggggggoo...",
      "....oggggoo....",
      "......ggg......",
      "......ggo......",
      ".....ggggg.....",
      ".ooooooooooooo.",
      ".vvvvvgggvvvvv.",
      ".www.......www.",
    ]);
    stamp(8, 0, ["www", "sss", "sss", "sss", "sss", "sss", "sss", "ssss", ".sss", "..ss"]);
    stamp(18, 0, [".www", ".hcc", ".hcc", ".hcc", ".hcc", ".hcc", ".hcc", "hccc", "ccc.", "cc.."]);
  } else {
    // A raised fist for first and second, one hand on the hip for third.
    if (place === 3)
      stamp(8, 8, ["..sss", ".sss.", "sss..", "ss...", "sss..", ".www."]);
    else
      stamp(5, 1, ["www....", "www....", ".sss...", "..sss..", "...sss.", "....ss.", "....sss", ".....ss", "......s"]);
    if (place === 1) {
      stamp(17, 2, [".....www", ".....www", ".....ccc", "....ccc.", "...ccc..", "..ccc...", ".ccc....", "ccc.....", "cc......"]);
      stamp(20, -5, ["ggggggg", "gwgggog", "ggggggg", "..ogo..", "...g...", "..ooo..", "..vvv.."]);
    } else {
      stamp(17, 9, ["cc.....", "hcc....", ".hcc...", "..ccc..", "...cwww", "....ww."]);
    }
  }
  // A pale helmet with a wraparound visor and a stripe in the car paint.
  stamp(12, 0, [
    "..wwww...",
    ".wwwaaa..",
    ".aaaaaaa.",
    "baaaavvvv",
    "baacvvvbb",
    "baacvvvvv",
    ".baaaaaa.",
    "..bbbaaa.",
  ]);
  if (champion)
    stamp(10, 7, ["ll......ll", "fl.....llf", ".fl...llf.", "..fl.llf..", "...fgff..."]);
  return canvas;
}

// One backdrop behind the entire podium, including two-player cups.
export function celebration() {
  const canvas = document.createElement("canvas");
  canvas.width = 336;
  canvas.height = 122;
  canvas.className = "podium-sky";
  canvas.setAttribute("aria-hidden", "true");
  const ctx = canvas.getContext("2d")!;
  const colors = ["#fbd769", "#75dfce", "#ff8a82", "#f6eecc", "#99aeff"];
  for (let i = 0; i < 50; i++) {
    const x = (i * 107 + 11) % canvas.width;
    const y = (i * i * 13 + i * 3 + 7) % 93;
    ctx.fillStyle = colors[i % colors.length];
    ctx.fillRect(x, y, 2, 2);
    ctx.fillRect(x, y + 2, 1, 1);
  }
  for (const x of [13, 62, 107, 132, 201, 233, 279, 320]) {
    const y = 6 + (x * 13) % 49;
    ctx.fillStyle = "#ffe999";
    ctx.fillRect(x - 3, y, 7, 1);
    ctx.fillRect(x, y - 3, 1, 7);
    ctx.fillStyle = "#fffbea";
    ctx.fillRect(x - 1, y - 1, 3, 3);
  }
  return canvas;
}
