// Retro Bulbs
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Retro Bulbs","shape":"cone","seconds":16,"base":"#000000","layers":[{"type":"preset-retro-bulbs","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#ff1206","b":"#00d828","c":"#1038ff","d":"#ff8a00","e":"#ff18b4"},"p":{"size":4,"gaps":3}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
