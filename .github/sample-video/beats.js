module.exports = {
  async title(s) {
    await s.card("Save a note");
  },
  async save(s) {
    await s.click("#save", { cue: "save", verify: "#list li" });
  },
};
