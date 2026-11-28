const root = document.getElementById("widget");
const [start, end, transition, shift] = root.dataset.bounds.split(",").map(Number);
const offset = root.dataset.clock ? Number(root.dataset.clock) - Date.now() : 0;

function runClock(draw) {
  function tick() {
    const now = Date.now() + offset;
    const minute = Math.floor(now / 60000);
    draw(minute >= start && minute < end, minute - start + (minute >= transition ? shift : 0));
    setTimeout(tick, 60000 - now % 60000);
  }
  tick();
}
