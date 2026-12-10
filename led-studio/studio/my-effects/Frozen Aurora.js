// Frozen Aurora
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Frozen Aurora","shape":"cone","seconds":20,"base":"#000000","layers":[{"type":"preset-frozen-aurora","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#00ffb0","b":"#1e6bff","c":"#9a3cff"},"p":{"flow":2,"frost":5}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
