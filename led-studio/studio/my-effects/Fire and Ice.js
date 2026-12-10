// Fire and Ice
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Fire and Ice","shape":"cone","seconds":16,"base":"#000000","layers":[{"type":"preset-fire-and-ice","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#ff5a00","b":"#00b4ff"},"p":{"speed":1,"flames":6,"swirl":3}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
