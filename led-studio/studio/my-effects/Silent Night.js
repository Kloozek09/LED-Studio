// Silent Night
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Silent Night","shape":"cone","seconds":24,"base":"#000000","layers":[{"type":"preset-silent-night","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#06184a","b":"#d8e6ff","c":"#ffd890"},"p":{"stars":4,"beam":5}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
