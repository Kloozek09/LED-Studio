// Snowed In
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Snowed In","shape":"cone","seconds":24,"base":"#000000","layers":[{"type":"preset-snowed-in","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#eaf2ff","b":"#063a14"},"p":{"flakes":6,"glitter":6}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
