// Color Wash
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Color Wash","shape":"cone","seconds":20,"base":"#000000","layers":[{"type":"preset-color-wash","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#e80018","b":"#ffb820","c":"#00a838","d":"#f4f8ff"},"p":{"wave":5,"glitter":6}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
