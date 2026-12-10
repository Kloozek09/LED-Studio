// Kaleidoscope
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Kaleidoscope","shape":"cone","seconds":18,"base":"#000000","layers":[{"type":"preset-kaleidoscope","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#ff1e6e","b":"#18d6ff"},"p":{"mirrors":5,"detail":2,"lines":3}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
