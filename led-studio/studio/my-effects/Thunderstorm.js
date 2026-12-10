// Thunderstorm
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Thunderstorm","shape":"cone","seconds":16,"base":"#000000","layers":[{"type":"preset-thunderstorm","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#e4ecff","b":"#1c2c7a"},"p":{"strikes":5,"rain":5}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
