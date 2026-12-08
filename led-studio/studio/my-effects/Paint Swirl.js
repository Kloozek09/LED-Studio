// Paint Swirl
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Paint Swirl","shape":"cone","seconds":24,"base":"#000000","layers":[{"type":"swirl","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#ff2aa0","b":"#2ad4ff","c":"#ffd21a"},"p":{"arms":2,"twist":5,"speed":2,"soft":8}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
