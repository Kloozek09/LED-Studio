// Carol of the Bells
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Carol of the Bells","shape":"cone","seconds":14,"base":"#000000","layers":[{"type":"preset-carol-of-the-bells","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#ffc83c","b":"#d8e8ff"},"p":{"tempo":5,"ripple":5}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
