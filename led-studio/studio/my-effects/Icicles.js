// Icicles
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Icicles","shape":"cone","seconds":18,"base":"#000000","layers":[{"type":"preset-icicles","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#ffffff","b":"#2e8cff","c":"#030a24"},"p":{"strands":11,"trail":5}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
