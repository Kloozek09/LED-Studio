// Fireworks
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Fireworks","shape":"cone","seconds":20,"base":"#000000","layers":[{"type":"preset-fireworks","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#ff2020","b":"#30ff50","c":"#ffc020","d":"#40a0ff","e":"#ff40d0"},"p":{"bursts":12,"size":5}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
