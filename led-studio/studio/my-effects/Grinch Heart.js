// Grinch Heart
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Grinch Heart","shape":"cone","seconds":16,"base":"#000000","layers":[{"type":"preset-grinch-heart","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#66e010","b":"#ff1030"},"p":{"beats":12,"grow":6}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
