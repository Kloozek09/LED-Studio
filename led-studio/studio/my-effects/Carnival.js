// Carnival
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Carnival","shape":"cone","seconds":12,"base":"#000000","layers":[{"type":"stripes","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#ffd21a","b":"#b3001b"},"p":{"count":5,"twist":1,"soft":2,"speed":3}},{"type":"bulbs","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#ffffff","b":"#2ad4ff","c":"#ffffff","d":"#ff2aa0"},"p":{"every":4,"twinkle":4,"speed":6,"march":true}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
