// Santa's Sleigh
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Santa's Sleigh","shape":"cone","seconds":14,"base":"#000000","layers":[{"type":"preset-santa-s-sleigh","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#ff1420","b":"#ffc850"},"p":{"turns":2,"trail":6}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
