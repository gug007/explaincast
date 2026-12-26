// The warning for a voice that works today but has a day it stops (models.js
// `retires`). What that day does to this video is what narratorOf says of it.
const { findModel, isRetired, localDate, voiceFor } = require("./models");
const { narratorOf } = require("./voice");
const { KEYS } = require("./keys");

const again = ({ engine }) => (engine.key ? `pays to voice every line again with ${engine.model}` : "voices every line again with the local voice");

function stopNote({ voice: setting, audioDir, env, settings, today = localDate() }) {
  const narrator = (day, respeak = false) => narratorOf({ voice: setting, audioDir, respeak, env, settings, today: day });
  const now = narrator(today);
  const model = findModel(now.engine.model);
  if (!model?.retires || isRetired(model, today)) return null;

  const days = Math.round((Date.parse(model.retires) - Date.parse(today)) / 86400000);
  const then = narrator(model.retires);
  const keepsClips = then.engine === now.engine;
  const change = keepsClips
    ? `a changed line stops the run, and --respeak, the way on, ${again(narrator(model.retires, true))}. Make any change to it before then`
    : `its next run ${again(then)} and records again, even if no line changed, and --mux-only stops. Take "voice" out of video.json to keep the clips it has`;
  const next = findModel(model.replacedBy);
  return [
    `voice stops: ${KEYS[now.engine.key].name} turns ${model.id} off on ${model.retires}, in ${days} day${days === 1 ? "" : "s"}`,
    `  this video: the finished MP4 still plays, but from that day ${change}`,
    `  voice to try instead, in a new video: "voice": "${next.provider}:${next.id}/${voiceFor(next, now.voice)}"`,
  ].join("\n");
}

module.exports = { stopNote };
