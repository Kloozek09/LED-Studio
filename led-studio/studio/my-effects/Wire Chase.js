// Wire Chase
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Wire Chase","shape":"cone","seconds":12,"base":"#000000","layers":[{"type":"preset-wire-chase","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#ff1420","b":"#10d038","c":"#ffb820","d":"#2868ff"},"p":{"runners":5,"tail":6}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
