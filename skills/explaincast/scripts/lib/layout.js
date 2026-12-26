const { phoneOf } = require("./phone");

const ZOOM = 2;
const OUT = { width: 2560, height: 1440 };

// The window floats on the cards' canvas (look.js) with rounded corners and a
// soft shadow. `radius` is at least a macOS window's own corner: a smaller mask
// lets the capture's black outside that corner through.
// `scale` is how large it is drawn; `bar` is the part of its height above the
// page. A phone (phone.js) sets all of these.
const FRAME = { width: 1100, height: 620, radius: 20, scale: 1, bar: 0 };

function frameFor({ target }) {
  const phone = phoneOf(target);
  if (phone) return { ...phone, phone };
  return { ...FRAME, width: target?.width || FRAME.width, height: target?.height || FRAME.height };
}

module.exports = { ZOOM, OUT, FRAME, frameFor };
