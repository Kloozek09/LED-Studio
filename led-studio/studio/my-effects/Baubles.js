// Baubles
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Baubles","shape":"cone","seconds":16,"base":"#000000","layers":[{"type":"preset-baubles","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#ff1420","b":"#ffb820","c":"#2060ff","d":"#e830c0","e":"#ffffff"},"p":{"count":34,"size":5}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
