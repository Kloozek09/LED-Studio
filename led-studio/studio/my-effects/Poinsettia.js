// Poinsettia
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Poinsettia","shape":"cone","seconds":20,"base":"#000000","layers":[{"type":"preset-poinsettia","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#ff1024","b":"#ffd23c"},"p":{"flowers":10,"size":5}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
