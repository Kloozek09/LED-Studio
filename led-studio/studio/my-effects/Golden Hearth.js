// Golden Hearth
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Golden Hearth","shape":"cone","seconds":15,"base":"#000000","layers":[{"type":"preset-golden-hearth","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#ffb24a","b":"#ff6a10"},"p":{"flicker":5,"embers":4}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
