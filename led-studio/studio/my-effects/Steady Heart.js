// Steady Heart
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Steady Heart","shape":"cone","seconds":12,"base":"#1a0006","layers":[{"type":"heartbeat","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#ff1a3c"},"p":{"rate":5,"low":2,"spread":4}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
