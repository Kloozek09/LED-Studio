// Colors for effect scripts.
//
// An effect script builds its pictures out of these, for example Color.colorWithRedGreenBlue(1, 0.5, 0). Every
// channel runs from 0 (off) to 1 (full). "white" is the separate white LED that RGBW lights have, a warm white;
// lights without one show it as that warm white, made from their red, green and blue.
//
// This file is LED Studio's own. The names are the ones effect scripts of this kind are written against, so a
// script written elsewhere for the same sort of lights runs here unchanged.

function Color(r, g, b, white) {
  this.r = r;
  this.g = g;
  this.b = b;
  this.white = white;
}

// Are the lights this effect is being drawn for the kind with a white LED of their own?
function lightsHaveWhite() {
  return typeof defaultStrip !== 'undefined' && !!defaultStrip && defaultStrip.ledProfileName === 'rgbw';
}

// Hue, saturation and value (each 0 to 1) as [red, green, blue]. Saturation and value are kept within 0 to 1;
// a hue outside 0 to 1 counts as red.
function hsv2Rgb(h, s, v) {
  s = s > 1 ? 1 : s < 0 ? 0 : s;
  v = v > 1 ? 1 : v < 0 ? 0 : v;
  var sector = Math.floor(h * 6), along = h * 6 - sector;
  var low = v * (1 - s), falling = v * (1 - along * s), rising = v * (1 - (1 - along) * s);
  if (sector === 0) { return [v, rising, low]; }
  if (sector === 1) { return [falling, v, low]; }
  if (sector === 2) { return [low, v, rising]; }
  if (sector === 3) { return [low, falling, v]; }
  if (sector === 4) { return [rising, low, v]; }
  if (sector === 5) { return [v, low, falling]; }
  return [v, low, low];
}

// The hue of a color in whole degrees, 0 to 359. Greys have none and give 0.
function rgb2h(r, g, b) {
  var top = Math.max(r, g, b), spread = top - Math.min(r, g, b), degrees;
  if (spread === 0) { return 0; }
  if (top === r) { degrees = 60 * ((g - b) / spread); }
  else if (top === g) { degrees = 60 * ((b - r) / spread) + 120; }
  else { degrees = 60 * ((r - g) / spread) + 240; }
  if (degrees < 0) { degrees += 360; }
  return Math.round(degrees);
}

// A whole number from min to max, both included. With one number: 0 up to (not including) it. With none: 0 or 1.
function getRandomInt(min, max) {
  if (min === undefined) { min = 0; max = 1; }
  else if (max === undefined) { max = min - 1; min = 0; }
  return min + Math.floor(Math.random() * (max - min + 1));
}

// Any number from min up to (not including) max. With one number: from 0 up to it. With none: from 0 up to 1.
function getRandomReal(min, max) {
  if (min === undefined) { min = 0; max = 1; }
  else if (max === undefined) { max = min; min = 0; }
  return min + Math.random() * (max - min);
}

// ---------- making a color ----------

Color.colorWithRedGreenBlue = function (r, g, b) {
  return new Color(r, g, b, 0);
};

Color.colorWithRedGreenBlueWhite = function (r, g, b, white) {
  return new Color(r, g, b, white);
};

// For lights with other LEDs than red, green and blue: the three values go to the three channels as they come.
Color.colorWithRedBlueWhite = function (first, second, third) {
  return new Color(first, second, third, 0);
};

Color.colorWithAmberWarmWhiteCoolWhite = function (first, second, third) {
  return new Color(first, second, third, 0);
};

// "0xRRGGBB", "#RRGGBB" or "RRGGBB"; two more digits on the end set the white LED.
Color.colorWithHexString = function (text) {
  var digits = String(text).replace('#', '').replace('0x', '');
  var channel = function (at) { return parseInt(digits.substr(at, 2), 16) / 255; };
  return new Color(channel(0), channel(2), channel(4), digits.length === 8 ? channel(6) : 0);
};

Color.colorWithHueSaturationValue = function (h, s, v) {
  var mixed = hsv2Rgb(h, s, v);
  return new Color(mixed[0], mixed[1], mixed[2], 0);
};

Color.blackColor = function () {
  return new Color(0, 0, 0, 0);
};

// As white as the lights go: their white LED if they have one, otherwise all three colors together.
Color.whiteColor = function () {
  return lightsHaveWhite() ? new Color(0, 0, 0, 1) : new Color(1, 1, 1, 0);
};

// ---------- working with a color ----------

// This color made darker: 0 leaves it as it is, 1 turns it off.
Color.prototype.colorDimmedBy = function (ratio) {
  var kept = 1 - (ratio > 1 ? 1 : ratio < 0 ? 0 : ratio);
  return new Color(this.r * kept, this.g * kept, this.b * kept, lightsHaveWhite() ? this.white * kept : 0);
};

// The light of two colors together. (The white LED is left out.)
Color.prototype.colorByAdding = function (other) {
  return new Color(this.r + other.r, this.g + other.g, this.b + other.b, 0);
};

// Part way from this color to another: 0 is this one, 1 is the other.
Color.prototype.colorByMixingRatio = function (other, ratio) {
  var kept = 1 - (ratio > 1 ? 1 : ratio < 0 ? 0 : ratio);
  return new Color(this.r * kept + other.r * ratio, this.g * kept + other.g * ratio, this.b * kept + other.b * ratio,
    lightsHaveWhite() ? this.white * kept + other.white * ratio : 0);
};

// The hue of this color, 0 to 1.
Color.prototype.hue = function () {
  return rgb2h(this.r, this.g, this.b) / 360;
};

Color.prototype.isBlack = function () {
  return this.r === 0 && this.g === 0 && this.b === 0 && this.white === 0;
};
