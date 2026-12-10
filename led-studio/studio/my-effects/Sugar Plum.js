// Sugar Plum
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Sugar Plum","shape":"cone","seconds":24,"base":"#000000","layers":[{"type":"preset-sugar-plum","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#ff4fa8","b":"#9a48ff","c":"#30d8d0","d":"#ffc050","e":"#ff7ad0"},"p":{"clouds":6,"size":5}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
