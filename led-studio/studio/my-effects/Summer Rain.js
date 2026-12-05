// Summer Rain
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Summer Rain","shape":"cone","seconds":16,"base":"#062a2a","layers":[{"type":"gradient","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#0a3a3a","b":"#0f6a6a"},"p":{}},{"type":"rain","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#b8f0ff"},"p":{"amount":7,"speed":6,"length":6}},{"type":"ripples","start":0,"end":1,"fade":0.04,"opacity":0.6,"blend":"add","colors":{"a":"#9af0ff"},"p":{"count":6,"reach":4}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
