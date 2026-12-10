// Confetti
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Confetti","shape":"cone","seconds":14,"base":"#000000","layers":[{"type":"preset-confetti","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#ff2040","b":"#20d0ff","c":"#ffd020","d":"#40ff60","e":"#ff40e0"},"p":{"amount":7,"pops":5}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
