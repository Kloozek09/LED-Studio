// Starry Night
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Starry Night","shape":"cone","seconds":24,"base":"#000000","layers":[{"type":"preset-starry-night","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#061060","b":"#2a7ae0","c":"#ffd840"},"p":{"stars":9,"swirl":5}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
