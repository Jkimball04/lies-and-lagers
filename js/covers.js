// Lets the host drag a box across a picture, to cover up a name or a title.

import { coverStyle } from "./common.js";

const SMALLEST = 0.015; // anything narrower or shorter than this share of the picture was just a slip of the mouse

const share = n => Math.min(1, Math.max(0, n));

// Watches part of the page for drags across a picture that's being edited, and calls onCover({ x, y, w, h }) for each one.
export function watchForCovers(area, onCover) {
  let drag = null; // { frame, box, from, cover } while the mouse is down

  const pointOn = (frame, e) => {
    const r = frame.getBoundingClientRect();
    return { x: share((e.clientX - r.left) / r.width), y: share((e.clientY - r.top) / r.height) };
  };

  area.addEventListener("pointerdown", e => {
    const frame = e.target.closest(".pic-frame.editing");
    if (!frame || e.target.closest(".cover-x")) return;
    e.preventDefault();
    const box = document.createElement("span");
    box.className = "cover drawing";
    frame.append(box);
    frame.setPointerCapture(e.pointerId); // so the drag carries on if it leaves the picture
    drag = { frame, box, from: pointOn(frame, e), cover: { x: 0, y: 0, w: 0, h: 0 } };
  });

  area.addEventListener("pointermove", e => {
    if (!drag) return;
    const { from } = drag;
    const to = pointOn(drag.frame, e);
    drag.cover = { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), w: Math.abs(to.x - from.x), h: Math.abs(to.y - from.y) };
    drag.box.style.cssText = coverStyle(drag.cover);
  });

  const finish = () => {
    if (!drag) return;
    const { box, cover } = drag;
    box.remove();
    drag = null;
    if (cover.w > SMALLEST && cover.h > SMALLEST) onCover(cover);
  };
  area.addEventListener("pointerup", finish);
  area.addEventListener("pointercancel", finish);
}
