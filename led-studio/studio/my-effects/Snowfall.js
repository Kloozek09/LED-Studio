// Snowfall
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Snowfall","shape":"cone","seconds":20,"base":"#000000","layers":[{"type":"preset-snowfall","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#eaf4ff","b":"#051238"},"p":{"snow":6,"wind":3}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
