// Yuletide Garland
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Yuletide Garland","shape":"cone","seconds":20,"base":"#000000","layers":[{"type":"preset-yuletide-garland","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#ffb400","b":"#f0001e","c":"#0b8a2e"},"p":{"snow":3,"twinkle":6,"garland":7}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
