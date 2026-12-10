// Yule Log
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Yule Log","shape":"cone","seconds":12,"base":"#000000","layers":[{"type":"preset-yule-log","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{},"p":{"height":5,"sparks":5}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
