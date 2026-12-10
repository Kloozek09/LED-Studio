// Tartan
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Tartan","shape":"cone","seconds":20,"base":"#000000","layers":[{"type":"preset-tartan","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#d00016","b":"#006a24","c":"#ffc83a"},"p":{"upright":5,"level":4}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
