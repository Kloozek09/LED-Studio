// Lava Lamp
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Lava Lamp","shape":"cone","seconds":24,"base":"#000000","layers":[{"type":"preset-lava-lamp","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#ffc400","b":"#ff2a00"},"p":{"blobs":9,"size":5}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
