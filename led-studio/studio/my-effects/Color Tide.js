// Color Tide
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Color Tide","shape":"cone","seconds":24,"base":"#000000","layers":[{"type":"preset-color-tide","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{},"p":{"sweeps":6,"glow":6,"palette":1}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
