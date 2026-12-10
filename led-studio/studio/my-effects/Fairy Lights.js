// Fairy Lights
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Fairy Lights","shape":"cone","seconds":20,"base":"#000000","layers":[{"type":"preset-fairy-lights","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#ff1a10","b":"#10d030","c":"#2050ff","d":"#ffa000","e":"#ff20b0"},"p":{"twinkle":7,"pace":3}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
