// Star Power
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Star Power","shape":"cone","seconds":12,"base":"#000000","layers":[{"type":"preset-star-power","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#ffd23c","b":"#2040ff"},"p":{"streams":5,"glitter":6}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
