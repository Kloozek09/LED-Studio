// Lanterns
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Lanterns","shape":"cone","seconds":24,"base":"#000000","layers":[{"type":"preset-lanterns","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#ffe0a0","b":"#ff7a18","c":"#12041e"},"p":{"count":7,"size":5}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
