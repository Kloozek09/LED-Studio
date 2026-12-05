// One picture: a colour for every light. An effect is a row of these, shown one after another.
//
// This file is LED Studio's own. The names are the ones effect scripts of this kind are written against.

function Frame(size) {
  this.size = size;
  this.colors = [];
  for (var i = 0; i < size; i++) { this.colors.push(Color.blackColor()); }
}

// A frame for that many lights, all off.
Frame.frameWithLedCount = function (size) {
  return new Frame(size);
};

// Several such frames at once.
Frame.framesWithLedCountFramesCount = function (ledCount, frameCount) {
  var frames = [];
  for (var i = 0; i < frameCount; i++) { frames.push(new Frame(ledCount)); }
  return frames;
};

// Gives one light a colour. The frame keeps its own copy, so changing the colour afterwards does not change the frame.
Frame.prototype.setColorForLedAtIndex = function (color, index) {
  this.colors[index] = new Color(color.r, color.g, color.b, color.white);
};

Frame.prototype.colorOfLedAtIndex = function (index) {
  return this.colors[index];
};

Frame.prototype.setColorForAllLeds = function (color) {
  for (var i = 0; i < this.size; i++) { this.colors[i] = color; }
};

// Takes the colours, in order, from a list that has one for every light.
Frame.prototype.setColorsFromBuffer = function (buffer) {
  for (var i = 0; i < this.size; i++) { this.colors[i] = buffer[i]; }
};

// Gives one light a colour made darker: 0 leaves it as it is, 1 turns it off.
Frame.prototype.setColorDimmedByForLedAtIndex = function (color, ratio, index) {
  var kept = 1 - (ratio > 1 ? 1 : ratio < 0 ? 0 : ratio);
  this.colors[index] = new Color(color.r * kept, color.g * kept, color.b * kept, color.white * kept);
};

Frame.prototype.setHSVForLedAtIndex = function (h, s, v, index) {
  this.colors[index] = Color.colorWithHueSaturationValue(h, s, v);
};
