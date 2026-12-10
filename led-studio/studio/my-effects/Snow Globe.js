// Snow Globe
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Snow Globe","shape":"cone","seconds":20,"base":"#000000","layers":[{"type":"preset-snow-globe","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#f4faff","b":"#0a5a6a"},"p":{"snow":6,"swirl":1}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
