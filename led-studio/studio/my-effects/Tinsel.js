// Tinsel
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Tinsel","shape":"cone","seconds":12,"base":"#000000","layers":[{"type":"preset-tinsel","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#e8f0ff","b":"#ff1428"},"p":{"rows":5,"swags":6,"sparkle":6}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
