import { fileURLToPath } from "node:url";
import { createCanvas, GifEncoder, GlobalFonts } from "@napi-rs/canvas";
import Anser from "anser";
import stringWidth from "string-width";

for (const weight of ["Medium", "Bold"]) {
  const file = import.meta.resolve(`jetbrains-mono/fonts/webfonts/JetBrainsMonoNL-${weight}.woff2`);
  if (!GlobalFonts.registerFromPath(fileURLToPath(file), weight)) {
    throw new Error(`Could not load JetBrains Mono ${weight}`);
  }
}

// Match the terminal grid even when Rex omits trailing spaces.
const cellWidth = 18;
const lineHeight = 39;
const padding = 36;
const background = "#101521";

function draw(ctx, lines, first, end) {
  const top = padding + first * lineHeight;
  ctx.fillStyle = background;
  ctx.fillRect(0, top, ctx.canvas.width, (end - first) * lineHeight);
  for (let row = first; row < end; row++) {
    let x = padding;
    const y = padding + row * lineHeight;
    for (const run of Anser.ansiToJson(lines[row] ?? "", { remove_empty: true })) {
      const width = cellWidth * stringWidth(run.content);
      if (run.bg) {
        ctx.fillStyle = `rgb(${run.bg})`;
        ctx.fillRect(x, y, width, lineHeight);
      }
      if (run.decorations.includes("hidden")) {
        x += width;
        continue;
      }
      ctx.font = run.decorations.includes("bold") ? "30px Bold" : "30px Medium";
      ctx.fillStyle = run.fg ? `rgb(${run.fg})` : "#e4eaf5";
      ctx.globalAlpha = run.decorations.includes("dim") ? 0.65 : 1;
      ctx.fillText(run.content, x, y + 30);
      if (run.decorations.includes("underline")) ctx.fillRect(x, y + 34, width, 2);
      if (run.decorations.includes("strikethrough")) ctx.fillRect(x, y + 20, width, 2);
      ctx.globalAlpha = 1;
      x += width;
    }
  }
}

export function encode({ columns, rows, frames, duration }) {
  const width = columns * cellWidth + 2 * padding;
  const height = rows * lineHeight + 2 * padding;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  ctx.lang = "en";
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);
  draw(ctx, frames[0].lines, 0, rows);
  if (!duration) return canvas.toBuffer("image/png");

  const gif = new GifEncoder(width, height, { quality: 5, repeat: 0 });
  gif.addFrame(canvas.data(), width, height, { delay: frames[1]?.at ?? duration });
  for (let i = 1; i < frames.length; i++) {
    // Keep unchanged rows from the previous frame. The recorder coalesces identical screens.
    const before = frames[i - 1].lines;
    const { lines, at } = frames[i];
    const first = lines.findIndex((line, row) => line !== before[row]);
    const end = lines.findLastIndex((line, row) => line !== before[row]) + 1;
    draw(ctx, lines, first, end);
    const top = padding + first * lineHeight;
    const patch = ctx.getImageData(0, top, width, (end - first) * lineHeight);
    const delay = (frames[i + 1]?.at ?? duration) - at;
    gif.addFrame(new Uint8Array(patch.data.buffer), width, patch.height, { top, delay });
  }
  return gif.finish();
}
