// Gingerbread
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Gingerbread","shape":"cone","seconds":18,"base":"#000000","layers":[{"type":"preset-gingerbread","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#ff1830","b":"#20d040","c":"#ffd020","d":"#3070ff","e":"#ff40c0"},"p":{"drips":8,"gumdrops":16}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
