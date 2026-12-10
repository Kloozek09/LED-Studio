// Raindrops
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Raindrops","shape":"cone","seconds":15,"base":"#000000","layers":[{"type":"preset-raindrops","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#7af0ff","b":"#0030a0"},"p":{"drops":10,"reach":5}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
